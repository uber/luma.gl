// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import {assert, Buffer, type Device} from '@luma.gl/core/api';
import {GPUData, GPUVector, type GPUTable, type GPUTypeMap} from '@luma.gl/graph/gpu-data';
import {GPUBatchHashIndex} from '../gpu-core/gpu-batch-hash-index';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution
} from '../gpu-core/gpu-command-node';
import {
  type GPUCommandGraph,
  type GPUGraphBufferUse,
  type GPUGraphDataView,
  GPUGraphVectorView
} from '../gpu-core/gpu-command-graph';
import {
  GPUHashIndexQuery,
  GPU_HASH_INDEX_EMPTY_KEY,
  GPU_HASH_INDEX_STATISTICS_LENGTH,
  GPU_HASH_QUERY_STATISTICS_LENGTH
} from '../gpu-core/gpu-hash-index';
import {GPUMask} from '../gpu-core/gpu-mask';
import {GPUScan} from '../gpu-core/gpu-scan';
import {
  createTransientVectorView,
  createTransientView,
  getViewElementOffset
} from '../gpu-core/graph-data-view-utils';
import {
  LU_ANALYTICS_WORKGROUP_SIZE,
  addGPUAnalyticsComputePass,
  getGPUAnalyticsInvocationIndexSource,
  getGPUAnalyticsVector,
  validateGPUAnalyticsSource
} from './gpu-analytics-compiler-utils';
import {GPUDataFrame} from './gpu-data-frame';
import {
  addGPUDataFrameSourcePage,
  addGPUGlobalOrdering,
  validateGPUGlobalSortCapacity,
  type GPUGlobalSortKey
} from './gpu-global-sort-compiler';
import {makeGPUFloatJoinKeySource} from './gpu-join-numeric-key';
import {projectGPUJoinColumns, type GPUJoinRightColumn} from './gpu-join-projection';
import type {GPUDataFrameDerivedColumn} from './gpu-data-frame-query';
import type {GPUExpression} from './gpu-expression';
import type {GPUDataFrameJoinType, GPUDataFrameNormalizedJoinOptions} from './gpu-join-query';
import {
  addGPUDataFrameResultPredicate,
  addGPUDataFrameResultProjection,
  CompiledGPUDataFrameQuery,
  compileGPUDataFrameQuery,
  addGPUDataFrameExtendedQueryToGraph,
  type GPUDataFrameQueryCompilationExtension,
  type GPUDataFrameQueryContribution,
  type GPUDataFrameContributionOrdering,
  projectGPUDataFrameQueryResult,
  type CompiledGPUDataFrameQueryProps,
  type GPUDataFrameQueryExtensionContext,
  type GPUDataFrameQueryExtensionResult,
  type GPUDataFrameQueryParameters
} from './gpu-query-compiler';

const UINT32_BYTE_LENGTH = Uint32Array.BYTES_PER_ELEMENT;
const MAXIMUM_UINT32 = 0xffffffff;

type GPUJoinIndexState = {
  index: GPUBatchHashIndex;
  indexStatistics: GPUVector<'uint32'>;
  contractViolation: GPUVector<'uint32'>;
  maskedLeftKeys: GPUGraphVectorView<'uint32'>;
  /** Int32 -1 is represented outside the hash table's reserved uint32 key. */
  reserved?: {right: GPUGraphDataView<'uint32'>; left: GPUGraphVectorView<'uint32'>};
};

/** Final fields and derived outputs evaluated after the right payload gather. */
type GPUJoinResultExpressions = {
  /** Output fields in the requested projection order. */
  columns: readonly string[];
  /** Expressions that consume joined rows. */
  derivedColumns: readonly GPUDataFrameDerivedColumn[];
};

/** Terminal result operations supported by unique-right SQL joins. */
type GPUJoinResultWindow = {
  /** SQL WHERE evaluated against null-extended join values. */
  predicate?: GPUExpression<boolean, string>;
  /** User-visible columns after hidden sort keys are removed. */
  columns: readonly string[];
  /** Stable key order with optional bounds on the first key. */
  ordering?: readonly GPUGlobalSortKey[];
  /** For an unordered query, select a page in left source order. */
  page?: {offset: number; limit: number};
};

type GPUJoinCommonResources<Right extends GPUTypeMap> = {
  right: GPUDataFrame<Right>;
  rightRowIndices: GPUVector<'uint32'>;
  indexStatistics: GPUVector<'uint32'>;
  lookupStatistics: GPUVector<'uint32'>;
  contractViolation: GPUVector<'uint32'>;
};

type GPUJoinResources<Right extends GPUTypeMap> = GPUJoinCommonResources<Right> & {
  joinType: GPUDataFrameJoinType;
  rightValidity: GPUVector<'uint32'>;
  requiredCounts: GPUVector<'uint32'>;
  overflows: GPUVector<'uint32'>;
  /** Present when the query requests global ordering. */
  ordering?: ReturnType<typeof addGPUGlobalOrdering>;
};

type GPULookupResources<Right extends GPUTypeMap> = GPUJoinCommonResources<Right> & {
  matchMask: GPUVector<'uint32'>;
  probeCounts: GPUVector<'uint32'>;
};

/** Shared right-source lease and explicit GPU diagnostics retained by bounded hash consumers. */
abstract class CompiledGPUDataFrameHashQuery<
  Left extends GPUTypeMap,
  Right extends GPUTypeMap
> extends CompiledGPUDataFrameQuery<Left> {
  /** Independently batched, retained right source table; source rows are never repacked. */
  readonly rightTable: GPUTable<Right>;
  /** Stable right source-row IDs aligned with compacted pairs or original lookup rows. */
  readonly rightRowIndices: GPUVector<'uint32'>;
  /** Six GPU words: unique, duplicate, overflow, invalid, total probes, and maximum probes. */
  readonly indexStatistics: GPUVector<'uint32'>;
  /** Four GPU-resident lookup statistics for each original left source batch. */
  readonly lookupStatistics: GPUVector<'uint32'>;
  /** One nonzero GPU word when right uniqueness, reserved-key, or index completeness fails. */
  readonly contractViolation: GPUVector<'uint32'>;

  private readonly retainedRight: GPUDataFrame<Right>;

  /** @internal */
  constructor(
    props: CompiledGPUDataFrameQueryProps<Left>,
    resources: GPUJoinCommonResources<Right>
  ) {
    super(props);
    this.retainedRight = resources.right;
    this.rightTable = resources.right.table;
    this.rightRowIndices = resources.rightRowIndices;
    this.indexStatistics = resources.indexStatistics;
    this.lookupStatistics = resources.lookupStatistics;
    this.contractViolation = resources.contractViolation;
  }

  /** Releases graph-owned work, both sets of owned outputs, and both retained source leases. */
  override destroy(): void {
    super.destroy();
    this.retainedRight.destroy();
  }
}

/** Stable, source-batch-preserving unique-right join with explicit bounded diagnostics. */
export class CompiledGPUDataFrameJoin<
  Left extends GPUTypeMap = GPUTypeMap,
  Right extends GPUTypeMap = GPUTypeMap
> extends CompiledGPUDataFrameHashQuery<Left, Right> {
  /** Matching semantics used to select the compacted left-row prefix. */
  readonly joinType: GPUDataFrameJoinType;
  /** Compacted right-side validity; unmatched outer/anti rows contain zero. */
  readonly rightValidity: GPUVector<'uint32'>;
  /** Exact required pair count for each source batch, independent of publication capacity. */
  readonly requiredCounts: GPUVector<'uint32'>;
  /** One source-index or per-batch publication overflow flag for each original left batch. */
  readonly overflows: GPUVector<'uint32'>;
  /** Dense globally ordered left source IDs for an ordered SQL join. */
  readonly globalRowIndices?: GPUVector<'uint32'>;
  /** Number of usable entries in the global ordering vector. */
  readonly globalSelectedCount?: GPUVector<'uint32'>;

  /** @internal */
  constructor(props: CompiledGPUDataFrameQueryProps<Left>, resources: GPUJoinResources<Right>) {
    super(props, resources);
    this.joinType = resources.joinType;
    this.rightValidity = resources.rightValidity;
    this.requiredCounts = resources.requiredCounts;
    this.overflows = resources.overflows;
    this.globalRowIndices = resources.ordering?.globalRowIndices;
    this.globalSelectedCount = resources.ordering?.globalSelectedCount;
  }
}

