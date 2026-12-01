// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../utils/graph-dispose';
import type {CommandEncoder} from '@luma.gl/core/api';
import {GPUCommandGraph, type GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution
} from '../gpu-core/gpu-command-node';
import type {GPUDataFrameBoundedRowCounts} from '../gpu-dataframe/gpu-analytics-compiler-utils';
import type {Expression} from '@math.gl/sql/expressions';
import {parseSQLSelectStatement} from '@math.gl/sql/parser';
import {
  compileGPUDataFrameJoinPairs,
  addGPUDataFrameJoinPairsToGraph,
  type CompiledGPUDataFrameJoinPairs
} from '../gpu-dataframe/gpu-join-pairs';
import type {
  CompiledGPUDataFrameQuery,
  GPUDataFrameQueryParameters
} from '../gpu-dataframe/gpu-query-compiler';
import {
  planGPUSQLExpandedSelect,
  readGPUSQLColumn,
  SQL_PARAMETER_OPTIONS,
  type GPUSQLColumnReference,
  type GPUSQLExplanation,
  type GPUSQLGraphContributionCapability,
  type GPUSQLQueryOptions,
  type GPUSQLQueryContribution,
  type GPUSQLTables
} from './gpu-sql';
import {
  addGPUSQLJoinProjection,
  compileGPUSQLJoinProjection
} from './gpu-sql-general-join-projection';

/** Controls bounded pair publication before downstream SQL operators. */
export type GPUSQLGeneralJoinOptions = Omit<GPUSQLQueryOptions, 'maxJoinProjectionScratchBytes'> & {
  /** Maximum number of joined rows visible to WHERE, GROUP BY, sorting, and pagination. */
  capacity: number;
  /** Selects the native right index or tiled candidate scan. Defaults to auto. */
  strategy?: 'auto' | 'indexed' | 'tiled';
  /** Maximum right tuples per index segment, subject to device limits. */
  maxIndexRows?: number;
};

/** Joined SQL results and diagnostics borrowed from the enclosing command graph. */
export type GPUSQLGeneralJoinContribution = {
  readonly result: GPUSQLQueryContribution;
  readonly explanation: GPUSQLExplanation;
  /** Required low word, published count, overflow flag, and optional required high word. */
  readonly pairCounts: GPUGraphDataView<'uint32'>;
  /** Borrowed pair counts before any terminal SQL filters, grouping, or paging. */
  readonly rowCounts: GPUDataFrameBoundedRowCounts;
  readonly strategy: 'tiled' | 'indexed';
};

/** Bounded general SQL join whose GPU stages can populate an enclosing command graph. */
export class GPUSQLGeneralJoinQuery {
  /** A bounded resident join can contribute both its pairs and its terminal SQL stages. */
  readonly graphContribution = Object.freeze({
    supported: true
  } as const satisfies GPUSQLGraphContributionCapability);

  private readonly statement: ReturnType<typeof parseSQLSelectStatement>;

  constructor(
    private readonly sql: string,
    private readonly tables: GPUSQLTables,
    private readonly options: GPUSQLGeneralJoinOptions
  ) {
    this.tables = Object.freeze({...tables});
    this.options = Object.freeze({
      ...options,
      parameters: options.parameters && Object.freeze({...options.parameters})
    });
    this.statement = parseSQLSelectStatement(sql, SQL_PARAMETER_OPTIONS);
    Object.freeze(this);
  }

  compile(graph: GPUCommandGraph<GPUDataFrameQueryParameters>): CompiledGPUSQLGeneralJoin {
    return compileGPUSQLGeneralJoinStatement(
      graph,
      this.sql,
      this.statement,
      this.tables,
      this.options
    );
  }

