// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import type {GPUTypeMap} from '@luma.gl/graph/gpu-tables';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution
} from '../gpu-core/gpu-command-node';
import {type GPUCommandGraph} from '../gpu-core/gpu-command-graph';
import type {GPUDataFrame, GPUDataFrameDictionary} from './gpu-data-frame';
import type {GPUDataFrameQuery} from './gpu-data-frame-query';
import {getGPUDataFrameAnalyticColumnFormat} from './gpu-global-aggregation-query';
import type {GPUDataFrameColumnNamesOfFormat} from './gpu-group-by-query';
import {
  planGPUDataFrameJoin,
  type GPUDataFrameJoinContribution,
  compileGPUDataFrameLookup,
  type CompiledGPUDataFrameJoin,
  type CompiledGPUDataFrameLookup
} from './gpu-join-compiler';
import type {GPUDataFrameQueryParameters} from './gpu-query-compiler';
import type {GPUJoinRightColumn} from './gpu-join-projection';

const MAXIMUM_UINT32 = 0xffffffff;
const MAXIMUM_HASH_CAPACITY = 0x80000000;

/** Stable, unique-right join semantics applied independently to every preserved left batch. */
export type GPUDataFrameJoinType = 'inner' | 'left' | 'semi' | 'anti';

/** Selected columns eligible for numeric hash joins and lookups. */
export type GPUDataFrameJoinKey<
  Table extends GPUTypeMap,
  Selection extends keyof Table & string
> = GPUDataFrameColumnNamesOfFormat<Table, Selection, 'uint32' | 'sint32' | 'float32'>;

/** Unique-right join columns, per-batch output capacity, and bounded hash-index controls. */
export type GPUDataFrameJoinOptions<
  LeftKey extends string = string,
  RightKey extends string = string
> = Readonly<{
  /** Selected packed numeric key column on the left dataframe. */
  leftOn: LeftKey;
  /** Unique packed numeric key column on the right dataframe. */
  rightOn: RightKey;
  /** Optional maximum number of published pairs in each original left source batch. */
  capacity?: number;
  /** Optional power-of-two slot count for the reusable GPU hash index. */
  indexCapacity?: number;
  /** Optional bounded linear-probe count for index construction and left lookups. */
  maxProbeCount?: number;
}>;

/** Maps output aliases to right source columns and bounds optional staging during compilation. */
export type GPUDataFrameJoinProjectionOptions<Columns extends Readonly<Record<string, string>>> =
  Readonly<{
    /** Output names and their corresponding right dataframe columns, in result order. */
    rightColumns: Columns;
    /** Maximum combined bytes for staged right values and validity. Zero disables staging. */
    maxJoinProjectionScratchBytes?: number;
  }>;

/** Source-aligned unique-right lookup columns and bounded GPU hash-index controls. */
export type GPUDataFrameLookupOptions<
  LeftKey extends string = string,
  RightKey extends string = string
> = Readonly<{
  /** Selected packed numeric key column on the left dataframe. */
  leftOn: LeftKey;
  /** Unique packed numeric key column on the right dataframe. */
  rightOn: RightKey;
  /** Optional power-of-two slot count for the reusable GPU hash index. */
  indexCapacity?: number;
  /** Optional bounded linear-probe count for index construction and left lookups. */
  maxProbeCount?: number;
}>;

/** Validated, immutable unique-right index and per-batch join controls. @internal */
export type GPUDataFrameNormalizedJoinOptions<
  LeftKey extends string = string,
  RightKey extends string = string
> = Readonly<{
  leftOn: LeftKey;
  rightOn: RightKey;
  indexCapacity: number;
  maxProbeCount: number;
  capacity?: number;
}>;

/** Immutable bounded, stable, unique-right unsigned join without source materialization. */
export class GPUDataFrameJoinQuery<
  Logical extends GPUTypeMap,
  SelectedColumns extends keyof Logical & string,
  Right extends GPUTypeMap,
  LeftKey extends GPUDataFrameJoinKey<Logical, SelectedColumns>,
  RightKey extends GPUDataFrameJoinKey<Right, keyof Right & string>,
  Source extends GPUTypeMap = Logical