/** Source-aligned bounded unique-right lookup preserving every original left GPU row. */
export class CompiledGPUDataFrameLookup<
  Left extends GPUTypeMap = GPUTypeMap,
  Right extends GPUTypeMap = GPUTypeMap
> extends CompiledGPUDataFrameHashQuery<Left, Right> {
  /** Nonzero for source rows with one valid, selected, unique-right match. */
  readonly matchMask: GPUVector<'uint32'>;
  /** Number of bounded hash probes performed independently for each source row. */
  readonly probeCounts: GPUVector<'uint32'>;

  /** @internal */
  constructor(props: CompiledGPUDataFrameQueryProps<Left>, resources: GPULookupResources<Right>) {
    super(props, resources);
    this.matchMask = resources.matchMask;
    this.probeCounts = resources.probeCounts;
  }
}

/** Borrowed bounded join results and the GPU diagnostics needed to consume them. */
export type GPUDataFrameJoinContribution<T extends GPUTypeMap = GPUTypeMap> =
  GPUDataFrameQueryContribution<T> & {
    /** Compacted right row IDs aligned to the selected left row IDs. */
    readonly rightRowIndices: GPUGraphVectorView<'uint32'>;
    /** One validity flag per published right row ID. */
    readonly rightValidity: GPUGraphVectorView<'uint32'>;
    /** Required pair count per left batch before publication capacity. */
    readonly requiredCounts: GPUGraphVectorView<'uint32'>;
    /** Nonzero per-batch publication or index overflow. */
    readonly overflows: GPUGraphVectorView<'uint32'>;
    /** One nonzero word when the unique-right hash index cannot publish valid matches. */
    readonly contractViolation: GPUGraphDataView<'uint32'>;
    /** Ordered source-row indices and active count when the plan sorts the join. */
    readonly ordering?: GPUDataFrameContributionOrdering;
  };

/** Plans a nullable bounded join against independently batched right data. */
export function planGPUDataFrameJoin<
  Source extends GPUTypeMap,
  Selection extends GPUTypeMap,
  Right extends GPUTypeMap
>(
  source: GPUDataFrame<Source>,
  predicates: readonly GPUExpression<boolean, string>[],
  selectedColumns: readonly (keyof Selection & string)[],
  derivedColumns: readonly GPUDataFrameDerivedColumn[],
  right: GPUDataFrame<Right>,
  options: GPUDataFrameNormalizedJoinOptions,
  joinType: GPUDataFrameJoinType,
  resultColumns?: readonly (keyof Selection & string)[],
  rightColumns: readonly GPUJoinRightColumn[] = [],
  maxProjectionScratchBytes = Infinity,
  resultExpressions?: GPUJoinResultExpressions,
  window?: GPUJoinResultWindow
) {
  function retainRight(graph: GPUCommandGraph<GPUDataFrameQueryParameters>) {
    validateGPUJoinSources(source, right, options, graph);
    if (window?.ordering) validateGPUGlobalSortCapacity(source, graph);
    return right.select(right.columnNames);
  }

  function createExtension(
    retainedRight: GPUDataFrame<Right>,
    publish?: (fields: GPUJoinContributionFields) => void
  ): GPUDataFrameQueryCompilationExtension<
    Selection,
    Selection,
    CompiledGPUDataFrameJoin<Selection, Right>
  > {
    return {
      prepare: context =>
        addGPUJoinToGraph(
          context,
          retainedRight,
          options,
          joinType,
          resultColumns,
          rightColumns,
          maxProjectionScratchBytes,
          resultExpressions,
          window,
          publish
        )
    };
  }

  return {
    compile(graph: GPUCommandGraph<GPUDataFrameQueryParameters>) {
      const retainedRight = retainRight(graph);
      try {
        return compileGPUDataFrameQuery(
          source,
          predicates,
          selectedColumns,
          graph,
          derivedColumns,
          createExtension(retainedRight)
        );
      } catch (error) {
        retainedRight.destroy();
        throw error;
      }
    },
    [gpuCommandGraphContribution](
      graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
      {id}: {id: string}
    ): GPUCommandGraphContribution<GPUDataFrameJoinContribution<Selection>> {
      const retainedRight = retainRight(graph);
      let fields: GPUJoinContributionFields | undefined;
      try {
        const contribution = addGPUDataFrameExtendedQueryToGraph(
          source,
          predicates,
          selectedColumns,
          graph,
          derivedColumns,
          id,
          createExtension(retainedRight, value => {
            fields = value;
          }),
          (views, _selection, ordering) => {
            assert(fields);
            return {...views, ...fields, ordering};
          }
        );
        return {
          result: contribution.result,
          destroy() {
            try {
              contribution.destroy?.();
            } finally {
              retainedRight.destroy();
            }
          }
        };
      } catch (error) {
        retainedRight.destroy();
        throw error;
      }
    }
  };
}

type GPUJoinContributionFields = Pick<
  GPUDataFrameJoinContribution,
  'rightRowIndices' | 'rightValidity' | 'requiredCounts' | 'overflows' | 'contractViolation'
>;

/** Compiles a nullable, filtered, source-aligned lookup without changing source batch boundaries. */
export function compileGPUDataFrameLookup<
  Source extends GPUTypeMap,
  Selection extends GPUTypeMap,
  Right extends GPUTypeMap
>(
  source: GPUDataFrame<Source>,
  predicates: readonly GPUExpression<boolean, string>[],
  selectedColumns: readonly (keyof Selection & string)[],
  derivedColumns: readonly GPUDataFrameDerivedColumn[],
  right: GPUDataFrame<Right>,
  options: GPUDataFrameNormalizedJoinOptions,
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>
): CompiledGPUDataFrameLookup<Selection, Right> {
  validateGPUJoinSources(source, right, options, graph);
  const retainedRight = right.select(right.columnNames);
  try {
    return compileGPUDataFrameQuery<
      Source,
      Selection,
      Selection,
      CompiledGPUDataFrameLookup<Selection, Right>
    >(source, predicates, selectedColumns, graph, derivedColumns, {
      prepare: context => addGPULookupToGraph(context, retainedRight, options)
    });
  } catch (error) {
    retainedRight.destroy();
    throw error;
  }
}

/** Rejects missing validity, unsupported packed layouts, and unrepresentable IDs before GPU work. */
function validateGPUJoinSources<Source extends GPUTypeMap, Right extends GPUTypeMap>(
  source: GPUDataFrame<Source>,
  right: GPUDataFrame<Right>,
  options: GPUDataFrameNormalizedJoinOptions,
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>
): void {
  validateGPUAnalyticsSource(source, [options.leftOn]);
  validateGPUAnalyticsSource(right, [options.rightOn]);
  const indexByteLength = options.indexCapacity * UINT32_BYTE_LENGTH;
  if (
    indexByteLength > graph.device.limits.maxBufferSize ||
    indexByteLength > graph.device.limits.maxStorageBufferBindingSize
  ) {
    throw new Error('GPUDataFrame join index exceeds available GPU buffer capacity');
  }
  for (const table of [source, right]) {
    let sourceOffset = 0;
    for (const batch of table.batches) {
      const offset = batch.sourceInfo?.sourceRowIndexOffset ?? sourceOffset;
      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset > MAXIMUM_UINT32 ||
        offset + Math.max(batch.numRows - 1, 0) > MAXIMUM_UINT32
      ) {
        throw new Error('GPUDataFrame join source-row identifiers must fit uint32');
      }
      if (table === source && batch.numRows * options.maxProbeCount > MAXIMUM_UINT32) {
        throw new Error('GPUDataFrame left join probe counts must fit uint32');
      }
      sourceOffset += batch.numRows;
    }
  }
}

