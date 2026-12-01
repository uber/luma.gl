// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by relational SQL semantics.

import {assert} from '@luma.gl/core/api';
import {parseSQLSelectCompound, parseSQLSelectStatement} from '@math.gl/sql/parser';
import type {Expression} from '@math.gl/sql/expressions';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution
} from '../gpu-core/gpu-command-node';
import {type GPUCommandGraph} from '../gpu-core/gpu-command-graph';
import type {GPUTypeMap} from '@luma.gl/graph/gpu-data';

import {lowerGPUSQLTextPredicate} from './gpu-sql-text';
import {GPU_SQL_TEXT_KEY} from './gpu-sql-text-key-metadata';
import {GPUDataFrame} from '../gpu-dataframe/gpu-data-frame';
import {
  planGPUDataFrameUnionAll,
  type GPUDataFrameUnionAllContribution
} from '../gpu-dataframe/gpu-union-all';
import {
  GPUDataFrameQuery,
  type GPUDataFrameDerivedColumn
} from '../gpu-dataframe/gpu-data-frame-query';
import {
  planGPUDataFrameGroupedAggregation,
  planGPUDataFrameObservedAggregation
} from '../gpu-dataframe/gpu-group-aggregation-compiler';
import {normalizeGPUDataFrameGlobalAggregations} from '../gpu-dataframe/gpu-global-aggregation-query';
import {normalizeGPUDataFrameAggregations} from '../gpu-dataframe/gpu-group-by-query';
import {
  planGPUDataFrameGlobalSort,
  planGPUDataFrameSourcePage,
  type GPUGlobalSortKey
} from '../gpu-dataframe/gpu-global-sort-compiler';
import type {GPUDataFrameNormalizedSortOptions} from '../gpu-dataframe/gpu-sort-query';
import {
  GPUExpression,
  column,
  getGPUExpressionColumnNames,
  getGPUExpressionResultFormats,
  isGPUBinaryScalarFunction,
  isGPUScalarFunction,
  parameter,
  type GPUExpressionNode
} from '../gpu-dataframe/gpu-expression';
import {lowerPortableExpression} from '../gpu-dataframe/portable-expression';
import {planGPUDataFrameAggregation} from '../gpu-dataframe/gpu-global-aggregation-compiler';
import type {GPUDataFrameAggregationDefinition} from '../gpu-dataframe/gpu-group-by-query';
import type {GPUJoinRightColumn} from '../gpu-dataframe/gpu-join-projection';
import {
  planGPUDataFrameJoin,
  type GPUAggregateJoin,
  type GPUDataFrameJoinContribution
} from '../gpu-dataframe/gpu-join-compiler';
import type {
  GPUDataFrameJoinType,
  GPUDataFrameNormalizedJoinOptions
} from '../gpu-dataframe/gpu-join-query';
import type {
  CompiledGPUDataFrameQuery,
  GPUDataFrameQueryContribution,
  GPUDataFrameSortContribution,
  GPUDataFrameGroupedAggregationContribution,
  GPUDataFrameQueryParameters
} from '../gpu-dataframe/gpu-query-compiler';

/** Named GPU inputs with independent schemas, resolved from SQL at planning time. */
// biome-ignore lint/suspicious/noExplicitAny: Each GPUDataFrame has its own column type map.
export type GPUSQLTables = Readonly<Record<string, GPUDataFrame<any>>>;

/** Configuration for GPU-only SQL planning. */
export type GPUSQLQueryOptions = Readonly<{
  /** Defaults for named SQL parameters such as :minimumFare. */
  parameters?: GPUDataFrameQueryParameters;
  /** Maximum temporary count bytes per grouped AVG operation. */
  maxMeanScratchBytes?: number;
  /** Combined byte limit per grouped deterministic SUM or AVG. */
  maxReductionScratchBytes?: number;
  /** Combined byte cap on staged right-side JOIN payloads and validity. Zero disables staging. */
  maxJoinProjectionScratchBytes?: number;
}>;

/** A source column name with its optional, separately parsed table qualifier. */
export type GPUSQLColumnReference = Readonly<{name: string; qualifier?: string}>;

/** A bound-column spelling or a one-based SELECT position. */

type GPUSQLSelectItem = Readonly<{
  expression?: Expression;
  aggregate?: 'count' | 'sum' | 'min' | 'max' | 'mean';
  aggregateInput?: Expression;
  alias?: string;
  star?: boolean;
}>;
type GPUSQLStatement = Readonly<{
  items: readonly GPUSQLSelectItem[];
  table: string;
  alias?: string;
  join?: Readonly<{
    type: GPUDataFrameJoinType;
    table: string;
    alias?: string;
    left: GPUSQLColumnReference;
    right: GPUSQLColumnReference;
  }>;
  predicate?: Expression;
  groupBy?: readonly Expression[];
  having?: Expression;
  orderBy?: readonly Readonly<{
    expression: Expression;
    direction: 'ascending' | 'descending';
    nulls?: 'first' | 'last';
  }>[];
  limit?: number;
  offset?: number;
}>;

/** Execution route selected by the GPU SQL planner. */
export type GPUSQLExecution =
  | 'union-all'
  | 'projection'
  | 'source-page'
  | 'global-sort'
  | 'global-aggregation'
  | 'dense-grouping'
  | 'observed-grouping'
  | 'unique-right-join';

/** Whether a SQL query can publish its result inside an enclosing command graph. */
export type GPUSQLGraphContributionCapability =
  | Readonly<{supported: true}>
  | Readonly<{
      supported: false;
      executeWith: 'compile';
      stage: GPUSQLExecution;
    }>
  | Readonly<{
      supported: false;
      executeWith: 'execute';
      stage: 'external-join' | 'external-sort' | 'gpu-select';
    }>;

/** CPU-only description of the bound GPU SQL plan. */
export type GPUSQLExplanation = Readonly<{
  /** Registered input table. */
  table: string;
  /** Whether a source-row WHERE predicate runs before the terminal operation. */
  filtered: boolean;
  /** A post-aggregation HAVING predicate filters the aggregate result. */
  having?: true;
  /** Terminal GPU dataframe execution route. */
  execution: GPUSQLExecution;
  /** Result fields in SELECT order. */
  columns: readonly string[];
  /** Columns used internally, including derived or hidden keys when applicable. */
  workingColumns: readonly string[];
  /** Number of resolved grouping or ordering keys. */
  keyCount: number;
  /** Registered right table and join type for join plans. */
  join?: Readonly<{table: string; type: GPUDataFrameJoinType}>;
  /** Applied global page bounds, when supplied. */
  page?: Readonly<{offset: number; limit?: number}>;
}>;

/** A SQL result with source-row or aggregate metadata, as supplied by its plan. */
export type GPUSQLQueryContribution =
  | GPUDataFrameQueryContribution
  | GPUDataFrameSortContribution
  | GPUDataFrameGroupedAggregationContribution
  | GPUDataFrameJoinContribution
  | GPUDataFrameUnionAllContribution;

/** Binds executable operations to the immutable description produced at planning time. */
type GPUSQLBoundPlan = {plan: GPUSQLCompiledPlan; explanation: GPUSQLExplanation};

type GPUSQLCompiledPlan = Readonly<{
  compile: (graph: GPUCommandGraph<GPUDataFrameQueryParameters>) => CompiledGPUDataFrameQuery;
  [gpuCommandGraphContribution]?: (
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
    options: {id: string}
  ) => GPUCommandGraphContribution<GPUSQLQueryContribution>;
}>;

type GPUSQLAggregationDefinitions = Record<
  string,
  'count' | {count: string} | {sum: string} | {min: string} | {max: string} | {mean: string}
>;

/** Existing global-sort plan and its already-validated controls. */
type GPUSQLSortPlan = GPUSQLCompiledPlan & {readonly options: GPUDataFrameNormalizedSortOptions};

/** Validated join plan with normalized key and hash-index controls. */

type GPUSQLJoinPlan = GPUSQLCompiledPlan & {readonly options: GPUDataFrameNormalizedJoinOptions};