> {
  /** Filtered, projected, or derived left dataframe plan. */
  readonly query: GPUDataFrameQuery<Logical, SelectedColumns, Source>;
  /** Borrowed right dataframe, retained only during explicit graph compilation. */
  readonly right: GPUDataFrame<Right>;
  /** Immutable, fully validated key names and fixed GPU index/publication bounds. */
  readonly options: GPUDataFrameNormalizedJoinOptions<LeftKey, RightKey>;
  /** Explicit matching semantics; outer and anti joins preserve unmatched selected rows. */
  readonly joinType: GPUDataFrameJoinType;

  /** Validates both key schemas and bounded capacities without touching GPU resources. @internal */
  constructor(
    query: GPUDataFrameQuery<Logical, SelectedColumns, Source>,
    right: GPUDataFrame<Right>,
    options: GPUDataFrameJoinOptions<LeftKey, RightKey>,
    joinType: GPUDataFrameJoinType = 'inner'
  ) {
    this.query = query;
    this.right = right;
    this.options = normalizeGPUDataFrameJoinOptions(query, right, options, true);
    this.joinType = joinType;
    Object.freeze(this);
  }

  /** Adds one chunk-preserving unique-right index and bounded joins to the caller-owned graph. */
  compile(
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>
  ): CompiledGPUDataFrameJoin<Pick<Logical, SelectedColumns>, Right> {
    return this.createPlan().compile(graph);
  }

  /** Contributes the join and optional right projections to an enclosing graph. */
  [gpuCommandGraphContribution]<
    const Columns extends Readonly<Record<string, keyof Right & string>> = Record<never, never>
  >(
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
    options: {id: string} & (
      | GPUDataFrameJoinProjectionOptions<Columns>
      | {rightColumns?: undefined; maxJoinProjectionScratchBytes?: undefined}
    )
  ) {
    type Result = Pick<Logical, SelectedColumns> & {
      [Name in keyof Columns & string]: Right[Columns[Name]];
    };
    const plan = options.rightColumns
      ? this.createPlanWithRightColumns({
          rightColumns: options.rightColumns,
          maxJoinProjectionScratchBytes: options.maxJoinProjectionScratchBytes
        })
      : this.createPlan();
    const contribution = plan[gpuCommandGraphContribution](graph, options);
    // Optional right aliases were validated against the right schema when forming the plan.
    return contribution as unknown as GPUCommandGraphContribution<
      GPUDataFrameJoinContribution<Result>
    >;
  }

  private createPlan() {
    return planGPUDataFrameJoin<Source, Pick<Logical, SelectedColumns>, Right>(
      this.query.source,
      this.query.predicates,
      this.query.selectedColumns,
      this.query.derivedColumns,
      this.right,
      this.options,
      this.joinType
    );
  }

  /**
   * Compiles an inner or left join with aliased right values appended after the left selection.
   * Each right output has an explicit validity mask, including for unmatched left rows.
   *
   * @example
   * ```ts
   * const result = trips.leftJoin(accounts, {leftOn: 'accountId', rightOn: 'id'})
   *   .compileWithRightColumns(graph, {
   *     rightColumns: {accountPosition: 'position'},
   *     maxJoinProjectionScratchBytes: 1_048_576
   *   });
   * ```
   */
  compileWithRightColumns<const Columns extends Readonly<Record<string, keyof Right & string>>>(
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
    options: GPUDataFrameJoinProjectionOptions<Columns>
  ): CompiledGPUDataFrameJoin<
    Pick<Logical, SelectedColumns> & {[Name in keyof Columns & string]: Right[Columns[Name]]},
    Right
  > {
    return this.createPlanWithRightColumns(options).compile(
      graph
    ) as unknown as CompiledGPUDataFrameJoin<
      Pick<Logical, SelectedColumns> & {[Name in keyof Columns & string]: Right[Columns[Name]]},
      Right
    >;
  }

  private createPlanWithRightColumns<
    Columns extends Readonly<Record<string, keyof Right & string>>
  >(options: GPUDataFrameJoinProjectionOptions<Columns>) {
    type Selection = Pick<Logical, SelectedColumns>;
    if (this.joinType !== 'inner' && this.joinType !== 'left') {
      throw new Error('GPUDataFrame right projections require an inner or left join');
    }
    const {maxJoinProjectionScratchBytes} = options;
    if (
      maxJoinProjectionScratchBytes !== undefined &&
      (!Number.isSafeInteger(maxJoinProjectionScratchBytes) || maxJoinProjectionScratchBytes < 0)
    ) {
      throw new Error(
        'GPUDataFrame join projection scratch budget must be a nonnegative safe integer'
      );
    }
    const rightColumns: GPUJoinRightColumn[] = [];
    const columns: string[] = [...this.query.selectedColumns];
    for (const [name, source] of Object.entries(options.rightColumns)) {
      if (name.length === 0 || Object.hasOwn(Object.prototype, name) || columns.includes(name)) {
        throw new Error(
          `GPUDataFrame right projection output "${name}" is invalid or already selected`
        );
      }
      if (!this.right.columnNames.includes(source)) {
        throw new Error(`GPUDataFrame right projection column "${source}" does not exist`);
      }
      columns.push(name);
      rightColumns.push({name, source});
    }
    // The graph compiler installs the validated right aliases alongside the original left fields.
    return planGPUDataFrameJoin<Source, Selection, Right>(
      this.query.source,
      this.query.predicates,
      this.query.selectedColumns,
      this.query.derivedColumns,
      this.right,
      this.options,
      this.joinType,
      columns as (keyof Selection & string)[],
      rightColumns,
      maxJoinProjectionScratchBytes
    );
  }
}