/** Materializes owned pair diagnostics while sharing one chunk-preserving right index. */
function addGPUJoinToGraph<Left extends GPUTypeMap, Right extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Left>,
  right: GPUDataFrame<Right>,
  options: GPUDataFrameNormalizedJoinOptions,
  joinType: GPUDataFrameJoinType,
  resultColumns: readonly (keyof Left & string)[] | undefined,
  rightColumns: readonly GPUJoinRightColumn[],
  maxProjectionScratchBytes: number,
  resultExpressions?: GPUJoinResultExpressions,
  window?: GPUJoinResultWindow,
  publish?: (fields: GPUJoinContributionFields) => void
): GPUDataFrameQueryExtensionResult<Left, CompiledGPUDataFrameJoin<Left, Right>> {
  const ownedVectors: GPUVector[] = [];
  const ownedTables: {destroy(): void}[] = [];
  const id = `${context.queryId}-${joinType}-join`;
  try {
    const indexState = buildGPUJoinIndex(context, right, options, ownedVectors, id);
    const lengths = context.table.batches.map(batch => batch.numRows);
    const rightRowIndices = createGPUJoinOutputVector(context.graph.device, `${id}-right`, lengths);
    ownedVectors.push(rightRowIndices);
    const rightValidity = createGPUJoinOutputVector(
      context.graph.device,
      `${id}-right-validity`,
      lengths
    );
    ownedVectors.push(rightValidity);
    const requiredCounts = createGPUJoinOutputVector(
      context.graph.device,
      `${id}-required`,
      lengths.map(() => 1)
    );
    ownedVectors.push(requiredCounts);
    const overflows = createGPUJoinOutputVector(
      context.graph.device,
      `${id}-overflow`,
      lengths.map(() => 1)
    );
    ownedVectors.push(overflows);
    const lookupStatistics = createGPUJoinOutputVector(
      context.graph.device,
      `${id}-lookup-statistics`,
      lengths.map(() => GPU_HASH_QUERY_STATISTICS_LENGTH)
    );
    ownedVectors.push(lookupStatistics);

    const rightRows = context.graph.importGPUVector(`${id}-right-rows`, rightRowIndices);
    const rightValid = context.graph.importGPUVector(`${id}-right-validity-rows`, rightValidity);
    const required = context.graph.importGPUVector(`${id}-required-counts`, requiredCounts);
    const overflow = context.graph.importGPUVector(`${id}-overflows`, overflows);
    const statistics = context.graph.importGPUVector(`${id}-statistics`, lookupStatistics);
    const matches = createTransientVectorView(
      context.graph,
      `${id}-matches`,
      context.selectionMask
    );
    const included = createTransientVectorView(
      context.graph,
      `${id}-included-rows`,
      context.selectionMask
    );
    const matchedRightRows = createTransientVectorView(
      context.graph,
      `${id}-matched-right-rows`,
      context.selectionMask
    );
    const probeCounts = createTransientVectorView(
      context.graph,
      `${id}-probe-counts`,
      context.selectionMask
    );
    const violation = context.graph.importGPUVector(
      `${id}-contract-flag`,
      indexState.contractViolation
    ).data[0];
    const indexStatistics = context.graph.importGPUVector(
      `${id}-index-statistics-view`,
      indexState.indexStatistics
    ).data[0];

    for (const batchIndex of context.table.batches.keys()) {
      const batchId = `${id}-batch-${batchIndex}`;
      addGPUJoinIndexQuery(context.graph, indexState, batchIndex, {
        id: batchId,
        values: matchedRightRows.data[batchIndex],
        found: matches.data[batchIndex],
        probes: probeCounts.data[batchIndex],
        statistics: statistics.data[batchIndex],
        maxProbeCount: options.maxProbeCount
      });

      addGPUJoinClassifyPass(context.graph, `${batchId}-classify`, {
        matches: matches.data[batchIndex],
        selection: context.selectionMask.data[batchIndex],
        violation,
        included: included.data[batchIndex],
        joinType
      });
    }

    const resources: GPUJoinResources<Right> = {
      right,
      joinType,
      rightRowIndices,
      rightValidity,
      requiredCounts,
      overflows,
      lookupStatistics,
      indexStatistics: indexState.indexStatistics,
      contractViolation: indexState.contractViolation
    };
    let projection =
      resultColumns &&
      (rightColumns.length
        ? projectGPUJoinColumns(
            context,
            right,
            resultColumns,
            rightColumns,
            matchedRightRows,
            matches,
            ownedVectors,
            maxProjectionScratchBytes
          )
        : projectGPUDataFrameQueryResult(context, resultColumns));
    if (projection) ownedTables.push(projection);

    /** Row mask after join classification and any predicate on joined values. */
    const filtered =
      projection && window?.predicate
        ? addGPUJoinedPredicate(context, id, projection, window.predicate, included)
        : included;

    let firstLeftRow = 0;
    for (const [batchIndex, batch] of context.table.batches.entries()) {
      const batchId = `${id}-batch-${batchIndex}`;
      const capacity = Math.min(options.capacity ?? batch.numRows, batch.numRows);
      const offsets = createTransientView(
        context.graph,
        `${batchId}-match-offsets`,
        'uint32',
        batch.numRows
      );
      context.graph.add(
        new GPUScan({
          id: `${batchId}-published-offsets`,
          input: filtered.data[batchIndex],
          output: offsets
        })
      );
      addGPUJoinCountPass(context.graph, `${batchId}-count`, {
        included: filtered.data[batchIndex],
        offsets,
        selection: context.selectionMask.data[batchIndex],
        required: required.data[batchIndex],
        published: context.selectedCounts.data[batchIndex],
        overflow: overflow.data[batchIndex],
        indexStatistics,
        capacity
      });
      addGPUJoinScatterPass(context.graph, `${batchId}-publish`, {
        included: filtered.data[batchIndex],
        matches: matches.data[batchIndex],
        offsets,
        matchedRightRows: matchedRightRows.data[batchIndex],
        leftRows: context.rowIndices.data[batchIndex],
        rightRows: rightRows.data[batchIndex],
        rightValidity: rightValid.data[batchIndex],
        firstLeftRow: batch.sourceInfo?.sourceRowIndexOffset ?? firstLeftRow,
        capacity
      });
      firstLeftRow += batch.numRows;
    }
    if (projection && resultExpressions) {
      const joined = new GPUDataFrame<Left>({
        table: projection.table,
        validity: projection.validity,
        dictionaries: projection.dictionaries,
        ownership: 'borrowed'
      });
      try {
        projection = addGPUDataFrameResultProjection(
          context.graph,
          `${id}-expressions`,
          joined,
          resultExpressions.columns as (keyof Left & string)[],
          resultExpressions.derivedColumns,
          ownedVectors
        );
        ownedTables.push(projection);
      } finally {
        joined.destroy();
      }
    }
    if (window) {
      /** Prepared selection and projected values, including any hidden sort expressions. */
      const result = {
        ...context,
        queryId: id + '-result-window',
        table: projection?.table ?? context.table,
        validity: projection?.validity ?? context.validity,
        dictionaries: projection?.dictionaries ?? context.dictionaries
      };
      if (window.ordering) {
        resources.ordering = addGPUGlobalOrdering(
          result,
          window.ordering,
          ownedVectors,
          result.queryId
        );
      } else if (window.page) {
        addGPUDataFrameSourcePage(result, window.page.offset, window.page.limit);
      }
      if (window.page) {
        // Paging changes the compacted left rows. Rebuild the paired right IDs with the same mask.
        let sourceOffset = 0;
        for (const [batchIndex, batch] of result.table.batches.entries()) {
          if (batch.numRows) {
            const batchId = result.queryId + '-batch-' + batchIndex;
            const mask = context.selectionMask.data[batchIndex];
            const offsets = createTransientView(
              context.graph,
              batchId + '-offsets',
              'uint32',
              batch.numRows
            );
            context.graph.add(new GPUScan({id: batchId + '-scan', input: mask, output: offsets}));
            addGPUJoinScatterPass(context.graph, batchId + '-publish', {
              included: mask,
              matches: matches.data[batchIndex],
              offsets,
              matchedRightRows: matchedRightRows.data[batchIndex],
              leftRows: context.rowIndices.data[batchIndex],
              rightRows: rightRows.data[batchIndex],
              rightValidity: rightValid.data[batchIndex],
              firstLeftRow: batch.sourceInfo?.sourceRowIndexOffset ?? sourceOffset,
              capacity: batch.numRows
            });
          }
          sourceOffset += batch.numRows;
        }
      }
      if (result.table.schema.fields.length !== window.columns.length) {
        projection = projectGPUDataFrameQueryResult(
          result,
          window.columns as readonly (keyof Left & string)[]
        );
        ownedTables.push(projection);
      }
    }
    publish?.({
      rightRowIndices: rightRows,
      rightValidity: rightValid,
      requiredCounts: required,
      overflows: overflow,
      contractViolation: violation
    });
    return {
      table: projection?.table ?? context.table,
      validity: projection?.validity ?? context.validity,
      dictionaries: projection?.dictionaries ?? context.dictionaries,
      ownedTables,
      ownedVectors,
      resultOrdering: resources.ordering && {
        rowIndices: resources.ordering.globalRowIndices,
        selectedCounts: resources.ordering.globalSelectedCount
      },
      createCompiled: props => new CompiledGPUDataFrameJoin(props, resources)
    };
  } catch (error) {
    for (const table of ownedTables) table.destroy();
    for (const vector of ownedVectors) {
      vector.destroy();
    }
    throw error;
  }
}