  [gpuCommandGraphContribution](
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
    {id}: {id: string}
  ): GPUCommandGraphContribution<GPUSQLGeneralJoinContribution> {
    const {left, right, keys, type, projected, fields, selection, resolve, hasSourceColumn} =
      bindGPUSQLJoin(this.statement, this.tables);
    const pairs = addGPUDataFrameJoinPairsToGraph(
      left,
      right,
      {
        keys,
        type,
        capacity: this.options.capacity,
        strategy: this.options.strategy,
        maxIndexRows: this.options.maxIndexRows
      },
      graph,
      id + '-pairs'
    );
    let projection: ReturnType<typeof addGPUSQLJoinProjection> | undefined;
    let terminal: GPUCommandGraphContribution<GPUSQLQueryContribution> | undefined;
    const destroy = () => {
      try {
        terminal?.destroy?.();
      } finally {
        try {
          projection?.destroy?.();
        } finally {
          pairs.destroy?.();
        }
      }
    };
    try {
      projection = addGPUSQLJoinProjection(graph, pairs.result, fields, selection, id + '-payload');
      const query = planGPUSQLExpandedSelect(
        this.sql,
        {...this.statement, select: projected},
        projection.frame,
        selection,
        resolve,
        this.options,
        hasSourceColumn
      );
      terminal = query[gpuCommandGraphContribution](graph, {id: id + '-select'});
      return {
        result: {
          result: terminal.result,
          explanation: query.explain(),
          pairCounts: graph.importGPUData(id + '-pair-counts', pairs.result.counts.data[0]),
          rowCounts: pairs.result.rowCounts,
          strategy: pairs.result.strategy
        },
        destroy
      };
    } catch (error) {
      destroy();
      throw error;
    }
  }
}

/** Complete GPU join and SQL plan with explicit pair-count diagnostics. */
export class CompiledGPUSQLGeneralJoin {
  /** Ordinary SQL result table and its selection, validity, and dictionary sidecars. */
  readonly result: CompiledGPUDataFrameQuery;
  /** Downstream execution and output schema, applied after the bounded pair join. */
  readonly explanation: GPUSQLExplanation;
  /** Owns the original row-pair graph and its output buffers. */
  private readonly pairs: CompiledGPUDataFrameJoinPairs;
  /** Owns the gathered capacity-backed payloads consumed by downstream SQL. */
  private readonly projection: ReturnType<typeof compileGPUSQLJoinProjection>;

  /** @internal */
  constructor(
    pairs: CompiledGPUDataFrameJoinPairs,
    projection: ReturnType<typeof compileGPUSQLJoinProjection>,
    result: CompiledGPUDataFrameQuery,
    explanation: GPUSQLExplanation
  ) {
    this.pairs = pairs;
    this.projection = projection;
    this.result = result;
    this.explanation = explanation;
  }

  /** Selected native candidate strategy used by the pair stage. */
  get strategy() {
    return this.pairs.strategy;
  }

  /** Required count low word, published count, overflow flag, and optional required count high word. */
  get pairCounts() {
    return this.pairs.counts;
  }