/** Runtime-validated SQL names cross the strongly typed dataframe boundary exactly once. */
type GPUSQLDynamicQuery = GPUSQLCompiledPlan & {
  readonly selectedColumns: readonly string[];
  readonly predicates: readonly GPUExpression<boolean, string>[];
  readonly derivedColumns: readonly GPUDataFrameDerivedColumn[];
  filter: (predicate: GPUExpression<boolean, string>) => GPUSQLDynamicQuery;
  select: (names: readonly string[]) => GPUSQLDynamicQuery;
  withColumn: (
    name: string,
    expression: GPUExpression<number | null, string>
  ) => GPUSQLDynamicQuery;
  groupBy: (key: string) => {
    readonly groupCount: number;
  };
  aggregate: (
    definitions: GPUSQLAggregationDefinitions
  ) => GPUSQLCompiledPlan & {readonly definitions: readonly GPUDataFrameAggregationDefinition[]};
  sortByGlobal: (
    name: string,
    options: {direction: 'ascending' | 'descending'; nulls?: 'first' | 'last'}
  ) => GPUSQLSortPlan & {page: (offset: number, limit?: number) => GPUSQLSortPlan};
  innerJoin: (right: GPUDataFrame, options: {leftOn: string; rightOn: string}) => GPUSQLJoinPlan;
  leftJoin: (right: GPUDataFrame, options: {leftOn: string; rightOn: string}) => GPUSQLJoinPlan;
  semiJoin: (right: GPUDataFrame, options: {leftOn: string; rightOn: string}) => GPUSQLJoinPlan;
  antiJoin: (right: GPUDataFrame, options: {leftOn: string; rightOn: string}) => GPUSQLJoinPlan;
};

/**
 * SQL frontend over explicitly registered, already GPU-resident dataframes.
 *
 * Parsing and planning never upload data, submit work, or read GPU buffers. Arrow upload/output
 * remain explicit `@luma.gl/graph/arrow` operations around the shared GPU table execution core.
 */
export class GPUSQLContext {
  private readonly tables: Readonly<Record<string, GPUDataFrame>>;

  constructor(tables: GPUSQLTables) {
    const registered: Record<string, GPUDataFrame> = {};
    for (const [name, table] of Object.entries(tables)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !(table instanceof GPUDataFrame)) {
        throw new Error('GPUSQL requires valid names mapped to existing GPU dataframes');
      }
      const canonical = name.toLowerCase();
      if (registered[canonical]) throw new Error(`GPUSQL table "${name}" is already registered`);
      registered[canonical] = table;
    }
    this.tables = Object.freeze(registered);
    Object.freeze(this);
  }

  /** Uses the normal SQL parser with an alternate execution backend. @internal */
  static withExecution<Plan>(
    bind: (
      source: string,
      parsed: ReturnType<typeof parseSQLSelectCompound>,
      options: GPUSQLQueryOptions
    ) => Plan
  ): {query(source: string, options?: GPUSQLQueryOptions): Plan} {
    return Object.freeze({
      query: (source: string, options: GPUSQLQueryOptions = {}) =>
        bind(source, parseSQLSelectCompound(source, SQL_PARAMETER_OPTIONS), options)
    });
  }

  /** Parses and validates one immutable SELECT plan without touching registered GPU sources. */
  query(source: string, options: GPUSQLQueryOptions = {}): GPUSQLQuery {
    const {maxJoinProjectionScratchBytes} = options;
    if (
      maxJoinProjectionScratchBytes !== undefined &&
      (!Number.isSafeInteger(maxJoinProjectionScratchBytes) || maxJoinProjectionScratchBytes < 0)
    ) {
      throw new Error('GPUSQL join projection scratch budget must be a nonnegative safe integer');
    }
    /** The math.gl parser handles single and compound queries with one tokenization. */
    const {inputs, ...tail} = parseSQLSelectCompound(source, SQL_PARAMETER_OPTIONS);
    if (inputs.length > 1) {
      return new GPUSQLQuery(source, buildGPUSQLUnion(this.tables, {inputs, ...tail}, options));
    }
    /** A single SELECT uses the same tail parser as the compound route. */
    const statement = lowerGPUSQLStatement({...inputs[0], ...tail});
    return new GPUSQLQuery(
      source,
      buildGPUSQLPlan(
        this.tables,
        statement,
        options.parameters ?? {},
        options.maxMeanScratchBytes,
        options.maxReductionScratchBytes,
        maxJoinProjectionScratchBytes
      )
    );
  }
}

/** Immutable SQL plan lowered directly into existing reusable GPU dataframe command graphs. */
export class GPUSQLQuery {
  /** Original application-owned SQL text, retained solely for diagnostics and inspection. */
  readonly sql: string;
  /** Available during CPU planning, before graph allocation or execution. */
  readonly graphContribution: GPUSQLGraphContributionCapability;
  private readonly plan: GPUSQLBoundPlan;

  /** @internal */
  constructor(sql: string, plan: GPUSQLBoundPlan) {
    this.sql = sql;
    this.plan = plan;
    this.graphContribution = Object.freeze(
      plan.plan[gpuCommandGraphContribution]
        ? {supported: true}
        : {supported: false, executeWith: 'compile', stage: plan.explanation.execution}
    );
    Object.freeze(this);
  }

  /** Returns a frozen plan description without allocating GPU resources. */
  explain(): GPUSQLExplanation {
    return this.plan.explanation;
  }

  /** Whether this plan can contribute its results before the enclosing graph is compiled. */
  get supportsGraphContribution(): boolean {
    return this.graphContribution.supported;
  }

  /** Adds a supported query under a unique ID and transfers the result resources to the graph. */
  [gpuCommandGraphContribution](
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
    options: {id: string}
  ): GPUCommandGraphContribution<GPUSQLQueryContribution> {
    const {plan, explanation} = this.plan;
    const contribute = plan[gpuCommandGraphContribution];
    if (!contribute) {
      throw new Error(`GPU SQL ${explanation.execution} requires query.compile()`);
    }
    return contribute.call(plan, graph, options);
  }

  /** Compiles existing dataframe operations into the caller-owned GPU command graph. */
  compile(graph: GPUCommandGraph<GPUDataFrameQueryParameters>): CompiledGPUDataFrameQuery {
    return this.plan.plan.compile(graph);
  }
}

/** Plans the SELECT after a bounded lateral expansion has materialized its input. @internal */
export function planGPUSQLExpandedSelect(
  source: string,
  statement: ReturnType<typeof parseSQLSelectStatement>,
  frame: GPUDataFrame,
  selectionColumn: string | undefined,
  resolveSource: (reference: GPUSQLColumnReference) => string,
  options: GPUSQLQueryOptions,
  hasSourceColumn: (name: string) => boolean,
  joinedTables?: GPUSQLTables
): GPUSQLQuery {
  return new GPUSQLQuery(
    source,
    buildGPUSQLPlan(
      {...joinedTables, [statement.from.name.toLowerCase()]: frame},
      lowerGPUSQLStatement(joinedTables ? statement : {...statement, joins: []}),
      options.parameters ?? {},
      options.maxMeanScratchBytes,
      options.maxReductionScratchBytes,
      options.maxJoinProjectionScratchBytes,
      {resolveSource, selectionColumn, hasSourceColumn}
    )
  );
}

/** Binds compound branches and resolves the trailing clauses against the first output names. */
function buildGPUSQLUnion(
  tables: Readonly<Record<string, GPUDataFrame>>,
  compound: ReturnType<typeof parseSQLSelectCompound>,
  options: GPUSQLQueryOptions
): GPUSQLBoundPlan {
  /** Bind each branch independently to its own schema and predicates. */
  const branches = compound.inputs.map(input =>
    buildGPUSQLPlan(
      tables,
      lowerGPUSQLStatement(input),
      options.parameters ?? {},
      options.maxMeanScratchBytes,
      options.maxReductionScratchBytes,
      options.maxJoinProjectionScratchBytes
    )
  );
  /** Output names come from the first SELECT list. */
  const columns = branches[0].explanation.columns;
  for (const {explanation} of branches) {
    if (explanation.execution !== 'projection' && explanation.execution !== 'unique-right-join') {
      throw new Error('GPU SQL UNION ALL branches currently require row-returning SELECT queries');
    }
    if (explanation.columns.length !== columns.length)
      throw new Error('GPU SQL UNION ALL requires the same number of columns in every branch');
  }
  if ((compound.offset ?? 0) > 0xffffffff || (compound.limit ?? 0) > 0xffffffff)
    throw new Error('GPU SQL UNION ALL page bounds must fit uint32');
  /** Bounds applied once to the completed compound result. */
  const page =
    compound.offset !== undefined || compound.limit !== undefined
      ? {offset: compound.offset ?? 0, limit: compound.limit ?? 0xffffffff}
      : undefined;
  /** Trailing sort keys resolved in the compound output scope. */
  const ordering = compound.orderBy?.map(
    ({expression, direction, nulls}, index): GPUGlobalSortKey => {
      /** Resolved output column or a one-based SELECT position. */
      const column =
        expression.type === 'Literal' && typeof expression.value === 'number'
          ? getGPUSQLProjectionItem(columns, expression.value, 'ORDER BY')
          : resolveGPUSQLColumn(readGPUSQLColumn(expression), '', columns);
      return {
        column,
        options: {
          direction: direction === 'desc' ? 'descending' : 'ascending',
          nulls: nulls ?? 'last',
          nans: 'last',
          algorithm: 'auto',
          ...(index === 0 ? page : undefined)
        }
      };
    }
  );
  return {
    plan: planGPUDataFrameUnionAll(
      branches.map(({plan}) => ({
        [gpuCommandGraphContribution](graph, contributionOptions) {
          const contribute = plan[gpuCommandGraphContribution];
          // Projection and unique-right join plans always contribute source-aligned rows.
          assert(contribute);
          return contribute.call(plan, graph, contributionOptions);
        }
      })),
      ordering,
      page
    ),
    explanation: Object.freeze({
      table: branches[0].explanation.table,
      execution: 'union-all',
      filtered: branches.some(branch => branch.explanation.filtered),
      columns,
      workingColumns: columns,
      keyCount: ordering?.length ?? 0,
      ...(page ? {page: Object.freeze(page)} : {})
    })
  };
}