/** Publishes right row IDs, match flags, probes, and diagnostics for every left source row. */
function addGPULookupToGraph<Left extends GPUTypeMap, Right extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Left>,
  right: GPUDataFrame<Right>,
  options: GPUDataFrameNormalizedJoinOptions
): GPUDataFrameQueryExtensionResult<Left, CompiledGPUDataFrameLookup<Left, Right>> {
  const ownedVectors: GPUVector[] = [];
  const id = `${context.queryId}-lookup`;
  try {
    const indexState = buildGPUJoinIndex(context, right, options, ownedVectors, id);
    const lengths = context.table.batches.map(batch => batch.numRows);
    const rightRowIndices = createGPUJoinOutputVector(context.graph.device, `${id}-right`, lengths);
    ownedVectors.push(rightRowIndices);
    const matchMask = createGPUJoinOutputVector(context.graph.device, `${id}-matched`, lengths);
    ownedVectors.push(matchMask);
    const probeCounts = createGPUJoinOutputVector(context.graph.device, `${id}-probes`, lengths);
    ownedVectors.push(probeCounts);
    const lookupStatistics = createGPUJoinOutputVector(
      context.graph.device,
      `${id}-statistics`,
      lengths.map(() => GPU_HASH_QUERY_STATISTICS_LENGTH)
    );
    ownedVectors.push(lookupStatistics);

    const rightRows = context.graph.importGPUVector(`${id}-right-rows`, rightRowIndices);
    const matches = context.graph.importGPUVector(`${id}-match-mask`, matchMask);
    const probes = context.graph.importGPUVector(`${id}-probe-counts`, probeCounts);
    const statistics = context.graph.importGPUVector(`${id}-query-statistics`, lookupStatistics);

    for (const batchIndex of indexState.maskedLeftKeys.data.keys()) {
      addGPUJoinIndexQuery(context.graph, indexState, batchIndex, {
        id: `${id}-batch-${batchIndex}`,
        values: rightRows.data[batchIndex],
        found: matches.data[batchIndex],
        probes: probes.data[batchIndex],
        statistics: statistics.data[batchIndex],
        maxProbeCount: options.maxProbeCount
      });
    }

    const resources: GPULookupResources<Right> = {
      right,
      rightRowIndices,
      matchMask,
      probeCounts,
      lookupStatistics,
      indexStatistics: indexState.indexStatistics,
      contractViolation: indexState.contractViolation
    };
    return {
      table: context.table,
      validity: context.validity,
      dictionaries: context.dictionaries,
      ownedVectors,
      createCompiled: props => new CompiledGPUDataFrameLookup(props, resources)
    };
  } catch (error) {
    for (const vector of ownedVectors) {
      vector.destroy();
    }
    throw error;
  }
}

/** Bound unique-right join consumed as a source-aligned mask by aggregation. @internal */
export type GPUAggregateJoin = Readonly<{
  right: GPUDataFrame;
  options: GPUDataFrameNormalizedJoinOptions;
  type: GPUDataFrameJoinType;
  /** Right payload fields gathered into the left-aligned aggregate input. */
  rightColumns?: readonly GPUJoinRightColumn[];
  /** Derived group keys and reduction inputs compiled on gathered join rows. */
  expressions?: readonly GPUDataFrameDerivedColumn[];
  /** SQL WHERE evaluated before grouping or reduction. */
  predicate?: GPUExpression<boolean, string>;
  /** Optional combined budget for staging gathered payloads. */
  maxProjectionScratchBytes?: number;
}>;

/** Inserts join matching before an aggregate contribution without compacting the left columns. */
export function prepareGPUJoinAggregation<
  Source extends GPUTypeMap,
  Selection extends GPUTypeMap,
  Result extends GPUTypeMap,
  Compiled extends CompiledGPUDataFrameQuery<Result>
>(
  source: GPUDataFrame<Source>,
  context: GPUDataFrameQueryExtensionContext<Selection>,
  join: GPUAggregateJoin,
  prepare: (
    context: GPUDataFrameQueryExtensionContext<Selection>
  ) => GPUDataFrameQueryExtensionResult<Result, Compiled>
): GPUDataFrameQueryExtensionResult<Result, Compiled> {
  const {graph} = context;
  validateGPUJoinSources(source, join.right, join.options, graph);
  const right = join.right.select(join.right.columnNames);
  const ownedVectors: GPUVector[] = [];
  let projection: ReturnType<typeof projectGPUJoinColumns<Selection, GPUTypeMap>> | undefined;
  /** Projection containing expressions over the gathered right payload. */
  let computed: ReturnType<typeof addGPUDataFrameResultProjection<Selection>> | undefined;
  const id = context.queryId + '-aggregate-join';
  try {
    const state = buildGPUJoinIndex(context, right, join.options, ownedVectors, id);
    const violation = graph.importGPUVector(id + '-violation', state.contractViolation).data[0];
    const matches = createTransientVectorView(graph, id + '-matches', context.selectionMask);
    const values = createTransientVectorView(graph, id + '-values', context.selectionMask);
    const probes = createTransientVectorView(graph, id + '-probes', context.selectionMask);
    const included = createTransientVectorView(graph, id + '-included', context.selectionMask);
    const statistics = createTransientView(
      graph,
      id + '-statistics',
      'uint32',
      GPU_HASH_QUERY_STATISTICS_LENGTH
    );
    for (const [batchIndex, keys] of state.maskedLeftKeys.data.entries()) {
      if (!keys.length) continue;
      const batchId = id + '-' + batchIndex;
      addGPUJoinIndexQuery(graph, state, batchIndex, {
        id: batchId,
        values: values.data[batchIndex],
        found: matches.data[batchIndex],
        probes: probes.data[batchIndex],
        statistics,
        maxProbeCount: join.options.maxProbeCount
      });
      addGPUJoinClassifyPass(graph, batchId + '-classify', {
        matches: matches.data[batchIndex],
        selection: context.selectionMask.data[batchIndex],
        violation,
        included: included.data[batchIndex],
        joinType: join.type
      });
    }
    if (join.rightColumns?.length) {
      projection = projectGPUJoinColumns(
        context,
        right,
        [
          ...context.table.schema.fields.map(field => field.name),
          ...join.rightColumns.map(column => column.name)
        ] as (keyof Selection & string)[],
        join.rightColumns,
        values,
        matches,
        ownedVectors,
        join.maxProjectionScratchBytes ?? Infinity
      );
    }
    if (projection && join.expressions?.length) {
      const joined = new GPUDataFrame<Selection>({
        ...projection,
        ownership: 'borrowed'
      });
      try {
        computed = addGPUDataFrameResultProjection(
          graph,
          id + '-expressions',
          joined,
          [
            ...joined.columnNames,
            ...join.expressions.map(column => column.name)
          ] as readonly (keyof Selection & string)[],
          join.expressions,
          ownedVectors
        );
      } finally {
        joined.destroy();
      }
    }
    /** Reductions and observed grouping consume only rows surviving the joined predicate. */
    const filtered =
      projection && join.predicate
        ? addGPUJoinedPredicate(context, id, projection, join.predicate, included)
        : included;
    const result = prepare({...context, ...projection, ...computed, selectionMask: filtered});
    return {
      ...result,
      ownedVectors: [...ownedVectors, ...(result.ownedVectors ?? [])],
      ownedTables: [
        ...(result.ownedTables ?? []),
        ...(computed ? [computed] : []),
        ...(projection ? [projection] : []),
        right
      ]
    };
  } catch (error) {
    computed?.destroy();
    projection?.destroy();
    for (const vector of ownedVectors) vector.destroy();
    right.destroy();
    throw error;
  }
}

