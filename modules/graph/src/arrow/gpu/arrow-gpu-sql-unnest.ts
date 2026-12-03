// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../../utils/graph-dispose';
import type {Expression} from '@math.gl/sql/expressions';
import type {CommandEncoder} from '@luma.gl/core/api';
import {GPUCommandGraph} from '../../gpu-core/gpu-command-graph';
import {parseSQLSelectStatement} from '@math.gl/sql/parser';
import {Table, Utf8, vectorFromArray} from 'apache-arrow';
import {GPUDataFrame} from '../../gpu-dataframe/gpu-data-frame';
import {CompiledGPUDataFrameJoin} from '../../gpu-dataframe/gpu-join-compiler';
import {makeGPUAnalyticsTableFromArrowTable} from './arrow-gpu-analytics-adapters';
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
  compileGPUSQLGeneralJoinStatement,
  type CompiledGPUSQLGeneralJoin,
  type GPUSQLGeneralJoinOptions
} from '../../gpu-sql/gpu-sql-general-join';
import {
  compileArrowUnnestProjection,
  getArrowUnnestFields,
  getUnnestFormat,
  isArrowUnnestScalar,
  isUnnestTextType,
  type ArrowUnnestField
} from './arrow-gpu-unnest';
import {
  makeArrowTableFromGPUAnalyticsTable,
  type ArrowTableFromGPUAnalyticsTableProps
} from './arrow-gpu-analytics-readback';

import {encodeArrowGPUTextKeys} from './arrow-gpu-text-keys';

/** Keeps the first wildcard name and qualifies subsequent collisions. */
function makeWildcardAliases(columns: readonly {name: string; qualifier: string}[]) {
  /** Output labels already assigned in projection order. */
  const used = new Set<string>();
  /** Original source names that may be emitted later in the wildcard. */
  const originals = new Set(columns.map(column => column.name));
  return columns.map(({name, qualifier}) => {
    /** Prefer the unqualified name until it would collide. */
    let alias = name;
    if (used.has(alias)) {
      alias = qualifier + '.' + name;
      while (used.has(alias) || originals.has(alias)) alias += '_';
    }
    used.add(alias);
    return {
      expression: {
        type: 'MemberExpression' as const,
        object: {type: 'Identifier' as const, name: qualifier},
        property: {type: 'Identifier' as const, name},
        computed: false
      },
      alias
    };
  });
}

/** Options for SQL over a bounded Arrow collection expansion. */
export type ArrowGPUSQLUnnestOptions = GPUSQLQueryOptions &
  Readonly<{
    /** Maximum rows expanded before WHERE, aggregation, sorting, or pagination. */
    capacity: number;
    /** Enables repeated right keys and bounds joined rows separately from expanded rows. */
    join?: Pick<GPUSQLGeneralJoinOptions, 'capacity' | 'strategy' | 'maxIndexRows'>;
    /** Maximum published rows for a second collection from the same parent table. */
    secondaryCapacity?: number;
  }>;

/** Compiled SQL result and the expansion diagnostics that apply before downstream clauses. */
export class CompiledArrowGPUSQLUnnest {
  /** GPU result table and standard SQL selection and validity sidecars. */
  readonly result: CompiledGPUDataFrameQuery;
  /** Identifies which SQL result selection convention applies. */
  private readonly explanation: GPUSQLExplanation;
  /** Owns the capacity-backed relation consumed by the SQL stage. */
  private readonly expansion: CompiledGPUDataFrameUnnest;

  /** Retains an optional joined relation through all GPU submissions. */
  private readonly joined?: GPUDataFrame;
  /** Owns the optional repeated-key execution stages. */
  private readonly generalJoin?: CompiledGPUSQLGeneralJoin;
  /** Optional sibling lateral expansion correlated by original parent row. */
  private readonly secondaryExpansion?: CompiledGPUDataFrameUnnest;

  /** @internal */
  constructor(
    expansion: CompiledGPUDataFrameUnnest,
    result: CompiledGPUDataFrameQuery,
    explanation: GPUSQLExplanation,
    joined?: GPUDataFrame,
    generalJoin?: CompiledGPUSQLGeneralJoin,
    secondaryExpansion?: CompiledGPUDataFrameUnnest
  ) {
    this.expansion = expansion;
    this.result = result;
    this.explanation = explanation;
    this.joined = joined;
    this.generalJoin = generalJoin;
    this.secondaryExpansion = secondaryExpansion;
  }