function buildGPUSQLPlan(
  tables: Readonly<Record<string, GPUDataFrame>>,
  statement: GPUSQLStatement,
  parameters: GPUDataFrameQueryParameters,
  maxMeanScratchBytes?: number,
  maxReductionScratchBytes?: number,
  maxJoinProjectionScratchBytes?: number,
  expanded?: {
    resolveSource: (reference: GPUSQLColumnReference) => string;
    selectionColumn: string | undefined;
    hasSourceColumn: (name: string) => boolean;
  }
): GPUSQLBoundPlan {
  const frame = tables[statement.table.toLowerCase()];
  if (!frame) throw new Error(`GPUSQL table "${statement.table}" is not registered`);
  let query = new GPUDataFrameQuery(frame, [], frame.columnNames) as unknown as GPUSQLDynamicQuery;
  const qualifier = statement.alias ?? statement.table;
  const resolve =
    expanded?.resolveSource ??
    ((reference: GPUSQLColumnReference): string =>
      resolveGPUSQLColumn(reference, qualifier, frame.columnNames));
  if (expanded?.selectionColumn) {
    // Exclude unpublished capacity before applying the user's predicate or any terminal operation.
    query = query.filter(
      new GPUExpression<boolean, string>({
        kind: 'binary',
        operator: 'equal',
        left: {kind: 'column', name: expanded.selectionColumn},
        right: {kind: 'literal', value: 1}
      })
    );
  }
  /** Finds the lexical codebook of a source column before any gather or aliasing. */
  const sourceTextLabels = (reference: GPUSQLColumnReference): readonly string[] | undefined => {
    /** Optional joined relation used for qualified references. */
    const join = statement.join;
    /** Registered right dataframe, when available. */
    const right = join && tables[join.table.toLowerCase()];
    /** Right-side names use the same ambiguity rule as other WHERE expressions. */
    const source =
      join &&
      right &&
      matchesGPUSQLColumn(reference, join.alias ?? join.table, right.columnNames) &&
      !matchesGPUSQLColumn(reference, qualifier, frame.columnNames)
        ? right
        : frame;
    /** Expanded relations store source columns under their distinct physical names. */
    const name = expanded && source === frame ? expanded.resolveSource(reference) : reference.name;
    if (
      !source.schema.fields.some(
        field => field.name === name && field.metadata?.has(GPU_SQL_TEXT_KEY)
      )
    )
      return undefined;
    /** The Arrow adapter publishes lexical codebooks using dictionary metadata. */
    const dictionary = source.dictionaries[name];
    return dictionary && 'ordered' in dictionary
      ? (dictionary.values as readonly string[])
      : undefined;
  };
  /** A text predicate shares the same scope and column binding as its numeric peers. */
  const bindText =
    (bindColumn: (reference: GPUSQLColumnReference) => string, labelsFor = sourceTextLabels) =>
    (expression: Expression) =>
      lowerGPUSQLTextPredicate(expression, operand => {
        /** Only actual column references can carry a lexical codebook. */
        const reference = readGPUSQLTextReference(operand);
        /** Look up the codebook before resolving the physical field. */
        const labels = reference && labelsFor(reference);
        return reference && labels
          ? {column: column(bindColumn(reference)).node, labels}
          : undefined;
      });
  /** Right-dependent predicates must see the null-extended joined rows. */
  let joinedWhere: Expression | undefined;
  if (statement.predicate) {
    const join = statement.join;
    const right = join && tables[join.table.toLowerCase()];
    let usesRight = false;
    /** Tracks whether the predicate requires a gathered right field. */
    const bindColumn = (reference: GPUSQLColumnReference) => {
      if (
        join &&
        right &&
        matchesGPUSQLColumn(reference, join.alias ?? join.table, right.columnNames) &&
        !matchesGPUSQLColumn(reference, qualifier, frame.columnNames)
      ) {
        usesRight = true;
        return reference.name;
      }
      return resolve(reference);
    };
    /** Text comparison codes are bound before lowering ordinary numeric expressions. */
    const node = lowerSQLExpression(
      statement.predicate,
      parameters,
      bindColumn,
      undefined,
      bindText(bindColumn)
    );
    if (usesRight) {
      if (join?.type !== 'inner' && join?.type !== 'left')
        throw new Error('GPUSQL right WHERE inputs require INNER or LEFT JOIN');
      joinedWhere = statement.predicate;
    } else {
      query = query.filter(new GPUExpression<boolean, string>(node));
    }
  }

  /** Captures the route chosen by the same branch that supplies the executable plan. */
  const describe = (
    plan: GPUSQLCompiledPlan,
    execution: GPUSQLExecution,
    columns: readonly string[],
    workingColumns: readonly string[] = columns,
    keyCount = 0
  ): GPUSQLBoundPlan => ({
    plan,
    explanation: Object.freeze({
      table: statement.table,
      filtered: Boolean(statement.predicate),
      ...(statement.having ? {having: true as const} : {}),
      execution,
      columns: Object.freeze([...columns]),
      workingColumns: Object.freeze([...workingColumns]),
      keyCount,
      ...(statement.join
        ? {join: Object.freeze({table: statement.join.table, type: statement.join.type})}
        : {}),
      ...(statement.limit !== undefined || statement.offset !== undefined
        ? {page: Object.freeze({offset: statement.offset ?? 0, limit: statement.limit})}
        : {})
    })
  });

  /** Binds a single equality join for row-returning and aggregate plans. */
  const bindJoin = (join: NonNullable<GPUSQLStatement['join']>) => {
    const right = tables[join.table.toLowerCase()];
    if (!right) throw new Error(`GPUSQL table "${join.table}" is not registered`);
    const rightQualifier = join.alias ?? join.table;
    const {left: firstOperand, right: secondOperand} = join;
    const matchesLeft = (reference: GPUSQLColumnReference) =>
      matchesGPUSQLColumn(reference, qualifier, frame.columnNames);
    const matchesRight = (reference: GPUSQLColumnReference) =>
      matchesGPUSQLColumn(reference, rightQualifier, right.columnNames);
    const forward = matchesLeft(firstOperand) && matchesRight(secondOperand);
    const reversed = matchesLeft(secondOperand) && matchesRight(firstOperand);
    if (forward && reversed) {
      throw new Error('GPUSQL JOIN key references are ambiguous; qualify the columns');
    }
    const leftKey = resolve(reversed ? secondOperand : firstOperand);
    const rightKey = resolveGPUSQLColumn(
      reversed ? firstOperand : secondOperand,
      rightQualifier,
      right.columnNames
    );
    return {right, leftKey, rightKey};
  };
  const joinMethods = {
    left: 'leftJoin',
    semi: 'semiJoin',
    anti: 'antiJoin',
    inner: 'innerJoin'
  } as const;

  const aggregates = statement.items.filter(item => item.aggregate);
  /** SELECT items evaluated after their nested aggregate calls have completed. */
  const computedAggregates = new Set(
    statement.items.filter(item => item.expression && containsGPUSQLAggregate(item.expression))
  );
  const aggregateCount = aggregates.length + computedAggregates.size;
  if (statement.having && !statement.groupBy && !aggregateCount) {
    throw new Error('GPUSQL HAVING requires GROUP BY or an aggregate');
  }
  if (aggregateCount > 0 || statement.having || statement.groupBy) {
    let aggregateJoin: GPUAggregateJoin | undefined;
    const rightColumns: GPUJoinRightColumn[] = [];
    const joinedFormats = new Map<string, string | undefined>();
    /** Scalar inputs that depend on the joined payload and run after gathering it. */
    const joinedExpressions: GPUDataFrameDerivedColumn[] = [];
    if (statement.join) {
      const {right, leftKey, rightKey} = bindJoin(statement.join);
      const type = statement.join.type;
      const join = query[joinMethods[type]](right, {leftOn: leftKey, rightOn: rightKey});
      aggregateJoin = {
        right,
        type,
        options: join.options,
        rightColumns,
        expressions: joinedExpressions,
        maxProjectionScratchBytes: maxJoinProjectionScratchBytes
      };
    }
    const definitions: GPUSQLAggregationDefinitions = Object.create(null);
    const reservedNames = new Set(frame.columnNames);
    const outputNames = new Map<GPUSQLSelectItem, string>();
    const aggregateOutputs = new Map<string, string>();
    /** Computed SELECT fields produced by the post-aggregate projection. */
    const resultExpressions: GPUDataFrameDerivedColumn[] = [];
    let inputIndex = 0;

    /** Binds fields in aggregate inputs and grouping keys to the correct join side. */
    const resolveAggregateSource = (reference: GPUSQLColumnReference, register = true): string => {
      const join = statement.join;
      if (aggregateJoin && join) {
        const right = aggregateJoin.right;
        if (
          matchesGPUSQLColumn(reference, join.alias ?? join.table, right.columnNames) &&
          !matchesGPUSQLColumn(reference, qualifier, frame.columnNames)
        ) {
          if (join.type !== 'inner' && join.type !== 'left') {
            throw new Error('GPUSQL right aggregate inputs require INNER or LEFT JOIN');
          }
          const existing = rightColumns.find(candidate => candidate.source === reference.name);
          if (existing) return existing.name;
          if (!register) throw new Error('GPUSQL group key does not reference this right column');
          let name: string;
          do {
            name = '__sqlJoinAggregateInput' + inputIndex++;
          } while (reservedNames.has(name));
          reservedNames.add(name);
          rightColumns.push({name, source: reference.name});
          joinedFormats.set(
            name,
            right.schema.fields.find(field => field.name === reference.name)?.format
          );
          return name;
        }
      }
      return resolve(reference);
    };

    /** Lowers source expressions with both sides of a unique-right join in scope. */
    const bindAggregateInput = (expression: Expression): GPUExpressionNode =>
      lowerSQLExpression(
        expression,
        parameters,
        resolveAggregateSource,
        undefined,
        bindText(resolveAggregateSource)
      );

    if (joinedWhere && aggregateJoin) {
      aggregateJoin = {
        ...aggregateJoin,
        predicate: new GPUExpression<boolean, string>(bindAggregateInput(joinedWhere))
      };
    }

    /** Schedules computed join inputs after gathering only when they depend on right payloads. */
    const materializeAggregateSource = (name: string, node: GPUExpressionNode): void => {
      const expression = new GPUExpression<number | null, string>(node);
      if (
        !getGPUExpressionColumnNames(expression).some(columnName => joinedFormats.has(columnName))
      ) {
        query = query.withColumn(name, expression);
        return;
      }
      const formats = new Map<string, string | undefined>(
        frame.schema.fields.map(field => [
          field.name,
          frame.table.gpuColumns[field.name]?.format ?? field.format
        ])
      );
      for (const [columnName, format] of joinedFormats) formats.set(columnName, format);
      const format = getGPUExpressionResultFormats(node, formats).values().next().value;
      joinedFormats.set(name, format ?? 'float32');
      joinedExpressions.push({name, expression});
    };

    /** Registers an aggregate and materializes its computed input when needed. */
    const registerAggregate = (
      operation: NonNullable<GPUSQLSelectItem['aggregate']>,
      input?: GPUExpressionNode,
      alias?: string
    ): string => {
      let inputColumn = input?.kind === 'column' ? input.name : undefined;
      if (input && input.kind !== 'column') {
        if (!alias)
          throw new Error('GPUSQL computed aggregate inputs require an explicit AS alias');
        do {
          inputColumn = '__sqlAggregateInput' + inputIndex++;
        } while (reservedNames.has(inputColumn));
        reservedNames.add(inputColumn);
        materializeAggregateSource(inputColumn, input);
      }
      const sourceName = rightColumns.find(candidate => candidate.name === inputColumn)?.source;
      const name = alias ?? `${operation}_${sourceName ?? inputColumn ?? 'all'}`;
      if (Object.hasOwn(definitions, name)) {
        throw new Error(`GPUSQL aggregate alias "${name}" is duplicated`);
      }
      aggregateOutputs.set(JSON.stringify([operation, input ?? null]), name);
      definitions[name] =
        operation === 'count'
          ? inputColumn === undefined
            ? 'count'
            : {count: inputColumn}
          : ({[operation]: inputColumn!} as
              | {sum: string}
              | {min: string}
              | {max: string}
              | {mean: string});
      return name;
    };
    for (const item of aggregates) {
      const input = item.aggregateInput && bindAggregateInput(item.aggregateInput);
      outputNames.set(item, registerAggregate(item.aggregate!, input, item.alias));
    }
    /** Resolves or registers an aggregate used by a post-group clause. */
    const bindAggregateCall = (call: Extract<Expression, {type: 'CallExpression'}>) => {
      const operation = getGPUSQLAggregateOperation(call);
      if (!operation) return undefined;
      if (call.arguments.length !== 1) throw new Error('GPUSQL aggregates require one argument');
      const argument = call.arguments[0] as Expression;
      const wildcard = argument.type === 'Identifier' && argument['sqlWildcard'] === true;
      if (wildcard && operation !== 'count') {
        throw new Error('GPUSQL only permits COUNT(*) as a wildcard aggregation');
      }
      const input = wildcard ? undefined : bindAggregateInput(argument);
      const output = aggregateOutputs.get(JSON.stringify([operation, input ?? null]));
      if (output !== undefined) return column(output).node;
      let hiddenName: string;
      do {
        hiddenName = '__sqlPostGroupAggregate' + inputIndex++;
      } while (reservedNames.has(hiddenName) || Object.hasOwn(definitions, hiddenName));
      reservedNames.add(hiddenName);
      return column(registerAggregate(operation, input, hiddenName)).node;
    };
    /** Names computed fields up front so hidden reductions cannot collide with them. */
    const reserveAggregateOutputs = (occupied: Set<string>): void => {
      for (const item of computedAggregates) {
        const name = item.alias;
        if (!name)
          throw new Error('GPUSQL computed aggregate outputs require an explicit AS alias');
        if (occupied.has(name))
          throw new Error('GPUSQL output column "' + name + '" is duplicated');
        occupied.add(name);
        reservedNames.add(name);
        outputNames.set(item, name);
      }
    };
    /** Binds aggregate expressions without allowing a SELECT item to read another SELECT alias. */
    const bindAggregateOutputs = (
      resolveSource: (reference: GPUSQLColumnReference) => string,
      resolveKey?: (expression: Expression) => GPUExpressionNode | undefined
    ): void => {
      for (const item of computedAggregates) {
        const node = lowerSQLExpression(
          item.expression!,
          parameters,
          resolveSource,
          bindAggregateCall,
          resolveKey
        );
        resultExpressions.push({
          name: outputNames.get(item)!,
          expression: new GPUExpression<number | null, string>(node)
        });
      }
    };

    /** Binds a post-aggregation predicate against SELECT output and hidden reductions. */
    const bindHaving = (resolveColumn: (reference: GPUSQLColumnReference) => string) =>
      statement.having
        ? new GPUExpression<boolean, string>(
            lowerSQLExpression(statement.having, parameters, resolveColumn, bindAggregateCall)
          )
        : undefined;
    /** Page bounds independent of the terminal execution route. */
    const page =
      statement.offset !== undefined || statement.limit !== undefined
        ? {offset: statement.offset ?? 0, limit: statement.limit ?? 0xffffffff}
        : undefined;
    if (statement.groupBy !== undefined) {
      if (
        maxMeanScratchBytes !== undefined &&
        (!Number.isSafeInteger(maxMeanScratchBytes) || maxMeanScratchBytes < 4)
      ) {
        throw new Error('GPUSQL mean scratch budget requires at least four bytes');
      }
      const keyItems = statement.items.filter(
        item => !item.aggregate && !computedAggregates.has(item)
      );
      const occupied = new Set(Object.keys(definitions));
      const selectedKeys = new Map<string, {source: string; output: string}>();
      const keyByItem = new Map<GPUSQLSelectItem, {source: string; output: string}>();
      /** Reuses a source field or creates an internal column for a computed group key. */

      const derivedColumnsForGrouping = new Set<string>();
      const materializeKey = (expression: GPUExpressionNode): string => {
        if (expression.kind === 'column') return expression.name;
        let source: string;
        do {
          source = '__sqlGroupKey' + inputIndex++;
        } while (reservedNames.has(source));
        reservedNames.add(source);
        derivedColumnsForGrouping.add(source);
        materializeAggregateSource(source, expression);
        return source;
      };
      for (const item of keyItems) {
        if (!item.expression) {
          throw new Error('GPUSQL grouped SELECT requires explicit key expressions');
        }
        const expression = bindAggregateInput(item.expression);
        const output =
          item.alias ??
          (expression.kind === 'column'
            ? (rightColumns.find(candidate => candidate.name === expression.name)?.source ??
              expression.name)
            : undefined);
        if (!output) throw new Error('GPUSQL computed group keys require an explicit AS alias');
        if (occupied.has(output)) {
          throw new Error('GPUSQL output column "' + output + '" is duplicated');
        }
        const signature = JSON.stringify(expression);
        if (selectedKeys.has(signature)) {
          throw new Error('GPUSQL grouped queries must select each GROUP BY key exactly once');
        }
        const key = {source: materializeKey(expression), output};
        selectedKeys.set(signature, key);
        keyByItem.set(item, key);
        occupied.add(output);
        outputNames.set(item, output);
      }

      /** Unprojected groups keyed by their bound expression. */
      const hiddenKeys = new Map<string, {source: string; output?: string}>();
      const keys = statement.groupBy.map<{source: string; output?: string}>(reference => {
        if (reference.type === 'Literal' && typeof reference.value === 'number') {
          const item = getGPUSQLProjectionItem(statement.items, reference.value, 'GROUP BY');
          const key = keyByItem.get(item);
          if (!key) throw new Error('GPUSQL GROUP BY position must reference a group key directly');
          return key;
        }
        if (
          reference.type === 'Identifier' &&
          !('gpuSQLParameter' in reference) &&
          !(
            expanded?.hasSourceColumn(reference.name) ??
            (frame.columnNames.includes(reference.name) ||
              aggregateJoin?.right.columnNames.includes(reference.name))
          )
        ) {
          const alias = keyItems.find(item => item.alias === reference.name);
          if (alias) return keyByItem.get(alias)!;
        }
        const expression = bindAggregateInput(reference);
        const signature = JSON.stringify(expression);
        const existing = selectedKeys.get(signature) ?? hiddenKeys.get(signature);
        if (existing) return existing;
        const key = {source: materializeKey(expression)};
        hiddenKeys.set(signature, key);
        return key;
      });
      const uniqueKeys = new Set(keys);
      if (uniqueKeys.size !== keys.length) {
        throw new Error('GPUSQL GROUP BY keys must be distinct');
      }
      if ([...selectedKeys.values()].some(key => !uniqueKeys.has(key))) {
        throw new Error(
          'GPUSQL grouped queries must group by every non-aggregate SELECT expression'
        );
      }

      reserveAggregateOutputs(occupied);
      const columns = statement.items.map(item => outputNames.get(item)!);
      for (const name of columns) reservedNames.add(name);
      /** Key-only and hidden-key queries emit observed groups, including dictionary inputs. */
      const observed =
        aggregateCount === 0 ||
        keys.length > 1 ||
        keys[0].output === undefined ||
        !frame.dictionaries[keys[0].source] ||
        frame.schema.fields.some(
          field => field.name === keys[0].source && field.metadata?.has(GPU_SQL_TEXT_KEY)
        );

      /** Publishes only the hidden grouping keys referenced by a terminal clause. */
      const publishKey = (expression: GPUExpressionNode): string | undefined => {
        /** Canonical signature shared with SELECT and GROUP BY binding. */
        const signature = JSON.stringify(expression);
        /** Existing group descriptor also used by the execution planner. */
        const key = selectedKeys.get(signature) ?? hiddenKeys.get(signature);
        if (!key) return undefined;
        if (key.output === undefined) {
          /** Temporary column name reserved until final projection. */
          let name = '__sqlPostGroupKey';
          while (reservedNames.has(name) || Object.hasOwn(definitions, name)) name += '_';
          reservedNames.add(name);
          key.output = name;
        }
        return key.output;
      };
      /** Resolves source fields that are grouped directly. */
      const resolveGroupedSource = (reference: GPUSQLColumnReference): string => {
        const key = publishKey(column(resolveAggregateSource(reference)).node);
        if (!key)
          throw new Error('GPUSQL grouped expression requires a SELECT output or group key');
        return key;
      };
      /** Whether a terminal expression can contain a computed source key as a subtree. */
      const hasComputedKey = keys.some(key => derivedColumnsForGrouping.has(key.source));
      /** Converts an exact computed key occurrence to its grouped output. */
      const resolveGroupedKey = (expression: Expression): GPUExpressionNode | undefined => {
        if (
          !hasComputedKey ||
          expression.type === 'Identifier' ||
          expression.type === 'MemberExpression'
        )
          return undefined;
        let node: GPUExpressionNode;
        try {
          node = lowerSQLExpression(expression, parameters, reference =>
            resolveAggregateSource(reference, false)
          );
        } catch {
          // Aliases and aggregates are resolved by the terminal expression binder.
          return undefined;
        }
        const key = publishKey(node);
        return key === undefined ? undefined : column(key).node;
      };
      /** Selected aggregate expressions can compare grouped text keys in source scope. */
      const bindGroupSourceText = bindText(resolveGroupedSource);
      bindAggregateOutputs(
        resolveGroupedSource,
        expression => resolveGroupedKey(expression) ?? bindGroupSourceText(expression)
      );
      /** HAVING and ORDER BY can also see SELECT aliases. */
      const resolveGroupedColumn = (reference: GPUSQLColumnReference): string =>
        !reference.qualifier && columns.includes(reference.name)
          ? reference.name
          : resolveGroupedSource(reference);
      /** A projected group alias uses its original lexical codebook. */
      const groupedTextLabels = (reference: GPUSQLColumnReference) => {
        if (reference.qualifier || !columns.includes(reference.name))
          return sourceTextLabels(reference);
        /** A terminal alias can refer only to a grouped key or an aggregate output. */
        const expression = keyItems.find(
          item => outputNames.get(item) === reference.name
        )?.expression;
        /** Only a direct source key retains a lexical codebook. */
        const source = expression && readGPUSQLTextReference(expression);
        return source && sourceTextLabels(source);
      };
      /** Compiles text expressions against the group row layout. */
      const bindGroupedText = bindText(resolveGroupedColumn, groupedTextLabels);
      /** Shares the grouped scope between HAVING and ORDER BY. */
      const bindGroupedExpression = (expression: Expression) =>
        lowerSQLExpression(
          expression,
          parameters,
          resolveGroupedColumn,
          bindAggregateCall,
          occurrence => resolveGroupedKey(occurrence) ?? bindGroupedText(occurrence)
        );
      /** Predicate evaluated on group rows before ordering. */
      const having = statement.having
        ? new GPUExpression<boolean, string>(bindGroupedExpression(statement.having))
        : undefined;
      /** Numeric expressions computed on group rows for sort keys. */
      const sortExpressions: GPUDataFrameDerivedColumn[] = [];
      /** Stable sort keys evaluated on the grouped result. */
      const ordering: GPUGlobalSortKey[] | undefined = statement.orderBy?.map(
        ({expression, direction, nulls}, index) => {
          /** Resolve an ordinal to its public output before lowering scalar expressions. */
          const node =
            expression.type === 'Literal' && typeof expression.value === 'number'
              ? column(getGPUSQLProjectionItem(columns, expression.value, 'ORDER BY')).node
              : bindGroupedExpression(expression);
          let sortColumn: string;
          if (node.kind === 'column') {
            sortColumn = node.name;
          } else {
            sortColumn = '__sqlPostGroupSort';
            while (reservedNames.has(sortColumn) || Object.hasOwn(definitions, sortColumn))
              sortColumn += '_';
            reservedNames.add(sortColumn);
            sortExpressions.push({
              name: sortColumn,
              expression: new GPUExpression<number | null, string>(node)
            });
          }
          return {
            column: sortColumn,
            options: {
              direction,
              nulls: nulls ?? 'last',
              nans: 'last',
              algorithm: 'auto',
              ...(index === 0 ? {limit: statement.limit, offset: statement.offset} : {})
            }
          };
        }
      );
      const {predicates, selectedColumns, derivedColumns} = query;
      /** A key-only result uses observed groups without scheduling aggregate reductions. */
      const normalized = Object.keys(definitions).length
        ? normalizeGPUDataFrameAggregations<GPUTypeMap, string, GPUTypeMap>(
            {...query, source: frame},
            keys[0].output,
            definitions,
            joinedFormats
          )
        : [];

      if (observed) {
        for (const {source} of keys) {
          const format =
            joinedFormats.get(source) ??
            frame.schema.fields.find(field => field.name === source)?.format;
          if (
            !derivedColumns.some(column => column.name === source) &&
            format !== 'uint32' &&
            format !== 'sint32' &&
            format !== 'float32'
          ) {
            throw new Error('GPUSQL GROUP BY requires 32-bit numeric or dictionary keys');
          }
        }
        return describe(
          planGPUDataFrameObservedAggregation(
            frame,
            predicates,
            selectedColumns,
            derivedColumns,
            keys,
            normalized,
            columns,
            ordering,
            having,
            aggregateJoin,
            maxMeanScratchBytes,
            maxReductionScratchBytes,
            ordering ? undefined : page,
            sortExpressions,
            resultExpressions
          ),
          'observed-grouping',
          columns,
          selectedColumns,
          keys.length
        );
      }

      const [key] = keys;
      const {groupCount} = query.groupBy(key.source);
      return describe(
        planGPUDataFrameGroupedAggregation(
          frame,
          predicates,
          selectedColumns,
          derivedColumns,
          key.source,
          groupCount,
          normalized,
          {key: key.output!, columns},
          ordering,
          having,
          aggregateJoin,
          maxMeanScratchBytes,
          maxReductionScratchBytes,
          ordering ? undefined : page,
          sortExpressions,
          resultExpressions
        ),
        'dense-grouping',
        columns,
        selectedColumns,
        1
      );
    }
    if (aggregateCount !== statement.items.length) {
      throw new Error('GPUSQL global aggregates cannot mix ordinary source columns');
    }
    reserveAggregateOutputs(new Set(Object.keys(definitions)));
    bindAggregateOutputs(() => {
      throw new Error('GPUSQL global aggregate expressions cannot reference an ungrouped column');
    });
    /** Public aggregate names in SELECT order. */
    const columns = statement.items.map(item => outputNames.get(item)!);
    /** Bind before normalization to include hidden reductions in the compiled plan. */
    const having = bindHaving(reference => resolveGPUSQLColumn(reference, '', columns));
    for (const {expression} of statement.orderBy ?? []) {
      if (expression.type === 'Literal' && typeof expression.value === 'number') {
        getGPUSQLProjectionItem(columns, expression.value, 'ORDER BY');
      } else if (!(expression.type === 'CallExpression' && bindAggregateCall(expression))) {
        resolveGPUSQLColumn(readGPUSQLColumn(expression), '', columns);
      }
    }
    const normalized = normalizeGPUDataFrameGlobalAggregations<GPUTypeMap, string, GPUTypeMap>(
      {...query, source: frame},
      definitions,
      joinedFormats
    );
    const {predicates, selectedColumns, derivedColumns} = query;
    return describe(
      planGPUDataFrameAggregation(
        frame,
        predicates,
        selectedColumns,
        derivedColumns,
        normalized,
        aggregateJoin,
        {columns, having, page, expressions: resultExpressions}
      ),
      'global-aggregation',
      columns,
      query.selectedColumns
    );
  }
  const selected: string[] = [];
  const rightColumns: GPUJoinRightColumn[] = [];
  const joinedExpressions: GPUDataFrameDerivedColumn[] = [];
  const joinedLeftInputs = new Set<string>();
  const joinedRightInputs = new Map<string, string>();
  const boundJoin = statement.join && bindJoin(statement.join);
  const rightQualifier = statement.join && (statement.join.alias ?? statement.join.table);
  const reservedNames = new Set([
    ...frame.columnNames,
    ...(boundJoin?.right.columnNames ?? []),
    ...statement.items.flatMap(item => (item.alias ? [item.alias] : []))
  ]);
  /** Binds modelled left and right inputs used by SELECT and hidden ORDER BY expressions. */
  const bindJoinedProjection = (expression: Expression, allowSelectAliases = false) => {
    /** A nested ORDER BY reference may name a plain projected source column. */
    const sourceReference = (reference: GPUSQLColumnReference): GPUSQLColumnReference => {
      if (!allowSelectAliases || reference.qualifier) return reference;
      /** Only direct source-column aliases retain a dictionary codebook. */
      const projected = statement.items.find(item => item.alias === reference.name)?.expression;
      return (projected && readGPUSQLTextReference(projected)) || reference;
    };
    let usesRight = false;
    const leftInputs = new Set<string>();
    /** Schedules requested right fields through the existing gather projection. */
    const bindColumn = (requested: GPUSQLColumnReference) => {
      /** Resolve alias leaves in the same namespace as explicit source references. */
      const reference = sourceReference(requested);
      if (
        boundJoin &&
        rightQualifier &&
        matchesGPUSQLColumn(reference, rightQualifier, boundJoin.right.columnNames) &&
        !matchesGPUSQLColumn(reference, qualifier, frame.columnNames)
      ) {
        usesRight = true;
        let name = joinedRightInputs.get(reference.name);
        if (!name) {
          name = `__gpu_join_right_${joinedRightInputs.size}`;
          while (reservedNames.has(name)) name += '_';
          reservedNames.add(name);
          joinedRightInputs.set(reference.name, name);
          rightColumns.push({name, source: reference.name});
        }
        return name;
      }
      const name = resolve(reference);
      leftInputs.add(name);
      return name;
    };
    /** Binds codebook comparisons after collecting the associated left and right columns. */
    const node = lowerSQLExpression(
      expression,
      parameters,
      bindColumn,
      undefined,
      bindText(bindColumn, reference => sourceTextLabels(sourceReference(reference)))
    );
    return {node, usesRight, leftInputs};
  };
  for (const item of statement.items) {
    if (item.star) {
      if (statement.items.length !== 1)
        throw new Error('GPUSQL SELECT * cannot include other columns');
      selected.push(...frame.columnNames);
      continue;
    }
    const expression = item.expression!;
    if (
      boundJoin &&
      rightQualifier &&
      (expression.type === 'MemberExpression' ||
        (expression.type === 'Identifier' && !('gpuSQLParameter' in expression)))
    ) {
      const reference = readGPUSQLColumn(expression);
      const matchesRight = matchesGPUSQLColumn(
        reference,
        rightQualifier,
        boundJoin.right.columnNames
      );
      const matchesLeft = matchesGPUSQLColumn(reference, qualifier, frame.columnNames);
      if (matchesRight && !matchesLeft) {
        if (statement.join?.type !== 'inner' && statement.join?.type !== 'left') {
          throw new Error('GPUSQL right projections require INNER or LEFT JOIN');
        }
        const name = item.alias ?? reference.name;
        if (selected.includes(name))
          throw new Error(`GPUSQL output column "${name}" is duplicated`);
        selected.push(name);
        rightColumns.push({name, source: reference.name});
        continue;
      }
    }
    const {node, usesRight, leftInputs} = bindJoinedProjection(expression);
    const name = item.alias ?? (node.kind === 'column' ? node.name : undefined);
    if (!name) throw new Error('GPUSQL computed SELECT expressions require an explicit AS alias');
    if (selected.includes(name)) throw new Error(`GPUSQL output column "${name}" is duplicated`);
    if (usesRight) {
      if (statement.join?.type !== 'inner' && statement.join?.type !== 'left') {
        throw new Error('GPUSQL right projections require INNER or LEFT JOIN');
      }
      if (frame.columnNames.includes(name)) {
        throw new Error(`GPUSQL derived alias "${name}" conflicts with an existing source column`);
      }
      joinedExpressions.push({name, expression: new GPUExpression<number | null, string>(node)});
      for (const input of leftInputs) joinedLeftInputs.add(input);
      selected.push(name);
      continue;
    }
    if (node.kind !== 'column' || node.name !== name) {
      if (frame.columnNames.includes(name)) {
        throw new Error(`GPUSQL derived alias "${name}" conflicts with an existing source column`);
      }
      query = query.withColumn(name, new GPUExpression<number | null, string>(node));
    }
    selected.push(name);
  }

  if (statement.join) {
    /** Predicate inputs are retained even when the SELECT list omits them. */
    let predicate: GPUExpression<boolean, string> | undefined;
    if (joinedWhere) {
      const {node, leftInputs} = bindJoinedProjection(joinedWhere);
      for (const input of leftInputs) joinedLeftInputs.add(input);
      predicate = new GPUExpression<boolean, string>(node);
    }
    /** Explicit page bounds for either ordered or source-order join results. */
    const page =
      statement.limit !== undefined || statement.offset !== undefined
        ? {offset: statement.offset ?? 0, limit: statement.limit ?? 0xffffffff}
        : undefined;
    /** Working outputs include hidden sort expressions until the final projection. */
    const orderedColumns = [...selected];
    /** Joined ORDER BY binds aliases, ordinals, and source expressions. */
    const ordering = statement.orderBy?.map(
      ({expression, direction, nulls}, index): GPUGlobalSortKey => {
        let name: string;
        if (expression.type === 'Literal' && typeof expression.value === 'number') {
          name = getGPUSQLProjectionItem(selected, expression.value, 'ORDER BY');
        } else if (
          expression.type === 'Identifier' &&
          !('gpuSQLParameter' in expression) &&
          selected.includes(expression.name)
        ) {
          name = expression.name;
        } else {
          const {node, usesRight, leftInputs} = bindJoinedProjection(expression, true);
          if (usesRight && statement.join?.type !== 'inner' && statement.join?.type !== 'left')
            throw new Error('GPUSQL right sort keys require INNER or LEFT JOIN');
          for (const input of leftInputs) joinedLeftInputs.add(input);
          name = '__sqlJoinSortKey';
          while (reservedNames.has(name)) name += '_';
          reservedNames.add(name);
          orderedColumns.push(name);
          joinedExpressions.push({
            name,
            expression: new GPUExpression<number | null, string>(node)
          });
        }
        return {
          column: name,
          options: {
            direction,
            nulls: nulls ?? 'last',
            nans: 'last',
            algorithm: 'auto',
            ...(index === 0 ? page : undefined)
          }
        };
      }
    );
    const {right, leftKey, rightKey} = boundJoin!;
    for (const {name} of rightColumns) {
      if (joinedLeftInputs.has(name)) {
        throw new Error(
          `GPUSQL right output alias "${name}" conflicts with a joined expression input`
        );
      }
    }
    const joinedExpressionNames = new Set(joinedExpressions.map(column => column.name));
    const projectedColumns = selected.filter(name => !joinedExpressionNames.has(name));
    const leftColumns = [
      ...new Set([
        ...projectedColumns.filter(name => !rightColumns.some(column => column.name === name)),
        ...joinedLeftInputs
      ])
    ];
    const projectionColumns = [
      ...new Set([...projectedColumns, ...joinedLeftInputs, ...joinedRightInputs.values()])
    ];
    const keyIsSelected = leftColumns.includes(leftKey);
    const workingColumns = keyIsSelected ? leftColumns : [...leftColumns, leftKey];
    const workingQuery = query.select(workingColumns);
    const joinType = statement.join.type;
    const join = workingQuery[joinMethods[joinType]](right, {leftOn: leftKey, rightOn: rightKey});
    if (keyIsSelected && rightColumns.length === 0 && !ordering && !page) {
      return describe(join, 'unique-right-join', selected, workingColumns, 1);
    }

    const {predicates, derivedColumns} = workingQuery;
    return describe(
      planGPUDataFrameJoin(
        frame,
        predicates,
        workingColumns,
        derivedColumns,
        right,
        join.options,
        joinType,
        projectionColumns,
        rightColumns,
        maxJoinProjectionScratchBytes,
        joinedExpressions.length
          ? {columns: orderedColumns, derivedColumns: joinedExpressions}
          : undefined,
        ordering || page || predicate ? {columns: selected, ordering, page, predicate} : undefined
      ),
      'unique-right-join',
      selected,
      workingColumns,
      1
    );
  }

  if (statement.orderBy) {
    const workingColumns = new Set(selected);
    /** Sort expressions can refer to selected aliases or source columns. */
    const resolveSortColumn = (reference: GPUSQLColumnReference): string =>
      !reference.qualifier && selected.includes(reference.name)
        ? reference.name
        : resolve(reference);
    /** A direct projected alias still refers to its source text dictionary. */
    const sortTextLabels = (reference: GPUSQLColumnReference) => {
      /** Explicit aliases are visible before ordinary unqualified source names. */
      const projection =
        !reference.qualifier && statement.items.find(item => item.alias === reference.name);
      if (!projection) return sourceTextLabels(reference);
      /** A computed projection has no source text codebook. */
      const source = projection.expression && readGPUSQLTextReference(projection.expression);
      return source && sourceTextLabels(source);
    };
    /** Binds comparisons nested inside numeric standalone order expressions. */
    const bindSortText = bindText(resolveSortColumn, sortTextLabels);
    const resolvedKeys = statement.orderBy.map(({expression, direction, nulls}) => {
      let orderColumn: string;
      if (expression.type === 'Literal' && typeof expression.value === 'number') {
        orderColumn = getGPUSQLProjectionItem(selected, expression.value, 'ORDER BY');
      } else if (
        expression.type === 'Identifier' &&
        !('gpuSQLParameter' in expression) &&
        selected.includes(expression.name)
      ) {
        orderColumn = expression.name;
      } else {
        const sortExpression = lowerSQLExpression(
          expression,
          parameters,
          resolveSortColumn,
          undefined,
          bindSortText
        );
        if (sortExpression.kind === 'column') {
          orderColumn = sortExpression.name;
        } else {
          orderColumn = '__sqlOrderKey';
          while (frame.columnNames.includes(orderColumn) || workingColumns.has(orderColumn)) {
            orderColumn += '_';
          }
          query = query.withColumn(
            orderColumn,
            new GPUExpression<number | null, string>(sortExpression)
          );
        }
      }
      workingColumns.add(orderColumn);
      return {column: orderColumn, direction, nulls};
    });

    const columns = [...workingColumns];
    const workingQuery = query.select(columns);
    const plans = resolvedKeys.map(({column, direction, nulls}) => ({
      column,
      plan: workingQuery.sortByGlobal(column, {direction, nulls})
    }));
    const [{column, plan: sort}, ...secondary] = plans;
    const page =
      statement.limit === undefined && statement.offset === undefined
        ? sort
        : sort.page(statement.offset ?? 0, statement.limit);
    const projection = columns.length > selected.length ? selected : undefined;

    const {predicates, derivedColumns} = workingQuery;
    const additionalKeys: GPUGlobalSortKey[] = secondary.map(key => ({
      column: key.column,
      options: key.plan.options
    }));
    return describe(
      planGPUDataFrameGlobalSort(
        frame,
        predicates,
        columns,
        derivedColumns,
        column,
        page.options,
        projection,
        additionalKeys
      ),
      'global-sort',
      selected,
      columns,
      plans.length
    );
  }
  if (statement.limit !== undefined || statement.offset !== undefined) {
    return describe(
      planGPUDataFrameSourcePage(
        frame,
        query.predicates,
        selected,
        query.derivedColumns,
        statement.offset ?? 0,
        statement.limit ?? 0xffffffff
      ),
      'source-page',
      selected
    );
  }
  return describe(query.select(selected), 'projection', selected);
}