/** Intersects a SQL predicate on joined values with the join's source-aligned inclusion mask. */
function addGPUJoinedPredicate<Selection extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  id: string,
  projection: Pick<GPUDataFrame<Selection>, 'table' | 'validity' | 'dictionaries'>,
  predicate: GPUExpression<boolean, string>,
  included: GPUGraphVectorView<'uint32'>
): GPUGraphVectorView<'uint32'> {
  const {graph} = context;
  /** Shader result treats false and SQL unknown as excluded. */
  const predicateMask = createTransientVectorView(graph, id + '-predicate-mask', included);
  /** Retains the original batch topology and excludes rows rejected by the join itself. */
  const filtered = createTransientVectorView(graph, id + '-filtered-mask', included);
  const joined = new GPUDataFrame<Selection>({...projection, ownership: 'borrowed'});
  try {
    addGPUDataFrameResultPredicate(graph, id + '-where', joined, predicate, predicateMask);
    graph.add(
      new GPUMask({id: id + '-filter', inputs: [included, predicateMask], output: filtered})
    );
    return filtered;
  } finally {
    joined.destroy();
  }
}

/** Builds one right index without concatenation and sanitizes filtered/nullable left source keys. */
function buildGPUJoinIndex<Left extends GPUTypeMap, Right extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Left>,
  right: GPUDataFrame<Right>,
  options: GPUDataFrameNormalizedJoinOptions,
  ownedVectors: GPUVector[],
  id: string
): GPUJoinIndexState {
  const graph = context.graph;
  const leftVector = getGPUAnalyticsVector(context, options.leftOn);
  /** Only packed numeric scalar keys cross the graph boundary. */
  const keyFormat = leftVector.format;
  if (keyFormat !== 'uint32' && keyFormat !== 'float32' && keyFormat !== 'sint32') {
    throw new Error('GPUDataFrame join keys must use packed uint32, sint32, or float32 GPU data');
  }
  const leftKeys = graph.importGPUVector(
    `${id}-left-keys`,
    leftVector as GPUVector<'uint32' | 'float32' | 'sint32'>
  );
  const rightField = right.schema.fields.find(field => field.name === options.rightOn);
  const rightVector = right.table.gpuVectors[options.rightOn];
  /** Mixed integer keys match only on the overlap of the signed and unsigned ranges. */
  const rightFormat = rightVector?.format ?? rightField?.format;
  const mixedInteger =
    (keyFormat === 'sint32' && rightFormat === 'uint32') ||
    (keyFormat === 'uint32' && rightFormat === 'sint32');
  if (rightFormat !== 'float32' && rightFormat !== 'sint32' && rightFormat !== 'uint32') {
    throw new Error('GPUDataFrame join key formats are incompatible');
  }
  /** Compare mixed float/integer keys without rounding an integer to Float32. */
  const integerTarget =
    keyFormat !== rightFormat && (keyFormat === 'float32' || rightFormat === 'float32')
      ? ((keyFormat === 'float32' ? rightFormat : keyFormat) as 'sint32' | 'uint32')
      : undefined;
  const rightKeys = graph.importGPUVector(
    `${id}-right-keys`,
    rightVector
      ? (rightVector as GPUVector<'uint32' | 'float32' | 'sint32'>)
      : new GPUVector({
          type: 'data',
          name: options.rightOn,
          format: rightFormat as typeof keyFormat,
          data: [],
          ownsData: false
        })
  );
  const rightValidity = rightField?.nullable
    ? right.validity[options.rightOn as keyof Right & string]
    : undefined;
  if (rightField?.nullable && rightKeys.length > 0 && !rightValidity) {
    throw new Error('GPUDataFrame nullable right join keys require explicit GPU validity');
  }

  const indexStatistics = createGPUJoinOutputVector(graph.device, `${id}-index-statistics`, [
    GPU_HASH_INDEX_STATISTICS_LENGTH
  ]);
  ownedVectors.push(indexStatistics);
  const contractViolation = createGPUJoinOutputVector(
    graph.device,
    `${id}-contract-violation`,
    [1]
  );
  ownedVectors.push(contractViolation);
  const statistics = graph.importGPUVector(`${id}-index-stats`, indexStatistics).data[0];
  const violation = graph.importGPUVector(`${id}-violation`, contractViolation).data[0];
  const tableKeys = createTransientView(graph, `${id}-table-keys`, 'uint32', options.indexCapacity);
  const tableValues = createTransientView(
    graph,
    `${id}-table-values`,
    'uint32',
    options.indexCapacity
  );

  let rightOffset = 0;
  const firstValues = right.batches.map(batch => {
    const firstValue = batch.sourceInfo?.sourceRowIndexOffset ?? rightOffset;
    rightOffset += batch.numRows;
    return firstValue;
  });
  /** Float32 indexes use normalized bit patterns and exclude SQL NaN keys. */
  const rightValidityView = rightValidity
    ? graph.importGPUVector(`${id}-right-validity`, rightValidity)
    : undefined;
  /** Dedicated count and right row ID for the integer bit pattern reserved by the hash table. */
  const reservedRight =
    rightFormat === 'sint32' || mixedInteger || integerTarget === 'sint32'
      ? createTransientView(graph, id + '-reserved-right', 'uint32', 2)
      : undefined;
  if (reservedRight) {
    addGPUAnalyticsComputePass(graph, {
      id: id + '-initialize-reserved-right',
      source:
        '@group(0) @binding(0) var<storage, read_write> reserved: array<u32>; @compute @workgroup_size(1) fn main() { reserved[0] = 0u; reserved[1] = 0u; }',
      resources: [{buffer: reservedRight, usage: 'storage-write'}],
      bindings: {reserved: reservedRight},
      length: 1
    });
  }
  const numericRight =
    rightFormat !== 'uint32' || reservedRight || integerTarget
      ? normalizeGPUJoinKeys(
          graph,
          id + '-right-numeric',
          rightKeys,
          rightValidityView,
          firstValues,
          reservedRight,
          integerTarget
        )
      : {keys: rightKeys as GPUGraphVectorView<'uint32'>, validity: rightValidityView};
  const index = new GPUBatchHashIndex({
    id: `${id}-right-index`,
    keys: numericRight.keys,
    validity: numericRight.validity,
    firstValues,
    tableKeys,
    tableValues,
    statistics,
    maxProbeCount: options.maxProbeCount
  });
  graph.add(index);
  addGPUJoinContractPass(graph, `${id}-validate-contract`, statistics, violation, reservedRight);

  const leftField = context.table.schema.fields.find(field => field.name === options.leftOn);
  const leftValidity = leftField?.nullable
    ? context.validity[options.leftOn as keyof Left & string]
    : undefined;
  if (leftField?.nullable && leftKeys.length > 0 && !leftValidity) {
    throw new Error('GPUDataFrame nullable left join keys require explicit GPU validity');
  }
  const validity = leftValidity
    ? graph.importGPUVector(`${id}-left-validity`, leftValidity)
    : undefined;
  const maskedLeftKeys = createTransientVectorView(
    graph,
    `${id}-masked-keys`,
    context.selectionMask
  );
  /** Marks eligible left rows with the escaped key independently of the lookup sentinel. */
  const reservedLeft =
    reservedRight && !mixedInteger
      ? createTransientVectorView(graph, id + '-reserved-left', context.selectionMask)
      : undefined;
  for (const [batchIndex, keys] of leftKeys.data.entries()) {
    if (keys.length > 0) {
      addGPUJoinPrepareKeysPass(graph, `${id}-prepare-batch-${batchIndex}`, {
        input: keys,
        selection: context.selectionMask.data[batchIndex],
        validity: validity?.data[batchIndex],
        violation,
        output: maskedLeftKeys.data[batchIndex],
        reserved: reservedLeft?.data[batchIndex],
        nonnegativeSignedRange: mixedInteger,
        integerTarget
      });
    }
  }
  return {
    index,
    indexStatistics,
    contractViolation,
    maskedLeftKeys,
    reserved: reservedRight && reservedLeft ? {right: reservedRight, left: reservedLeft} : undefined
  };
}