  /** Encodes pair generation, payload gathers, and SQL stages with no intermediate readback. */
  encode(encoder: CommandEncoder, parameters: GPUDataFrameQueryParameters = {}) {
    this.pairs.encode(encoder);
    this.projection.graph.encode(encoder, {parameters});
    return this.result.encode(encoder, parameters);
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Releases all joined resources and the retained source leases. */
  destroy(): void {
    this.result.destroy();
    this.projection.graph.destroy();
    this.projection.destroy();
    this.pairs.destroy?.();
  }
}

/**
 * Compiles GPU SQL over repeated-key or composite joins with bounded output publication.
 *
 * One INNER, LEFT, SEMI or ANTI equality join can use up to four AND-connected key comparisons.
 * WHERE, projection, aggregation, ordering and pagination execute on the published joined rows.
 * The GPU pairCounts sidecar reports truncation before those clauses. The input frames preserve
 * their existing ownership and their original source row IDs.
 */
export function compileGPUSQLGeneralJoin(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  sql: string,
  tables: GPUSQLTables,
  options: GPUSQLGeneralJoinOptions
): CompiledGPUSQLGeneralJoin {
  /** Shared SQL AST supplies aliases, composite ON, and terminal clauses. */
  const statement = parseSQLSelectStatement(sql, SQL_PARAMETER_OPTIONS);
  return compileGPUSQLGeneralJoinStatement(graph, sql, statement, tables, options);
}

/** Compiles a bound lateral input or an ordinary parsed SELECT. @internal */
export function compileGPUSQLGeneralJoinStatement(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  sql: string,
  statement: ReturnType<typeof parseSQLSelectStatement>,
  tables: GPUSQLTables,
  options: GPUSQLGeneralJoinOptions,
  leftSelection?: string,
  rightSelection?: string
): CompiledGPUSQLGeneralJoin {
  /** Use the same relation and payload bindings as the external SQL executor. */
  const {left, right, keys, type, projected, fields, selection, resolve, hasSourceColumn} =
    bindGPUSQLJoin(statement, tables);
  /** Allocation happens after key and expression source binding. */
  const pairs = compileGPUDataFrameJoinPairs(
    left,
    right,
    {
      keys,
      capacity: options.capacity,
      type,
      strategy: options.strategy,
      maxIndexRows: options.maxIndexRows
    },
    graph,
    leftSelection,
    rightSelection
  );
  try {
    /** Gather only source fields referenced by SQL and retain original labels for dictionary keys. */
    const projection = compileGPUSQLJoinProjection(
      new GPUCommandGraph(graph.device, {id: 'general-join-payloads'}),
      pairs,
      fields,
      selection
    );
    try {
      /** Downstream query sees only the published capacity prefix. */
      const plan = planGPUSQLExpandedSelect(
        sql,
        {...statement, select: projected},
        projection.frame,
        selection,
        resolve,
        options,
        hasSourceColumn
      );
      return new CompiledGPUSQLGeneralJoin(
        pairs,
        projection,
        plan.compile(new GPUCommandGraph(graph.device, {id: 'general-join-sql'})),
        plan.explain()
      );
    } catch (error) {
      projection.graph.destroy();
      projection.destroy();
      throw error;
    }
  } catch (error) {
    pairs.destroy?.();
    throw error;
  }
}

/** Binds composite keys and payload references against resident or external schemas. @internal */
export function bindGPUSQLJoin<Source extends {columnNames: readonly string[]}>(
  statement: ReturnType<typeof parseSQLSelectStatement>,
  tables: Readonly<Record<string, Source>>
) {
  /** Exactly one regular relational join is compiled by this entry point. */
  const [join] = statement.joins;
  if (
    statement.joins.length !== 1 ||
    join.unnest ||
    join.type === 'cross' ||
    statement.from.inputTable ||
    join.table.inputTable
  )
    throw new Error('General GPU SQL requires one INNER, LEFT, SEMI or ANTI equality join');

  /** Bound relations keep source names separate from physical gather labels. */
  const left = bindRelation(tables, statement.from.name, statement.from.alias, 'left');
  /** Right relation and key schema used for equality matching. */
  const right = bindRelation(tables, join.table.name, join.table.alias, 'right');
  if (left.qualifier === right.qualifier)
    throw new Error('General GPU SQL requires distinct join aliases');

  /** A SEMI or ANTI join publishes only left-side payloads. */
  const rightVisible = join.type === 'inner' || join.type === 'left';
  /** Comparisons may place either relation on either side of equality. */
  const bindSource = (reference: GPUSQLColumnReference, includeRight = true) => {
    /** Exact field names use case-insensitive relation qualification. */
    const qualifier = reference.qualifier?.toLowerCase();
    if (!includeRight && qualifier === right.qualifier)
      throw new Error('General GPU SQL SEMI and ANTI queries expose only left columns');
    /** Whether the reference is visible in the left namespace. */
    const matchesLeft =
      (!qualifier || qualifier === left.qualifier) &&
      left.source.columnNames.includes(reference.name);
    /** Whether the reference is visible in the right namespace. */
    const matchesRight =
      includeRight &&
      (!qualifier || qualifier === right.qualifier) &&
      right.source.columnNames.includes(reference.name);
    if (matchesLeft && matchesRight)
      throw new Error('Ambiguous general GPU SQL column: ' + reference.name);
    if (!matchesLeft && !matchesRight)
      throw new Error('Unknown general GPU SQL column: ' + reference.name);
    return matchesLeft ? left : right;
  };
  /** Flatten a conjunction while preserving independent comparison order. */
  const keys = readJoinComparisons(join.on).map(({left: first, right: second}) => {
    /** Equality must compare different relations. */
    const firstSource = bindSource(first);
    /** Relation owning the other key operand. */
    const secondSource = bindSource(second);
    if (firstSource === secondSource)
      throw new Error('General GPU SQL ON must compare left and right keys');
    return firstSource === left
      ? {left: first.name, right: second.name}
      : {left: second.name, right: first.name};
  });
  /** Explicit projections keep public names separate from ambiguous internal fields. */
  const select =
    statement.select ??
    left.source.columnNames.map(name => ({
      expression: {
        type: 'MemberExpression' as const,
        object: {type: 'Identifier' as const, name: left.qualifier},
        property: {type: 'Identifier' as const, name},
        computed: false
      },
      alias: name
    }));
  /** Preferred physical names for direct projections avoid an extra copy in the SQL stage. */
  const labels = new Map<string, string>();
  /** Source names kept unavailable to generated fields. */
  const reserved = new Set([...left.source.columnNames, ...right.source.columnNames]);
  /** Public aliases protected from hidden column collisions. */
  const outputAliases = new Set(select.flatMap(item => (item.alias ? [item.alias] : [])));
  /** Physical identities deduplicate references across SELECT, WHERE, HAVING and ORDER BY. */
  const resolved = new Map<
    string,
    {name: string; source: Source; side: 'left' | 'right'; column: string}
  >();
  /** Names already assigned in the capacity-backed relation. */
  const physicalNames = new Set<string>();

  /** Hidden names cannot collide with SQL aliases or user fields. */
  const reserve = (prefix: string): string => {
    /** First private name without a source or SQL alias collision. */
    let name = prefix;
    while (reserved.has(name) || outputAliases.has(name) || physicalNames.has(name)) name += '_';
    reserved.add(name);
    return name;
  };
  /** Live slots exclude capacity padding from all downstream operations. */
  const selection = reserve('__gpu_join_selected');

  /** A SELECT alias or source-qualified name can identify the same gathered field. */
  const bindPayload = (reference: GPUSQLColumnReference): string => {
    /** The logical binding also enforces SEMI and ANTI payload visibility. */
    const relation = bindSource(reference, rightVisible);
    /** Side-qualified key for deduplicating physical uploads. */
    const identity = relation.side + ':' + reference.name;
    /** Previously assigned output for the same source field. */
    const existing = resolved.get(identity);
    if (existing) return existing.name;
    /** Use a direct output label when it can be consumed without copying. */
    const preferred = labels.get(identity);
    /** Unique physical name used by downstream shader compilation. */
    const name =
      preferred && !physicalNames.has(preferred)
        ? preferred
        : outputAliases.has(reference.name) || physicalNames.has(reference.name)
          ? reserve('__gpu_join_input')
          : reference.name;
    physicalNames.add(name);
    resolved.set(identity, {
      name,
      source: relation.source,
      side: relation.side,
      column: reference.name
    });
    return name;
  };

  /** Establish aliases for plain SELECT fields before collecting expression dependencies. */
  const projected = select.map(item => {
    /** Direct columns have SQL names even when their storage needs a generated name. */
    const reference = readJoinColumn(item.expression);
    if (!reference) return item;
    /** Original side and source frame for this field. */
    const relation = bindSource(reference, rightVisible);
    /** Public label for a plain source-column projection. */
    const alias = item.alias ?? reference.name;
    labels.set(relation.side + ':' + reference.name, alias);
    outputAliases.add(alias);
    return {expression: item.expression, alias};
  });
  for (const {expression} of projected) visitGPUSQLColumns(expression, bindPayload);
  if (statement.where) visitGPUSQLColumns(statement.where, bindPayload);
  /** Terminal expressions can reference SELECT outputs without gathering a new source field. */
  const bindTerminal = (reference: GPUSQLColumnReference) => {
    if (reference.qualifier || !outputAliases.has(reference.name)) bindPayload(reference);
  };
  /** GROUP BY recognizes original names before considering a projected alias. */
  const hasSourceColumn = (name: string) =>
    left.source.columnNames.includes(name) ||
    (rightVisible && right.source.columnNames.includes(name));
  for (const expression of statement.groupBy ?? []) {
    visitGPUSQLColumns(expression, reference =>
      hasSourceColumn(reference.name) ? bindPayload(reference) : bindTerminal(reference)
    );
  }
  if (statement.having) visitGPUSQLColumns(statement.having, bindTerminal);
  for (const {expression} of statement.orderBy ?? []) visitGPUSQLColumns(expression, bindTerminal);

  /** Prevent the compilation stage from binding a column without a prepared gather. */
  const resolve = (reference: GPUSQLColumnReference) => {
    /** A repeated alias or qualifier resolves to its original bound field. */
    const relation = bindSource(reference, rightVisible);
    /** Prepared payload field corresponding to the source reference. */
    const field = resolved.get(relation.side + ':' + reference.name);
    if (!field) throw new Error('Unbound general GPU SQL payload: ' + reference.name);
    return field.name;
  };
  return {
    left: left.source,
    right: right.source,
    keys,
    type: join.type,
    projected,
    fields: Array.from(resolved.values()),
    selection,
    resolve,
    hasSourceColumn
  };
}

/** Resolves one table registration without assuming catalog key casing. */
function bindRelation<Source extends {columnNames: readonly string[]}>(
  tables: Readonly<Record<string, Source>>,
  name: string,
  alias: string | undefined,
  side: 'left' | 'right'
): {source: Source; qualifier: string; side: 'left' | 'right'} {
  /** Registration lookup is unambiguous even when names differ only in case. */
  const matches = Object.entries(tables).filter(
    ([key]) => key.toLowerCase() === name.toLowerCase()
  );
  if (matches.length !== 1)
    throw new Error('General GPU SQL requires one registered table: ' + name);
  return {source: matches[0][1], qualifier: (alias ?? name).toLowerCase(), side};
}

/** Reads one to four column equalities combined with AND. */
function readJoinComparisons(
  expression: Expression
): {left: GPUSQLColumnReference; right: GPUSQLColumnReference}[] {
  if (
    (expression.type === 'LogicalExpression' || expression.type === 'BinaryExpression') &&
    expression.operator === '&&'
  ) {
    return [
      ...readJoinComparisons(expression.left as Expression),
      ...readJoinComparisons(expression.right as Expression)
    ];
  }
  if (expression.type !== 'BinaryExpression' || expression.operator !== '==')
    throw new Error('General GPU SQL JOIN ON requires column equalities joined by AND');
  return [
    {
      left: readGPUSQLColumn(expression.left),
      right: readGPUSQLColumn(expression.right)
    }
  ];
}

/** Identifies an actual input reference, excluding named parameters and COUNT(*). */
function readJoinColumn(expression: Expression): GPUSQLColumnReference | undefined {
  if (
    expression.type === 'MemberExpression' ||
    (expression.type === 'Identifier' &&
      !('gpuSQLParameter' in expression) &&
      expression['sqlWildcard'] !== true)
  )
    return readGPUSQLColumn(expression);
  return undefined;
}

/** Visits the closed expression subset accepted by the shared GPU SQL planner. */
export function visitGPUSQLColumns(
  expression: Expression,
  bind: (reference: GPUSQLColumnReference) => unknown
): void {
  /** Qualified members are a single binding, independent of their AST components. */
  const reference = readJoinColumn(expression);
  if (reference) {
    bind(reference);
    return;
  }
  switch (expression.type) {
    case 'UnaryExpression':
      visitGPUSQLColumns(expression.argument as Expression, bind);
      return;
    case 'BinaryExpression':
    case 'LogicalExpression':
      visitGPUSQLColumns(expression.left as Expression, bind);
      visitGPUSQLColumns(expression.right as Expression, bind);
      return;
    case 'ConditionalExpression':
      visitGPUSQLColumns(expression.test as Expression, bind);
      visitGPUSQLColumns(expression.consequent as Expression, bind);
      visitGPUSQLColumns(expression.alternate as Expression, bind);
      return;
    case 'CallExpression':
      for (const argument of expression.arguments) visitGPUSQLColumns(argument as Expression, bind);
      return;
    default:
      return;
  }
}