/** Formats the source spelling for diagnostics. */
function formatGPUSQLColumn({name, qualifier}: GPUSQLColumnReference): string {
  return qualifier === undefined ? name : qualifier + '.' + name;
}

/** Checks whether a join operand can bind to one side of the join. */
function matchesGPUSQLColumn(
  reference: GPUSQLColumnReference,
  qualifier: string,
  columns: readonly string[]
): boolean {
  return (
    (reference.qualifier === undefined ||
      reference.qualifier.toLowerCase() === qualifier.toLowerCase()) &&
    columns.includes(reference.name)
  );
}

/** Binds a parsed reference to an exact dataframe field. */
function resolveGPUSQLColumn(
  reference: GPUSQLColumnReference,
  qualifier: string,
  columns: readonly string[]
): string {
  if (
    reference.qualifier !== undefined &&
    reference.qualifier.toLowerCase() !== qualifier.toLowerCase()
  ) {
    throw new Error(
      'GPUSQL column "' + formatGPUSQLColumn(reference) + '" has an unknown table qualifier'
    );
  }
  if (!columns.includes(reference.name)) {
    throw new Error('GPUSQL column "' + formatGPUSQLColumn(reference) + '" does not exist');
  }
  return reference.name;
}

/** Reads the reduction supported by GPU SQL, including the SQL AVG spelling. */
function getGPUSQLAggregateOperation(
  call: Extract<Expression, {type: 'CallExpression'}>
): GPUSQLSelectItem['aggregate'] {
  const name = call.callee.type === 'Identifier' ? String(call.callee['name']).toLowerCase() : '';
  switch (name) {
    case 'count':
    case 'sum':
    case 'min':
    case 'max':
    case 'mean':
      return name;
    case 'avg':
      return 'mean';
    default:
      return undefined;
  }
}