  /** GPU uint32 vector containing the required expansion count and a 0/1 overflow flag. */
  get expansionCounts() {
    return this.expansion.counts;
  }

  /** Required rows and overflow for the second collection, when present. */
  get secondaryExpansionCounts() {
    return this.secondaryExpansion?.counts;
  }

  /** Pair diagnostics before downstream clauses when a bounded general join is enabled. */
  get pairCounts() {
    return this.generalJoin?.pairCounts;
  }

  /** Encodes expansion and SQL execution in the same submission without intermediate readback. */
  encode(encoder: CommandEncoder, parameters: GPUDataFrameQueryParameters = {}) {
    this.expansion.encode(encoder);
    this.secondaryExpansion?.encode(encoder);
    return (this.generalJoin ?? this.result).encode(encoder, parameters);
  }

  /** Reads the submitted SQL result in its published row order. */
  readArrow(): Promise<Table> {
    /** The execution route determines which identity vectors are valid. */
    const {result, explanation} = this;
    /** Result storage and batch-local identities exposed by the shared planner. */
    const {table, validity, rowIndices, selectedCounts} = result;
    /** Preserve result validity and the Arrow adapter’s text labels. */
    const columns = {
      table,
      validity,
      dictionaries: result.dictionaries as ArrowTableFromGPUAnalyticsTableProps['dictionaries']
    };
    if (
      (result instanceof CompiledGPUDataFrameGlobalSort ||
        result instanceof CompiledGPUDataFrameGroupedAggregation ||
        result instanceof CompiledGPUDataFrameJoin) &&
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

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Releases both graphs and their buffers. */
  destroy(): void {
    (this.generalJoin ?? this.result).destroy();
    this.expansion.destroy();
    this.joined?.destroy();
    this.secondaryExpansion?.destroy();
  }
}

/**
 * Compiles one SELECT over an Arrow table with CROSS or LEFT JOIN UNNEST and an optional
 * equality join. Supply options.join to enable repeated right keys. A bounded expansion runs before standard GPU SQL clauses.
 * Packed numeric values widen exactly where needed and UTF-8 columns use lexical codebooks. Inspect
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
  /** The built-in expansion may precede one ordinary equality join. */
  const [join, followup] = statement.joins;
  if (
    !join?.unnest ||
    join.unnest.functionName ||
    statement.joins.length > 2 ||
    followup?.table.inputTable ||
    (followup?.type === 'cross' && !followup.unnest) ||
    statement.from.inputTable ||
    (join.type !== 'cross' && join.type !== 'left')
  )
    throw new Error(
      'Arrow GPU SQL requires CROSS or LEFT JOIN UNNEST followed by at most one join or sibling UNNEST'
    );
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
  const {collection, fields: lateralFields, aliases} = bindArrowLateral(table, join, parentAlias);
  /** Sibling collections expand independently and are correlated by parent row after expansion. */
  const secondary = followup?.unnest ? bindArrowLateral(table, followup, parentAlias) : undefined;
  if (secondary && (options.secondaryCapacity === undefined || !options.join))
    throw new Error('A second Arrow GPU UNNEST requires secondaryCapacity and join capacity');

  /** Supported scalar parents are carried through without CPU row replication. */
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
    if (
      (expression.type !== 'Identifier' && expression.type !== 'MemberExpression') ||
      'gpuSQLParameter' in expression
    ) {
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
    if (!isArrowUnnestScalar(type)) continue;
    /** Physical binding that may already carry the requested SELECT alias. */
    const physicalName = bindName(name, parentLabels.get(name), true);
    parents.set(name, physicalName);
    fields.push({
      name: physicalName,
      format: getUnnestFormat(type),
      arrowType: type,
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
  /** Correlation keys are hidden from SQL and are produced even for LEFT null-extension. */
  const parentIndex = reserve('__gpu_unnest_parent');
  if (secondary) fields.push({name: parentIndex, format: 'uint32', source: 'parent-index'});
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

  /** The follow-up relation keeps its own qualifier and is uploaded only if referenced. */
  const rightRegistration =
    followup && !secondary
      ? Object.entries(tables).filter(
          ([name]) => name.toLowerCase() === followup.table.name.toLowerCase()
        )
      : undefined;
  if (followup && !secondary && rightRegistration?.length !== 1)
    throw new Error('Arrow GPU SQL requires one matching follow-up table');
  /** The right side can use an alias even in a self join. */
  const rightTable = rightRegistration?.[0]?.[1];
  /** Visible right-side names before adding internal identities. */
  const rightNames = secondary?.aliases ?? rightTable?.schema.fields.map(field => field.name) ?? [];
  /** Qualify mapped parent and lateral fields with the single left scope expected by GPU SQL. */
  const rightAlias = (followup?.table.alias ?? followup?.table.name)?.toLowerCase();
  if (rightAlias === parentAlias || rightAlias === lateralAlias)
    throw new Error('Duplicate Arrow GPU SQL table alias');
  /** Avoid replacing the right registration even if it uses the internal name. */
  const leftTableName =
    followup?.table.name.toLowerCase() === '__gpu_unnested' ? '__gpu_unnested_' : '__gpu_unnested';
  /** Semi and anti joins expose only the expanded left fields. */
  const exposesRight = followup && followup.type !== 'semi' && followup.type !== 'anti';
  /** Replace wildcard expansion with explicit visible scalar columns, excluding the padding mask. */
  const select = statement.select
    ? statement.select.map(item => {
        /** Preserve the logical column label when its physical field was renamed. */
        const {expression} = item;
        if (
          item.alias ||
          'gpuSQLParameter' in expression ||
          (expression.type !== 'MemberExpression' && expression.type !== 'Identifier')
        )
          return item;
        return {...item, alias: readGPUSQLColumn(expression).name};
      })
    : makeWildcardAliases([
        ...Array.from(parents.keys(), name => ({name, qualifier: parentAlias})),
        ...aliases.map(name => ({name, qualifier: lateralAlias})),
        ...(exposesRight && rightAlias
          ? rightNames.map(name => ({name, qualifier: rightAlias}))
          : [])
      ]);

  /** Physical right fields needed by ON or downstream expressions. */
  const rightColumns = new Set<string>();
  /** An ordering alias can refer to a projected result rather than a source column. */
  const aliasesInSelect = new Set(select.flatMap(item => (item.alias ? [item.alias] : [])));
  /** After expansion, parent and lateral fields belong to the same physical relation. */
  const remap = (expression: Expression, terminal = false, insideJoin = false) =>
    mapUnnestJoinColumns(expression, reference => {
      /** Terminal aliases already belong to the resident result binder. */
      if (terminal && !reference.qualifier && aliasesInSelect.has(reference.name)) return undefined;
      /** Determine the original qualifier before collapsing left namespaces. */
      const qualifier = reference.qualifier?.toLowerCase();
      /** The right key is legal even when right payload visibility is restricted by join type. */
      const hasRight =
        (insideJoin || exposesRight) &&
        (!qualifier || qualifier === rightAlias) &&
        rightNames.includes(reference.name);
      if (hasRight) {
        if (!qualifier && (parents.has(reference.name) || lateralNames.has(reference.name)))
          throw new Error('Ambiguous Arrow GPU SQL joined column: ' + reference.name);
        rightColumns.add(reference.name);
        return {name: reference.name, qualifier: rightAlias!};
      }
      return {name: resolve(reference), qualifier: parentAlias};
    });
  /** The second expansion publishes private identities aligned with its own capacity. */
  const rightReserved = new Set(rightNames);
  /** Collision-free right row correlation key. */
  let rightParentIndex = '__gpu_unnest_parent';
  while (rightReserved.has(rightParentIndex)) rightParentIndex += '_';
  /** Collision-free mask for the published right prefix. */
  let rightSelection = '__gpu_unnest_selected';
  while (rightReserved.has(rightSelection)) rightSelection += '_';
  /** Matches sibling expansions by original parent row. */
  const secondaryOn: Expression = {
    type: 'BinaryExpression',
    operator: '==',
    left: makeQualifiedUnnestReference(parentAlias, parentIndex),
    right: makeQualifiedUnnestReference(rightAlias ?? '', rightParentIndex)
  };

  /** Use normal join planning after replacing logical qualifiers with their materialized bindings. */
  const downstream = followup
    ? {
        ...statement,
        from: {...statement.from, name: leftTableName, alias: parentAlias},
        joins: [
          secondary
            ? {type: 'inner' as const, table: followup.table, on: secondaryOn}
            : {...followup, on: remap(followup.on, false, true)}
        ],
        select: select.map(item => ({...item, expression: remap(item.expression)})),
        where: statement.where && remap(statement.where),
        groupBy: statement.groupBy?.map(expression => remap(expression, true)),
        having: statement.having && remap(statement.having, true),
        orderBy: statement.orderBy?.map(item => ({
          ...item,
          expression: remap(item.expression, true)
        }))
      }
    : {...statement, select};
  /** Merge the lookup values into the expanded key's lexical codebook before upload. */
  const on = downstream.joins[0]?.on;
  /** Physical expansion key and lookup name to encode together. */
  let textJoinKey: {left: string; right: string} | undefined;
  if (rightTable && on?.type === 'BinaryExpression' && on.operator === '==') {
    /** Bound reference on the first side of the comparison. */
    const first = readGPUSQLColumn(on.left);
    /** Bound reference on the second side of the comparison. */
    const second = readGPUSQLColumn(on.right);
    /** Normalize the operands into expansion and lookup order. */
    const [left, right] = first.qualifier === rightAlias ? [second, first] : [first, second];
    /** Existing expansion output associated with the key. */
    const fieldIndex = fields.findIndex(field => field.name === left.name);
    /** Arrow type and binding for the expanded equality key. */
    const field = fields[fieldIndex];
    /** Lookup-side logical values used to seed the lexical codebook. */
    const rightValues = right.qualifier === rightAlias ? rightTable.getChild(right.name) : null;
    if (
      field?.arrowType &&
      isUnnestTextType(field.arrowType) &&
      rightValues &&
      isUnnestTextType(rightValues.type)
    ) {
      fields[fieldIndex] = {...field, textLabels: rightValues};
      textJoinKey = {left: left.name, right: right.name};
    }
  }
  /** An owned joined dataframe is released on failure or with the compiled plan. */
  let joined: GPUDataFrame | undefined;
  /** Owned second expansion, released if downstream compilation fails. */
  let secondaryExpansion: CompiledGPUDataFrameUnnest | undefined;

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
    if (secondary) {
      /** Capacity-backed second expansion with hidden correlation and selection fields. */
      const lateral = compileArrowUnnestProjection(
        new GPUCommandGraph(graph.device, {id: 'arrow-gpu-sql-secondary-unnest'}),
        secondary.collection,
        {capacity: options.secondaryCapacity!, type: secondary.type},
        [
          ...secondary.fields.map((field, index) => ({...field, name: secondary.aliases[index]})),
          {name: rightParentIndex, format: 'uint32', source: 'parent-index'},
          {name: rightSelection, format: 'uint32', source: 'selection'}
        ]
      );
      secondaryExpansion = lateral;
      joined = new GPUDataFrame({
        table: lateral.table,
        validity: lateral.validity,
        dictionaries: lateral.dictionaries
      });
    } else if (rightTable) {
      /** Dynamic Arrow schemas are validated by the upload adapter. */
      const lookup = textJoinKey
        ? encodeArrowGPUTextKeys(
            {
              lookup: rightTable,
              labels: new Table({
                value: vectorFromArray(
                  expansion.dictionaries[textJoinKey.left].values.slice(),
                  new Utf8()
                )
              })
            },
            [
              [
                {table: 'lookup', column: textJoinKey.right},
                {table: 'labels', column: 'value'}
              ]
            ]
          )['lookup']
        : rightTable;
      const uploaded = makeGPUAnalyticsTableFromArrowTable(graph.device, lookup, {
        columns: Array.from(rightColumns)
      });
      joined = new GPUDataFrame({...uploaded, ownership: 'owned'}) as unknown as GPUDataFrame;
    }
    /** Borrow the expanded GPU buffers for ordinary SQL query compilation. */
    const frame = new GPUDataFrame({
      table: expansion.table,
      validity: expansion.validity,
      dictionaries: expansion.dictionaries
    });
    try {
      if (options.join && joined && followup) {
        /** The native pair planner skips padding while retaining real null-extended rows. */
        const generalJoin = compileGPUSQLGeneralJoinStatement(
          new GPUCommandGraph(graph.device, {id: 'arrow-gpu-sql-unnest-join'}),
          sql,
          downstream,
          {[downstream.from.name]: frame, [followup.table.name.toLowerCase()]: joined},
          {...options, ...options.join},
          selection,
          secondary ? rightSelection : undefined
        );
        return new CompiledArrowGPUSQLUnnest(
          expansion,
          generalJoin.result,
          generalJoin.explanation,
          joined,
          generalJoin,
          secondaryExpansion
        );
      }
      /** Plan the downstream SQL clauses over the bounded expansion. */
      const query = planGPUSQLExpandedSelect(
        sql,
        downstream,
        frame,
        selection,
        followup ? reference => reference.name : resolve,
        options,
        followup
          ? name => frame.columnNames.includes(name)
          : name => parents.has(name) || lateralNames.has(name),
        joined && followup ? {[followup.table.name.toLowerCase()]: joined} : undefined
      );
      return new CompiledArrowGPUSQLUnnest(
        expansion,
        query.compile(new GPUCommandGraph(graph.device, {id: 'arrow-gpu-sql-unnest'})),
        query.explain(),
        joined
      );
    } finally {
      frame.destroy();
    }
  } catch (error) {
    expansion.destroy();
    joined?.destroy();
    secondaryExpansion?.destroy();
    throw error;
  }
}

/** Binds one collection rooted in the registered parent table. */
function bindArrowLateral(
  table: Table,
  join: ReturnType<typeof parseSQLSelectStatement>['joins'][number],
  parentAlias: string
) {
  if (!join.unnest || join.unnest.functionName || (join.type !== 'cross' && join.type !== 'left'))
    throw new Error('Arrow GPU SQL requires CROSS or LEFT JOIN UNNEST');
  /** Column reference rooted in the shared parent table. */
  const argument = readGPUSQLColumn(join.unnest.expression);
  /** Original collection batches, preserved through GPU upload. */
  const collection = table.getChild(argument.name);
  if (!collection || (argument.qualifier && argument.qualifier.toLowerCase() !== parentAlias))
    throw new Error('Arrow GPU SQL UNNEST requires a column of the parent table');
  /** Child output fields in the Arrow collection order. */
  const fields = [...getArrowUnnestFields(collection.type)];
  if (join.unnest.ordinality)
    fields.push({name: 'ordinality', format: 'uint32', source: 'ordinality'});
  /** SQL-facing names for child payloads and optional ordinality. */
  const aliases = join.unnest.columns;
  if (aliases.length !== fields.length || new Set(aliases).size !== aliases.length)
    throw new Error('Arrow GPU SQL UNNEST requires one unique alias per lateral output');
  return {collection, fields, aliases, type: join.type};
}

/** Builds the qualified column node consumed by the shared join binder. */
function makeQualifiedUnnestReference(qualifier: string, name: string): Expression {
  return {
    type: 'MemberExpression',
    computed: false,
    object: {type: 'Identifier', name: qualifier},
    property: {type: 'Identifier', name}
  };
}

/** Rewrites only column leaves and preserves the shared parser's expression structure. */
function mapUnnestJoinColumns(
  expression: Expression,
  bind: (
    reference: ReturnType<typeof readGPUSQLColumn>
  ) => {name: string; qualifier: string} | undefined
): Expression {
  /** Preserve named parameters and COUNT(*) as syntax rather than input columns. */
  if (
    expression.type === 'MemberExpression' ||
    (expression.type === 'Identifier' &&
      !('gpuSQLParameter' in expression) &&
      expression['sqlWildcard'] !== true)
  ) {
    /** A terminal alias stays unqualified for the ordinary SQL binder. */
    const bound = bind(readGPUSQLColumn(expression));
    if (!bound) return expression;
    return {
      type: 'MemberExpression',
      computed: false,
      object: {type: 'Identifier', name: bound.qualifier},
      property: {type: 'Identifier', name: bound.name}
    };
  }
  /** Recursively lower each syntactic operand without treating function names as columns. */
  const child = (node: unknown) => mapUnnestJoinColumns(node as Expression, bind);
  switch (expression.type) {
    case 'BinaryExpression':
    case 'LogicalExpression':
      return {
        ...expression,
        left: child(expression.left),
        right: child(expression.right)
      } as Expression;
    case 'UnaryExpression':
      return {...expression, argument: child(expression.argument)} as Expression;
    case 'ConditionalExpression':
      return {
        ...expression,
        test: child(expression.test),
        consequent: child(expression.consequent),
        alternate: child(expression.alternate)
      } as Expression;
    case 'CallExpression':
      return {...expression, arguments: expression.arguments.map(child)} as Expression;
    default:
      return expression;
  }
}