/** Immutable bounded, source-aligned unique-right unsigned lookup without row compaction. */
export class GPUDataFrameLookupQuery<
  Logical extends GPUTypeMap,
  SelectedColumns extends keyof Logical & string,
  Right extends GPUTypeMap,
  LeftKey extends GPUDataFrameJoinKey<Logical, SelectedColumns>,
  RightKey extends GPUDataFrameJoinKey<Right, keyof Right & string>,
  Source extends GPUTypeMap = Logical
> {
  /** Filtered, projected, or derived left dataframe plan. */
  readonly query: GPUDataFrameQuery<Logical, SelectedColumns, Source>;
  /** Borrowed right dataframe, retained only during explicit graph compilation. */
  readonly right: GPUDataFrame<Right>;
  /** Immutable, fully validated key names and fixed GPU hash-index bounds. */
  readonly options: GPUDataFrameNormalizedJoinOptions<LeftKey, RightKey>;

  /** Validates both unsigned key schemas without retaining either dataframe. @internal */
  constructor(
    query: GPUDataFrameQuery<Logical, SelectedColumns, Source>,
    right: GPUDataFrame<Right>,
    options: GPUDataFrameLookupOptions<LeftKey, RightKey>
  ) {
    this.query = query;
    this.right = right;
    this.options = normalizeGPUDataFrameJoinOptions(query, right, options, false);
    Object.freeze(this);
  }

  /** Adds one chunk-preserving right index and bounded source-aligned left lookup graph passes. */
  compile(
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>
  ): CompiledGPUDataFrameLookup<Pick<Logical, SelectedColumns>, Right> {
    return compileGPUDataFrameLookup<Source, Pick<Logical, SelectedColumns>, Right>(
      this.query.source,
      this.query.predicates,
      this.query.selectedColumns,
      this.query.derivedColumns,
      this.right,
      this.options,
      graph
    );
  }
}

/** Validates two existing unsigned keys and normalizes safely bounded right-index controls. */
function normalizeGPUDataFrameJoinOptions<
  Logical extends GPUTypeMap,
  SelectedColumns extends keyof Logical & string,
  Right extends GPUTypeMap,
  LeftKey extends GPUDataFrameJoinKey<Logical, SelectedColumns>,
  RightKey extends GPUDataFrameJoinKey<Right, keyof Right & string>,
  Source extends GPUTypeMap