/** Detects reduction calls nested in a scalar SELECT expression. */
export function containsGPUSQLAggregate(expression: Expression): boolean {
  switch (expression.type) {
    case 'CallExpression':
      return (
        Boolean(getGPUSQLAggregateOperation(expression)) ||
        expression.arguments.some(argument => containsGPUSQLAggregate(argument as Expression))
      );
    case 'BinaryExpression':
    case 'LogicalExpression':
      return (
        containsGPUSQLAggregate(expression.left as Expression) ||
        containsGPUSQLAggregate(expression.right as Expression)
      );
    case 'UnaryExpression':
      return containsGPUSQLAggregate(expression.argument as Expression);
    case 'ConditionalExpression':
      return [expression.test, expression.consequent, expression.alternate].some(child =>
        containsGPUSQLAggregate(child as Expression)
      );
    default:
      return false;
  }
}

/** Parameters retain their names and receive encoding-time values. */
export const SQL_PARAMETER_OPTIONS = {
  parseParameter: (name: string) => ({type: 'Identifier' as const, name, gpuSQLParameter: true})
};

/** Converts one shared parser input into the GPU planner's supported statement. */
function lowerGPUSQLStatement(
  statement: ReturnType<typeof parseSQLSelectStatement>
): GPUSQLStatement {
  if (statement.offset !== undefined && statement.offset > 0xffffffff) {
    throw new Error('GPUSQL OFFSET must fit an unsigned 32-bit row count');
  }
  if (statement.joins.length > 1) throw new Error('GPUSQL currently supports one JOIN');
  if (statement.limit !== undefined && statement.limit > 0xffffffff) {
    throw new Error('GPUSQL LIMIT must fit an unsigned 32-bit row count');
  }
  const items: GPUSQLSelectItem[] = statement.select?.map(({expression, alias}) => {
    const aggregate =
      expression.type === 'CallExpression' ? getGPUSQLAggregateOperation(expression) : undefined;
    if (aggregate && expression.type === 'CallExpression') {
      if (expression.arguments.length !== 1) {
        throw new Error('GPUSQL aggregates require one argument');
      }
      const argument = expression.arguments[0] as Expression;
      const wildcard = argument.type === 'Identifier' && argument['sqlWildcard'] === true;
      if (wildcard && aggregate !== 'count') {
        throw new Error('GPUSQL only permits COUNT(*) as a wildcard aggregation');
      }
      return {aggregate, ...(wildcard ? {} : {aggregateInput: argument}), alias};
    }
    return {expression, alias};
  }) ?? [{star: true}];
  const join = statement.joins[0];
  if (statement.from.inputTable !== undefined || join?.table.inputTable !== undefined) {
    throw new Error('GPUSQL does not support table functions');
  }
  let loweredJoin: GPUSQLStatement['join'];
  if (join) {
    if (join.unnest) throw new Error('GPUSQL does not support JOIN UNNEST');
    if (join.type === 'cross') throw new Error('GPUSQL does not support CROSS JOIN');
    if (join.on.type !== 'BinaryExpression' || join.on.operator !== '==') {
      throw new Error('GPUSQL JOIN requires equality between two columns');
    }
    loweredJoin = {
      type: join.type,
      table: join.table.name,
      alias: join.table.alias,
      left: readGPUSQLColumn(join.on.left),
      right: readGPUSQLColumn(join.on.right)
    };
  }
  return {
    items,
    table: statement.from.name,
    alias: statement.from.alias,
    join: loweredJoin,
    predicate: statement.where as Expression | undefined,
    having: statement.having,
    groupBy: statement.groupBy?.length
      ? statement.groupBy.map(expression => expression as Expression)
      : undefined,
    orderBy: statement.orderBy?.length
      ? statement.orderBy.map(sort => ({
          expression: sort.expression as Expression,
          direction: sort.direction === 'desc' ? 'descending' : 'ascending',
          nulls: sort.nulls
        }))
      : undefined,
    offset: statement.offset,
    limit: statement.limit
  };
}

