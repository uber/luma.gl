// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {CommandEncoder} from '@luma.gl/core';
import {GPUCommandGraph} from '@luma.gl/graph/gpu-core';
import {parseSQLSelectStatement} from '@math.gl/sql/parser';
import {DataType, Precision, type Table} from 'apache-arrow';
import {GPUDataFrame} from '../../gpu-dataframe/gpu-data-frame';
import {CompiledGPUDataFrameGlobalSort} from '../../gpu-dataframe/gpu-global-sort-compiler';
import {CompiledGPUDataFrameGroupedAggregation} from '../../gpu-dataframe/gpu-group-aggregation-compiler';
import type {
  CompiledGPUDataFrameQuery,
  GPUDataFrameQueryParameters
} from '../../gpu-dataframe/gpu-query-compiler';
import type {CompiledGPUDataFrameUnnest} from '../../gpu-dataframe/gpu-unnest';
import {
  planGPUSQLExpandedSelect,
  readGPUSQLColumn,
  SQL_PARAMETER_OPTIONS,
  type GPUSQLQueryOptions,
  type GPUSQLExplanation
} from '../../gpu-sql/gpu-sql';
import {
  compileArrowUnnestProjection,
  getArrowUnnestFields,
  getUnnestFormat,
  type ArrowUnnestField
} from './arrow-gpu-unnest';
import {makeArrowTableFromGPUAnalyticsTable} from './arrow-gpu-analytics-readback';

/** Options for SQL over a bounded Arrow collection expansion. */
export type ArrowGPUSQLUnnestOptions = Omit<GPUSQLQueryOptions, 'maxJoinProjectionScratchBytes'> &
  Readonly<{
    /** Maximum rows expanded before WHERE, aggregation, sorting, or pagination. */
    capacity: number;
  }>;

/** Compiled SQL result and the expansion diagnostics that apply before downstream clauses. */
export class CompiledArrowGPUSQLUnnest {
  /** GPU result table and standard SQL selection and validity sidecars. */
  readonly result: CompiledGPUDataFrameQuery;
  /** Identifies which SQL result selection convention applies. */
  private readonly explanation: GPUSQLExplanation;
  /** Owns the capacity-backed relation consumed by the SQL stage. */
  private readonly expansion: CompiledGPUDataFrameUnnest;

  /** @internal */
  constructor(
    expansion: CompiledGPUDataFrameUnnest,
    result: CompiledGPUDataFrameQuery,
    explanation: GPUSQLExplanation
  ) {
    this.expansion = expansion;
    this.result = result;
    this.explanation = explanation;
  }

  /** GPU uint32 vector containing the required expansion count and a 0/1 overflow flag. */
  get expansionCounts() {
    return this.expansion.counts;
  }

  /** Encodes expansion and SQL execution in the same submission without intermediate readback. */
  encode(encoder: CommandEncoder, parameters: GPUDataFrameQueryParameters = {}) {
    this.expansion.encode(encoder);
    return this.result.encode(encoder, parameters);
  }

  /** Reads the submitted SQL result in its published row order. */
  readArrow(): Promise<Table> {
    /** The execution route determines which identity vectors are valid. */
    const {result, explanation} = this;
    /** Result storage and batch-local identities exposed by the shared planner. */
    const {table, validity, rowIndices, selectedCounts} = result;
    /** Numeric readback carries result validity without dictionary metadata. */
    const columns = {table, validity};
    if (
      (result instanceof CompiledGPUDataFrameGlobalSort ||
        result instanceof CompiledGPUDataFrameGroupedAggregation) &&
      result.globalRowIndices &&
      result.globalSelectedCount
    ) {
      return makeArrowTableFromGPUAnalyticsTable({
        ...columns,
        globalRowIndices: result.globalRowIndices,
        globalSelectedCount: result.globalSelectedCount
      });
    }
    if (
      explanation.execution === 'global-aggregation' &&
      !explanation.page &&
      !explanation.having
    ) {
      return makeArrowTableFromGPUAnalyticsTable(columns);
    }
    return makeArrowTableFromGPUAnalyticsTable({...columns, rowIndices, selectedCounts});
  }

  /** Releases both graphs and their buffers. */
  destroy(): void {
    this.result.destroy();
    this.expansion.destroy();
  }
}

/**
 * Compiles one SELECT over an Arrow table with one CROSS or LEFT JOIN UNNEST.
 * Numeric 32-bit parents and list/map children are supported. A bounded expansion runs before the
 * standard GPU SQL projection, filter, grouping, ordering and pagination stages. Inspect
 * expansionCounts to detect truncation, even when the final SQL result fits in the capacity.
 */