>(
  query: GPUDataFrameQuery<Logical, SelectedColumns, Source>,
  right: GPUDataFrame<Right>,
  options:
    | GPUDataFrameJoinOptions<LeftKey, RightKey>
    | GPUDataFrameLookupOptions<LeftKey, RightKey>,
  allowCapacity: boolean
): GPUDataFrameNormalizedJoinOptions<LeftKey, RightKey> {
  if (!options || typeof options !== 'object') {
    throw new Error('GPUDataFrame joins require explicit leftOn and rightOn key columns');
  }
  if (!right || typeof right !== 'object') {
    throw new Error('GPUDataFrame joins require an existing right dataframe');
  }
  if (!query.selectedColumns.includes(options.leftOn)) {
    throw new Error(`GPUDataFrame left join key "${options.leftOn}" is not selected`);
  }
  /** Equality joins use the intersection of the supported packed numeric key domains. */
  const leftFormat = getGPUDataFrameAnalyticColumnFormat(query, options.leftOn);
  if (leftFormat !== 'uint32' && leftFormat !== 'float32' && leftFormat !== 'sint32') {
    throw new Error(
      `GPUDataFrame left join key "${options.leftOn}" must be uint32, sint32, or float32`
    );
  }
  if (query.source.table.gpuConstants[options.leftOn]) {
    throw new Error(`GPUDataFrame left join key "${options.leftOn}" cannot be constant`);
  }
  if (!right.columnNames.includes(options.rightOn)) {
    throw new Error(`GPUDataFrame right join key "${options.rightOn}" does not exist`);
  }
  const rightField = right.schema.fields.find(field => field.name === options.rightOn);
  const rightFormat = right.table.gpuColumns[options.rightOn]?.format ?? rightField?.format;
  if (rightFormat !== 'uint32' && rightFormat !== 'sint32' && rightFormat !== 'float32') {
    throw new Error(
      `GPUDataFrame right join key "${options.rightOn}" is incompatible with left key format ${leftFormat}`
    );
  }
  if (right.table.gpuConstants[options.rightOn]) {
    throw new Error(`GPUDataFrame right join key "${options.rightOn}" cannot be constant`);
  }
  assertCompatibleGPUDataFrameJoinDictionaries(
    (query.source.dictionaries as Readonly<Record<string, GPUDataFrameDictionary | undefined>>)[
      options.leftOn
    ],
    right.dictionaries[options.rightOn]
  );
  if (!Number.isSafeInteger(right.numRows) || right.numRows < 0 || right.numRows > MAXIMUM_UINT32) {
    throw new Error('GPUDataFrame right join row counts must fit uint32');
  }

  const indexCapacity = options.indexCapacity ?? getDefaultGPUDataFrameJoinCapacity(right.numRows);
  if (
    !Number.isSafeInteger(indexCapacity) ||
    indexCapacity < 1 ||
    indexCapacity > MAXIMUM_HASH_CAPACITY ||
    !Number.isInteger(Math.log2(indexCapacity))
  ) {
    throw new Error('GPUDataFrame joins require a positive power-of-two uint32 index capacity');
  }
  const maximumSafeProbeCount = Math.max(
    1,
    Math.floor(MAXIMUM_UINT32 / Math.max(right.numRows, 1))
  );
  const maxProbeCount = options.maxProbeCount ?? Math.min(indexCapacity, maximumSafeProbeCount);
  if (
    !Number.isSafeInteger(maxProbeCount) ||
    maxProbeCount < 1 ||
    maxProbeCount > indexCapacity ||
    right.numRows * maxProbeCount > MAXIMUM_UINT32
  ) {
    throw new Error('GPUDataFrame joins require a safely bounded uint32 probe count');
  }

  if ('capacity' in options) {
    const capacity = options.capacity;
    if (!allowCapacity) {
      throw new Error('GPUDataFrame lookups do not accept a compacted output capacity');
    }
    if (
      capacity !== undefined &&
      (!Number.isSafeInteger(capacity) || capacity < 0 || capacity > MAXIMUM_UINT32)
    ) {
      throw new Error('GPUDataFrame joins require a nonnegative uint32 output capacity');
    }
  }

  return Object.freeze({
    leftOn: options.leftOn,
    rightOn: options.rightOn,
    indexCapacity,
    maxProbeCount,
    ...(allowCapacity && 'capacity' in options && options.capacity !== undefined
      ? {capacity: options.capacity}
      : {})
  });
}

/** Prevents incompatible dictionary codebooks from silently joining different logical labels. */
export function assertCompatibleGPUDataFrameJoinDictionaries(
  leftDictionary: GPUDataFrameDictionary | undefined,
  rightDictionary: GPUDataFrameDictionary | undefined
): void {
  if (!leftDictionary && !rightDictionary) {
    return;
  }
  if (!leftDictionary || !rightDictionary) {
    throw new Error('GPUDataFrame join dictionaries must exist on both key columns');
  }

  const leftMetadata = leftDictionary as Readonly<{
    values: readonly unknown[];
    ordered?: boolean;
  }>;
  const rightMetadata = rightDictionary as Readonly<{
    values: readonly unknown[];
    ordered?: boolean;
  }>;
  const leftValues = Array.isArray(leftDictionary) ? leftDictionary : leftMetadata.values;
  const rightValues = Array.isArray(rightDictionary) ? rightDictionary : rightMetadata.values;
  const leftOrdered = Array.isArray(leftDictionary) ? false : Boolean(leftMetadata.ordered);
  const rightOrdered = Array.isArray(rightDictionary) ? false : Boolean(rightMetadata.ordered);
  if (
    leftOrdered !== rightOrdered ||
    leftValues.length !== rightValues.length ||
    leftValues.some((value, index) => !Object.is(value, rightValues[index]))
  ) {
    throw new Error('GPUDataFrame join dictionaries must use identical labels and ordering');
  }
}

/** Chooses a bounded power-of-two index with a maximum default half-full load factor. */
function getDefaultGPUDataFrameJoinCapacity(rightRowCount: number): number {
  const requiredCapacity = Math.max(1, rightRowCount * 2);
  let capacity = 1;
  while (capacity < requiredCapacity) {
    capacity *= 2;
    if (capacity > MAXIMUM_HASH_CAPACITY) {
      throw new Error('GPUDataFrame default join index exceeds uint32 hash capacity');
    }
  }
  return capacity;
}