/** Resolves a one-based projection position with a clause-specific diagnostic. */
function getGPUSQLProjectionItem<Item>(
  projection: readonly Item[],
  position: number,
  clause: 'ORDER BY' | 'GROUP BY'
): Item {
  if (!Number.isSafeInteger(position) || position < 1 || position > projection.length) {
    throw new Error('GPUSQL ' + clause + ' position must be a one-based SELECT column number');
  }
  return projection[position - 1];
}

/** Reads a source column name or a two-part qualified column reference. */
export function readGPUSQLColumn(
  node: Extract<Expression, {type: 'BinaryExpression'}>['left']
): GPUSQLColumnReference {
  const expression = node as Expression;
  if (expression.type === 'Identifier' && !('gpuSQLParameter' in expression)) {
    return {name: expression.name};
  }
  if (expression.type === 'MemberExpression' && !expression.computed) {
    const object = expression.object as Expression;
    const property = expression.property as Expression;
    if (
      object.type === 'Identifier' &&
      property.type === 'Identifier' &&
      !('gpuSQLParameter' in object) &&
      !('gpuSQLParameter' in property)
    ) {
      return {qualifier: object.name, name: property.name};
    }
  }
  throw new Error('GPUSQL expected a table or column identifier');
}

/** Reads only references that can name an encoded text key. */
function readGPUSQLTextReference(expression: Expression): GPUSQLColumnReference | undefined {
  if (
    (expression.type === 'Identifier' || expression.type === 'MemberExpression') &&
    !('gpuSQLParameter' in expression)
  )
    return readGPUSQLColumn(expression);
  return undefined;
}