export function compileArrowGPUSQLUnnest(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  sql: string,
  tables: Readonly<Record<string, Table>>,
  options: ArrowGPUSQLUnnestOptions
): CompiledArrowGPUSQLUnnest {
  /** Shared parser AST for the SQL and lateral clauses. */
  const statement = parseSQLSelectStatement(sql, SQL_PARAMETER_OPTIONS);
  /** This adapter expands exactly one built-in UNNEST against a registered Arrow table. */
  const [join] = statement.joins;
  if (
    !join?.unnest ||
    join.unnest.functionName ||
    statement.joins.length !== 1 ||
    statement.from.inputTable ||
    (join.type !== 'cross' && join.type !== 'left')
  )
    throw new Error('Arrow GPU SQL requires a single CROSS or LEFT JOIN UNNEST');
  /** Parent and lateral scopes retain the shared parser's column spelling. */
  const parentAlias = (statement.from.alias ?? statement.from.name).toLowerCase();
  /** Lateral table qualifier defined by the UNNEST alias. */
  const lateralAlias = join.table.name.toLowerCase();
  if (parentAlias === lateralAlias) throw new Error('Duplicate Arrow GPU SQL table alias');
  /** Resolve the parent table case-insensitively, as in GPUSQLContext. */
  const registered = Object.entries(tables).filter(
    ([name]) => name.toLowerCase() === statement.from.name.toLowerCase()
  );
  if (registered.length !== 1)
    throw new Error('Arrow GPU SQL requires one matching registered table');
  /** Arrow table providing parent and collection data. */
  const table = registered[0][1];
  /** A collection must name a column in the parent scope. */
  const argument = readGPUSQLColumn(join.unnest.expression);
  /** Arrow collection vector with its original batch boundaries. */
  const collection = table.getChild(argument.name);
  if (!collection || (argument.qualifier && argument.qualifier.toLowerCase() !== parentAlias))
    throw new Error('Arrow GPU SQL UNNEST requires a column of the parent table');
  /** The lateral aliases correspond to the list item or map key/value and optional ordinal. */
  const lateralFields = [...getArrowUnnestFields(collection.type)];
  if (join.unnest.ordinality) {
    lateralFields.push({name: 'ordinality', format: 'uint32', source: 'ordinality'});
  }
  /** Externally visible lateral column names in output order. */
  const aliases = join.unnest.columns;
  if (aliases.length !== lateralFields.length || new Set(aliases).size !== aliases.length)
    throw new Error('Arrow GPU SQL UNNEST requires one unique alias per lateral output');

  /** Numeric parent fields can be carried through expansion without CPU row replication. */
  const parents = new Map<string, string>();
  /** Physical scalar inputs to the expansion kernel. */
  const fields: ArrowUnnestField[] = [];
  /** All Arrow names participate in ambiguity checks. */
  const sourceNames = new Set(table.schema.fields.map(field => field.name));
  if (sourceNames.size !== table.numCols) throw new Error('Duplicate Arrow GPU SQL parent column');
  /** Direct aliases can be supplied by expansion itself, saving projection buffers. */
  const parentLabels = new Map<string, string>();
  /** Requested output labels for direct child or ordinal reads. */
  const lateralLabels = new Map<string, string>();
  /** Computed projection labels that need fresh output names. */
  const computedLabels = new Set<string>();
  /** Reserved user labels, including computed outputs. */
  const requestedLabels = new Set<string>();
  for (const {expression, alias} of statement.select ?? []) {
    if (!alias) continue;
    requestedLabels.add(alias);
    if (expression.type !== 'Identifier' && expression.type !== 'MemberExpression') {
      computedLabels.add(alias);
      continue;
    }
    /** Parsed source identifier and optional qualifier. */
    const {name, qualifier} = readGPUSQLColumn(expression);
    /** Case-insensitive namespace for a qualified reference. */
    const scope = qualifier?.toLowerCase();
    if (scope === parentAlias || (!scope && sourceNames.has(name) && !aliases.includes(name))) {
      parentLabels.set(name, alias);
    } else if (
      scope === lateralAlias ||
      (!scope && !sourceNames.has(name) && aliases.includes(name))
    ) {
      lateralLabels.set(name, alias);
    }
  }
  /** Names unavailable to generated expansion fields. */
  const reservedNames = new Set([...sourceNames, ...aliases, ...requestedLabels]);
  /** Ensures both namespaces can bind while keeping direct SELECT aliases zero-copy. */
  const physicalNames = new Set<string>();
  const bindName = (original: string, preferred: string | undefined, parent: boolean): string => {
    /** Desired physical field name before collision checks. */
    const candidate = preferred ?? original;
    /** A different input may need this name for its original identity. */
    const belongsToOtherField =
      candidate === original
        ? !parent && sourceNames.has(candidate)
        : sourceNames.has(candidate) || aliases.includes(candidate);
    /** The collision-free field name used by the GPU planner. */
    const name =
      belongsToOtherField ||
      computedLabels.has(candidate) ||
      (requestedLabels.has(candidate) && preferred !== candidate) ||
      physicalNames.has(candidate)
        ? reserve('__gpu_unnest_input')
        : candidate;
    physicalNames.add(name);
    return name;
  };
  /** Generates collision-free internal names for dynamic columns. */
  const reserve = (prefix: string): string => {
    /** First internal identifier free of source and output names. */
    let name = prefix;
    while (reservedNames.has(name)) name += '_';
    reservedNames.add(name);
    return name;
  };
  for (const {name, type} of table.schema.fields) {
    if (
      !(DataType.isInt(type) && type.bitWidth === 32) &&
      !(DataType.isFloat(type) && type.precision === Precision.SINGLE)
    )
      continue;
    /** Physical binding that may already carry the requested SELECT alias. */
    const physicalName = bindName(name, parentLabels.get(name), true);
    parents.set(name, physicalName);
    fields.push({
      name: physicalName,
      format: getUnnestFormat(type),
      source: 'parent',
      parent: table.getChild(name)!
    });
  }
  /** Keep ordinary SQL labels where unambiguous and isolate overlapping lateral names. */
  const lateralNames = new Map<string, string>();
  for (const [index, field] of lateralFields.entries()) {
    /** SQL name for this child or ordinal output. */
    const alias = aliases[index];
    /** The collision-free field name used by the GPU planner. */
    const name = bindName(alias, lateralLabels.get(alias), false);
    lateralNames.set(alias, name);
    fields.push({...field, name});
  }
  /** Capacity padding is invisible to every ordinary SQL clause, even COUNT(*). */
  const selection = reserve('__gpu_unnest_selected');
  fields.push({name: selection, format: 'uint32', source: 'selection'});

  /** Resolve references in the two SQL namespaces before reusing the ordinary GPU planner. */
  const resolve = ({name, qualifier}: ReturnType<typeof readGPUSQLColumn>): string => {
    /** Case-insensitive namespace for a qualified reference. */
    const scope = qualifier?.toLowerCase();
    /** Whether the reference can bind a parent column. */
    const fromParent = !scope || scope === parentAlias;
    /** Whether the reference can bind a lateral column. */
    const fromLateral = !scope || scope === lateralAlias;
    if (fromParent && fromLateral && sourceNames.has(name) && lateralNames.has(name))
      throw new Error('Ambiguous Arrow GPU SQL column: ' + name);
    /** Physical field associated with a supported numeric parent. */
    const parentName = fromParent && parents.get(name);
    if (parentName) return parentName;
    /** Physical field associated with a lateral output. */
    const lateralName = fromLateral && lateralNames.get(name);
    if (lateralName) return lateralName;
    throw new Error('Unknown or unsupported Arrow GPU SQL column: ' + name);
  };

  /** Replace wildcard expansion with explicit visible scalar columns, excluding the padding mask. */
  const select = statement.select
    ? statement.select.map(item => {
        /** Preserve the logical column label when its physical field was renamed. */
        const {expression} = item;
        if (
          item.alias ||
          (expression.type !== 'MemberExpression' && expression.type !== 'Identifier')
        )
          return item;
        return {...item, alias: readGPUSQLColumn(expression).name};
      })
    : [
        ...Array.from(parents.keys(), name => ({name, qualifier: parentAlias})),
        ...aliases.map(name => ({name, qualifier: lateralAlias}))
      ].map(({name, qualifier}) => ({
        expression: {
          type: 'MemberExpression' as const,
          object: {type: 'Identifier' as const, name: qualifier},
          property: {type: 'Identifier' as const, name},
          computed: false
        },
        alias: name
      }));

  /** Capacity-backed GPU input for the SQL plan. */
  const expansion = compileArrowUnnestProjection(
    graph,
    collection,
    {
      capacity: options.capacity,
      type: join.type
    },
    fields
  );
  try {
    /** Borrow the expanded GPU buffers for ordinary SQL query compilation. */
    const frame = new GPUDataFrame({table: expansion.table, validity: expansion.validity});
    try {
      /** Plan the downstream SQL clauses over the bounded expansion. */
      const query = planGPUSQLExpandedSelect(
        sql,
        {...statement, select},
        frame,
        selection,
        resolve,
        options,
        name => parents.has(name) || lateralNames.has(name)
      );
      return new CompiledArrowGPUSQLUnnest(
        expansion,
        query.compile(new GPUCommandGraph(graph.device, {id: 'arrow-gpu-sql-unnest'})),
        query.explain()
      );
    } finally {
      frame.destroy();
    }
  } catch (error) {
    expansion.destroy();
    throw error;
  }
}