/** Looks up ordinary keys and restores a valid Int32 -1 match from the dedicated slot. */
function addGPUJoinIndexQuery(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  state: GPUJoinIndexState,
  batchIndex: number,
  query: {
    id: string;
    values: GPUGraphDataView<'uint32'>;
    found: GPUGraphDataView<'uint32'>;
    probes: GPUGraphDataView<'uint32'>;
    statistics: GPUGraphDataView<'uint32'>;
    maxProbeCount: number;
  }
): void {
  /** Packed keys for the ordinary table probe. */
  const keys = state.maskedLeftKeys.data[batchIndex];
  graph.add(new GPUHashIndexQuery({...query, index: state.index, keys}));
  if (!state.reserved || !keys.length) return;
  /** Marks eligible left rows containing Int32 -1. */
  const left = state.reserved.left.data[batchIndex];
  /** Count and source identifier for the reserved right key. */
  const right = state.reserved.right;
  const {values, found, statistics} = query;
  /** Restores valid reserved matches and transfers their query statistics. */
  const source = /* wgsl */ `
@group(0) @binding(0) var<storage, read> left: array<u32>;
@group(0) @binding(1) var<storage, read> right: array<u32>;
@group(0) @binding(2) var<storage, read_write> values: array<u32>;
@group(0) @binding(3) var<storage, read_write> found: array<u32>;
@group(0) @binding(4) var<storage, read_write> statistics: array<atomic<u32>>;
@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, keys.length)}
  if (index < ${keys.length}u && right[0] == 1u && left[index] != 0u) {
    values[${getViewElementOffset(values)}u + index] = right[1];
    found[${getViewElementOffset(found)}u + index] = 1u;
    atomicAdd(&statistics[${getViewElementOffset(statistics)}u], 1u);
    atomicSub(&statistics[${getViewElementOffset(statistics)}u + 1u], 1u);
  }
}`;
  addGPUAnalyticsComputePass(graph, {
    id: query.id + '-restore-reserved',
    source,
    resources: [
      {buffer: left, usage: 'storage-read'},
      {buffer: right, usage: 'storage-read'},
      {buffer: values, usage: 'storage-write'},
      {buffer: found, usage: 'storage-write'},
      {buffer: statistics, usage: 'storage-read-write'}
    ],
    bindings: {left, right, values, found, statistics},
    length: keys.length
  });
}

/** Prepares Float32 equality keys or separates Int32 -1 from the ordinary hash table. */
function normalizeGPUJoinKeys(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  source: GPUGraphVectorView<'uint32' | 'float32' | 'sint32'>,
  sourceValidity: GPUGraphVectorView<'uint32'> | undefined,
  firstValues: readonly number[],
  reserved?: GPUGraphDataView<'uint32'>,
  integerTarget?: 'sint32' | 'uint32'
): {keys: GPUGraphVectorView<'uint32'>; validity: GPUGraphVectorView<'uint32'>} {
  /** Packed keys for the ordinary table probe. */
  const keys: GPUGraphDataView<'uint32'>[] = [];
  /** Right key validity in original source batch order. */
  const validity: GPUGraphDataView<'uint32'>[] = [];
  for (const [batchIndex, input] of source.data.entries()) {
    /** Identifier for one source batch normalization pass. */
    const batchId = id + '-' + batchIndex;
    /** Canonical hash keys for this batch. */
    const output = createTransientView(graph, batchId + '-keys', 'uint32', input.length);
    /** Marks keys eligible for ordinary index insertion. */
    const mask = createTransientView(graph, batchId + '-validity', 'uint32', input.length);
    keys.push(output);
    validity.push(mask);
    if (!input.length) continue;

    /** Optional validity of the original nullable key vector. */
    const inputMask = sourceValidity?.data[batchIndex];
    /** Storage resources for normalization and optional exceptional-key accounting. */
    const bindings = {
      input,
      output,
      mask,
      ...(inputMask ? {inputMask} : {}),
      ...(reserved ? {reserved} : {})
    };
    /** Graph accesses used to order normalization before indexing. */
    const resources: GPUGraphBufferUse[] = [
      {buffer: input, usage: 'storage-read'},
      {buffer: output, usage: 'storage-write'},
      {buffer: mask, usage: 'storage-write'}
    ];
    if (inputMask) resources.push({buffer: inputMask, usage: 'storage-read'});
    if (reserved) resources.push({buffer: reserved, usage: 'storage-read-write'});
    /** Conversion rejects fractional floats and values outside the target integer domain. */
    const convertFloat = integerTarget && input.format === 'float32';
    /** Normalizes each key using integer bit patterns. */
    const shader = /* wgsl */ `
@group(0) @binding(0) var<storage, read> input: array<u32>;
@group(0) @binding(1) var<storage, read_write> output: array<u32>;
@group(0) @binding(2) var<storage, read_write> mask: array<u32>;
${inputMask ? '@group(0) @binding(3) var<storage, read> inputMask: array<u32>;' : ''}
${reserved ? `@group(0) @binding(${inputMask ? 4 : 3}) var<storage, read_write> reserved: array<atomic<u32>>;` : ''}
@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, input.length)}
  if (index < ${input.length}u) {
    let rawKey = input[${getViewElementOffset(input)}u + index];
    ${convertFloat ? makeGPUFloatJoinKeySource(integerTarget) : 'let key = rawKey;'}
    let valid = ${inputMask ? `inputMask[${getViewElementOffset(inputMask)}u + index] != 0u` : 'true'}${convertFloat ? ' && fits' : ''};
    ${
      reserved
        ? `
    let escaped = key == 0xffffffffu;
    if (valid && escaped) {
      if (atomicAdd(&reserved[0], 1u) == 0u) {
        atomicStore(&reserved[1], ${firstValues[batchIndex]}u + index);
      }
    }
    output[index] = key;
    mask[index] = select(0u, 1u, valid && !escaped);
    `
        : integerTarget
          ? `
    output[index] = key;
    mask[index] = select(0u, 1u, valid && key != 0xffffffffu);
    `
          : `
    let magnitude = key & 0x7fffffffu;
    output[index] = select(key, 0u, magnitude == 0u);
    mask[index] = select(0u, 1u, valid && magnitude <= 0x7f800000u);
    `
    }
  }
}`;
    addGPUAnalyticsComputePass(graph, {
      id: batchId,
      source: shader,
      resources,
      bindings,
      length: input.length
    });
  }
  return {
    keys: new GPUGraphVectorView({
      ...source,
      id: id + '-keys',
      name: id + '-keys',
      format: 'uint32',
      data: keys
    }),
    validity: new GPUGraphVectorView({
      ...source,
      id: id + '-validity',
      name: id + '-validity',
      format: 'uint32',
      data: validity
    })
  };
}

/** Allocates one independently owned packed uint32 chunk for each caller-preserved source batch. */
function createGPUJoinOutputVector(
  device: Device,
  name: string,
  lengths: readonly number[]
): GPUVector<'uint32'> {
  const chunks: GPUData<'uint32'>[] = [];
  try {
    for (const [batchIndex, length] of lengths.entries()) {
      const buffer = device.createBuffer({
        id: `${name}-batch-${batchIndex}`,
        byteLength: Math.max(length, 1) * UINT32_BYTE_LENGTH,
        usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST | Buffer.VERTEX
      });
      try {
        chunks.push(new GPUData({buffer, format: 'uint32', length, ownsBuffer: true}));
      } catch (error) {
        buffer.destroy();
        throw error;
      }
    }
    return new GPUVector({type: 'data', name, format: 'uint32', data: chunks, ownsData: true});
  } catch (error) {
    for (const chunk of chunks) {
      chunk.destroy();
    }
    throw error;
  }
}