function lowerSQLExpression(
  node: Extract<Expression, {type: 'BinaryExpression'}>['left'],
  parameters: GPUDataFrameQueryParameters,
  resolve: (reference: GPUSQLColumnReference) => string,
  resolveCall?: (
    call: Extract<Expression, {type: 'CallExpression'}>
  ) => GPUExpressionNode | undefined,
  resolveExpression?: (expression: Expression) => GPUExpressionNode | undefined
): GPUExpressionNode {
  const expression = node as Expression;
  try {
    return lowerPortableExpression(
      expression,
      leaf => {
        const replacement = resolveExpression?.(leaf);
        if (replacement) return replacement;
        if (leaf.type === 'Identifier' && 'gpuSQLParameter' in leaf) {
          const name = leaf.name;
          if (!Object.hasOwn(parameters, name)) {
            throw new Error(`GPUSQL parameter ":${name}" requires an explicit default`);
          }
          return parameter(name, parameters[name]).node;
        }
        if (leaf.type === 'Identifier' || leaf.type === 'MemberExpression') {
          return column(resolve(readGPUSQLColumn(leaf))).node;
        }
        if (leaf.type === 'CallExpression' && leaf.callee.type === 'Identifier') {
          const replacement = resolveCall?.(leaf);
          if (replacement) return replacement;
          const name = leaf.callee['name'];
          const functionName =
            typeof name === 'string' && leaf['sqlFunction'] === true ? name.toLowerCase() : name;
          if (
            name !== 'isNull' &&
            name !== 'isNotNull' &&
            name !== 'in' &&
            name !== 'cast' &&
            functionName !== 'coalesce' &&
            functionName !== 'nullif' &&
            functionName !== 'try' &&
            !isGPUBinaryScalarFunction(functionName) &&
            !isGPUScalarFunction(functionName)
          ) {
            throw new Error(`GPUSQL does not support SQL expression "${name}"`);
          }
        }
        return undefined;
      },
      true
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'Unsupported portable GPU dataframe expression'
    ) {
      throw new Error(`GPUSQL does not support SQL expression "${expression.type}"`, {
        cause: error
      });
    }
    throw error;
  }
}