/** Publishes one strict GPU contract flag for duplicates, bounded index overflow, or reserved keys. */
function addGPUJoinContractPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  statistics: GPUGraphDataView<'uint32'>,
  violation: GPUGraphDataView<'uint32'>,
  reserved?: GPUGraphDataView<'uint32'>
): void {
  const source = /* wgsl */ `
const STATISTICS_OFFSET: u32 = ${getViewElementOffset(statistics)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(violation)}u;
@group(0) @binding(0) var<storage, ${reserved ? 'read_write' : 'read'}> indexStatistics: array<u32>;
@group(0) @binding(1) var<storage, read_write> contractViolation: array<u32>;

${reserved ? '@group(0) @binding(2) var<storage, read> reserved: array<u32>;' : ''}

@compute @workgroup_size(1)
fn main() {
  ${
    reserved
      ? `
  let escapedCount = reserved[0];
  if (escapedCount > 0u) {
    indexStatistics[STATISTICS_OFFSET] += 1u;
    indexStatistics[STATISTICS_OFFSET + 1u] += escapedCount - 1u;
  }`
      : ''
  }
  let invalid = indexStatistics[STATISTICS_OFFSET + 1u] != 0u ||
    indexStatistics[STATISTICS_OFFSET + 2u] != 0u ||
    indexStatistics[STATISTICS_OFFSET + 3u] != 0u;
  contractViolation[OUTPUT_OFFSET] = select(0u, 1u, invalid);
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: statistics, usage: reserved ? 'storage-read-write' : 'storage-read'},
      {buffer: violation, usage: 'storage-write'},
      ...(reserved ? [{buffer: reserved, usage: 'storage-read' as const}] : [])
    ],
    bindings: {
      indexStatistics: statistics,
      contractViolation: violation,
      ...(reserved ? {reserved} : {})
    },
    length: 1
  });
}

/** Excludes filtered/null rows and invalid right indexes without repacking left source chunks. */
function addGPUJoinPrepareKeysPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  props: {
    input: GPUGraphDataView<'uint32' | 'float32' | 'sint32'>;
    selection: GPUGraphDataView<'uint32'>;
    validity?: GPUGraphDataView<'uint32'>;
    violation: GPUGraphDataView<'uint32'>;
    output: GPUGraphDataView<'uint32'>;
    reserved?: GPUGraphDataView<'uint32'>;
    nonnegativeSignedRange: boolean;
    /** Exact integer target for a Float32 peer in a mixed numeric join. */
    integerTarget?: 'sint32' | 'uint32';
  }
): void {
  const nullable = Boolean(props.validity);
  const validityBinding = nullable
    ? '@group(0) @binding(2) var<storage, read> validityMask: array<u32>;'
    : '';
  const validityOffset = props.validity ? getViewElementOffset(props.validity) : 0;
  const firstTailBinding = nullable ? 3 : 2;
  const isValid = nullable ? 'validityMask[VALIDITY_OFFSET + index] != 0u' : 'true';
  /** Float32 bit patterns preserve exact equality, except signed zero and NaN need SQL semantics. */
  const floating = props.input.format === 'float32';
  /** Use the same exact conversion when the Float32 key is on the probe side. */
  const convertFloat = floating ? props.integerTarget : undefined;
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.input.length}u;
const KEY_OFFSET: u32 = ${getViewElementOffset(props.input)}u;
const SELECTION_OFFSET: u32 = ${getViewElementOffset(props.selection)}u;
const VALIDITY_OFFSET: u32 = ${validityOffset}u;
const CONTRACT_OFFSET: u32 = ${getViewElementOffset(props.violation)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.output)}u;
@group(0) @binding(0) var<storage, read> sourceKeys: array<u32>;
@group(0) @binding(1) var<storage, read> selectionMask: array<u32>;
${validityBinding}
@group(0) @binding(${firstTailBinding}) var<storage, read> contractViolation: array<u32>;
@group(0) @binding(${firstTailBinding + 1}) var<storage, read_write> preparedKeys: array<u32>;

${props.reserved ? `@group(0) @binding(${firstTailBinding + 2}) var<storage, read_write> reserved: array<u32>;` : ''}
@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, props.input.length)}
  if (index < ELEMENT_COUNT) {
    let selected = selectionMask[SELECTION_OFFSET + index] != 0u;
    let valid = ${isValid};
    let rawKey = sourceKeys[KEY_OFFSET + index];
    ${convertFloat ? makeGPUFloatJoinKeySource(convertFloat) : 'let key = rawKey;'}
    ${floating && !convertFloat ? 'let magnitude = key & 0x7fffffffu;' : ''}
    let permitted = selected && valid && contractViolation[CONTRACT_OFFSET] == 0u${convertFloat ? ' && fits' : floating ? ' && magnitude <= 0x7f800000u' : ''}${props.nonnegativeSignedRange ? ' && key <= 0x7fffffffu' : ''};
    ${props.reserved ? 'reserved[index] = select(0u, 1u, permitted && key == 0xffffffffu);' : ''}
    preparedKeys[OUTPUT_OFFSET + index] = select(
      ${GPU_HASH_INDEX_EMPTY_KEY}u,
      ${floating && !convertFloat ? 'select(key, 0u, magnitude == 0u)' : 'key'},
      permitted
    );
  }
}`;
  const resources: GPUGraphBufferUse[] = [
    {buffer: props.input, usage: 'storage-read'},
    {buffer: props.selection, usage: 'storage-read'}
  ];
  const bindings: Record<string, GPUGraphDataView> = {
    sourceKeys: props.input,
    selectionMask: props.selection
  };
  if (props.validity) {
    resources.push({buffer: props.validity, usage: 'storage-read'});
    bindings['validityMask'] = props.validity;
  }
  resources.push(
    {buffer: props.violation, usage: 'storage-read'},
    {buffer: props.output, usage: 'storage-write'}
  );
  bindings['contractViolation'] = props.violation;
  bindings['preparedKeys'] = props.output;
  if (props.reserved) {
    resources.push({buffer: props.reserved, usage: 'storage-write'});
    bindings['reserved'] = props.reserved;
  }
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources,
    bindings,
    length: props.input.length
  });
}

/** Separates join semantics from nullable key lookup and suppresses invalid right indexes. */
function addGPUJoinClassifyPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  props: {
    matches: GPUGraphDataView<'uint32'>;
    selection: GPUGraphDataView<'uint32'>;
    violation: GPUGraphDataView<'uint32'>;
    included: GPUGraphDataView<'uint32'>;
    joinType: GPUDataFrameJoinType;
  }
): void {
  const inclusion =
    props.joinType === 'left'
      ? 'selected'
      : props.joinType === 'anti'
        ? 'selected && !matched'
        : 'selected && matched';
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.matches.length}u;
const MATCH_OFFSET: u32 = ${getViewElementOffset(props.matches)}u;
const SELECTION_OFFSET: u32 = ${getViewElementOffset(props.selection)}u;
const CONTRACT_OFFSET: u32 = ${getViewElementOffset(props.violation)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.included)}u;
@group(0) @binding(0) var<storage, read> matchedRows: array<u32>;
@group(0) @binding(1) var<storage, read> selectionMask: array<u32>;
@group(0) @binding(2) var<storage, read> contractViolation: array<u32>;
@group(0) @binding(3) var<storage, read_write> includedRows: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, props.matches.length)}
  if (index < ELEMENT_COUNT) {
    let selected = selectionMask[SELECTION_OFFSET + index] != 0u;
    let matched = matchedRows[MATCH_OFFSET + index] != 0u;
    let included = (${inclusion}) && contractViolation[CONTRACT_OFFSET] == 0u;
    includedRows[OUTPUT_OFFSET + index] = select(0u, 1u, included);
  }
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: props.matches, usage: 'storage-read'},
      {buffer: props.selection, usage: 'storage-read'},
      {buffer: props.violation, usage: 'storage-read'},
      {buffer: props.included, usage: 'storage-write'}
    ],
    bindings: {
      matchedRows: props.matches,
      selectionMask: props.selection,
      contractViolation: props.violation,
      includedRows: props.included
    },
    length: Math.max(props.matches.length, 1)
  });
}

/** Publishes required/bounded counts and source-aligned selected masks for one left batch. */
function addGPUJoinCountPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  props: {
    included: GPUGraphDataView<'uint32'>;
    offsets: GPUGraphDataView<'uint32'>;
    selection: GPUGraphDataView<'uint32'>;
    required: GPUGraphDataView<'uint32'>;
    published: GPUGraphDataView<'uint32'>;
    overflow: GPUGraphDataView<'uint32'>;
    indexStatistics: GPUGraphDataView<'uint32'>;
    capacity: number;
  }
): void {
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.included.length}u;
const INCLUDED_OFFSET: u32 = ${getViewElementOffset(props.included)}u;
const OFFSET_OFFSET: u32 = ${getViewElementOffset(props.offsets)}u;
const SELECTION_OFFSET: u32 = ${getViewElementOffset(props.selection)}u;
const REQUIRED_OFFSET: u32 = ${getViewElementOffset(props.required)}u;
const PUBLISHED_OFFSET: u32 = ${getViewElementOffset(props.published)}u;
const OVERFLOW_OFFSET: u32 = ${getViewElementOffset(props.overflow)}u;
const STATISTICS_OFFSET: u32 = ${getViewElementOffset(props.indexStatistics)}u;
const OUTPUT_CAPACITY: u32 = ${props.capacity}u;
@group(0) @binding(0) var<storage, read> includedRows: array<u32>;
@group(0) @binding(1) var<storage, read> includedOffsets: array<u32>;
@group(0) @binding(2) var<storage, read_write> selectionMask: array<u32>;
@group(0) @binding(3) var<storage, read_write> requiredCounts: array<u32>;
@group(0) @binding(4) var<storage, read_write> selectedCounts: array<u32>;
@group(0) @binding(5) var<storage, read_write> overflowFlags: array<u32>;
@group(0) @binding(6) var<storage, read> indexStatistics: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, Math.max(props.included.length, 1))}
  if (index == 0u) {
    var required = 0u;
    if (ELEMENT_COUNT > 0u) {
      let last = ELEMENT_COUNT - 1u;
      required = includedOffsets[OFFSET_OFFSET + last] + includedRows[INCLUDED_OFFSET + last];
    }
    requiredCounts[REQUIRED_OFFSET] = required;
    selectedCounts[PUBLISHED_OFFSET] = min(required, OUTPUT_CAPACITY);
    let overflow = required > OUTPUT_CAPACITY || indexStatistics[STATISTICS_OFFSET + 2u] != 0u;
    overflowFlags[OVERFLOW_OFFSET] = select(0u, 1u, overflow);
  }
  if (index < ELEMENT_COUNT) {
    let selected = includedRows[INCLUDED_OFFSET + index] != 0u &&
      includedOffsets[OFFSET_OFFSET + index] < OUTPUT_CAPACITY;
    selectionMask[SELECTION_OFFSET + index] = select(0u, 1u, selected);
  }
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: props.included, usage: 'storage-read'},
      {buffer: props.offsets, usage: 'storage-read'},
      {buffer: props.selection, usage: 'storage-write'},
      {buffer: props.required, usage: 'storage-write'},
      {buffer: props.published, usage: 'storage-write'},
      {buffer: props.overflow, usage: 'storage-write'},
      {buffer: props.indexStatistics, usage: 'storage-read'}
    ],
    bindings: {
      includedRows: props.included,
      includedOffsets: props.offsets,
      selectionMask: props.selection,
      requiredCounts: props.required,
      selectedCounts: props.published,
      overflowFlags: props.overflow,
      indexStatistics: props.indexStatistics
    },
    length: Math.max(props.included.length, 1)
  });
}

/** Writes stable bounded source IDs and explicit compacted right validity without aliasing. */
function addGPUJoinScatterPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  props: {
    included: GPUGraphDataView<'uint32'>;
    matches: GPUGraphDataView<'uint32'>;
    offsets: GPUGraphDataView<'uint32'>;
    matchedRightRows: GPUGraphDataView<'uint32'>;
    leftRows: GPUGraphDataView<'uint32'>;
    rightRows: GPUGraphDataView<'uint32'>;
    rightValidity: GPUGraphDataView<'uint32'>;
    firstLeftRow: number;
    capacity: number;
  }
): void {
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.included.length}u;
const INCLUDED_OFFSET: u32 = ${getViewElementOffset(props.included)}u;
const MATCH_OFFSET: u32 = ${getViewElementOffset(props.matches)}u;
const OFFSET_OFFSET: u32 = ${getViewElementOffset(props.offsets)}u;
const MATCHED_RIGHT_OFFSET: u32 = ${getViewElementOffset(props.matchedRightRows)}u;
const LEFT_OFFSET: u32 = ${getViewElementOffset(props.leftRows)}u;
const RIGHT_OFFSET: u32 = ${getViewElementOffset(props.rightRows)}u;
const VALIDITY_OFFSET: u32 = ${getViewElementOffset(props.rightValidity)}u;
const FIRST_LEFT_ROW: u32 = ${props.firstLeftRow}u;
const OUTPUT_CAPACITY: u32 = ${props.capacity}u;
@group(0) @binding(0) var<storage, read> includedRows: array<u32>;
@group(0) @binding(1) var<storage, read> matchedRows: array<u32>;
@group(0) @binding(2) var<storage, read> includedOffsets: array<u32>;
@group(0) @binding(3) var<storage, read> matchedRightRows: array<u32>;
@group(0) @binding(4) var<storage, read_write> outputLeftRows: array<u32>;
@group(0) @binding(5) var<storage, read_write> outputRightRows: array<u32>;
@group(0) @binding(6) var<storage, read_write> rightValidity: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, props.included.length)}
  if (index < ELEMENT_COUNT) {
    let outputIndex = includedOffsets[OFFSET_OFFSET + index];
    let included = includedRows[INCLUDED_OFFSET + index] != 0u;
    if (included && outputIndex < OUTPUT_CAPACITY) {
      let matched = matchedRows[MATCH_OFFSET + index] != 0u;
      outputLeftRows[LEFT_OFFSET + outputIndex] = FIRST_LEFT_ROW + index;
      outputRightRows[RIGHT_OFFSET + outputIndex] = select(
        ${GPU_HASH_INDEX_EMPTY_KEY}u,
        matchedRightRows[MATCHED_RIGHT_OFFSET + index],
        matched
      );
      rightValidity[VALIDITY_OFFSET + outputIndex] = select(0u, 1u, matched);
    }
    let required = includedOffsets[OFFSET_OFFSET + ELEMENT_COUNT - 1u] +
      includedRows[INCLUDED_OFFSET + ELEMENT_COUNT - 1u];
    let published = min(required, OUTPUT_CAPACITY);
    if (index >= published) {
      outputLeftRows[LEFT_OFFSET + index] = 0u;
      outputRightRows[RIGHT_OFFSET + index] = 0u;
      rightValidity[VALIDITY_OFFSET + index] = 0u;
    }
  }
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: props.included, usage: 'storage-read'},
      {buffer: props.matches, usage: 'storage-read'},
      {buffer: props.offsets, usage: 'storage-read'},
      {buffer: props.matchedRightRows, usage: 'storage-read'},
      {buffer: props.leftRows, usage: 'storage-write'},
      {buffer: props.rightRows, usage: 'storage-write'},
      {buffer: props.rightValidity, usage: 'storage-write'}
    ],
    bindings: {
      includedRows: props.included,
      matchedRows: props.matches,
      includedOffsets: props.offsets,
      matchedRightRows: props.matchedRightRows,
      outputLeftRows: props.leftRows,
      outputRightRows: props.rightRows,
      rightValidity: props.rightValidity
    },
    length: Math.max(props.included.length, 1)
  });
}
