// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import {graphDispose} from '../utils/graph-dispose';
import type {CommandEncoder} from '@luma.gl/core';
import type {GPUVector} from '@luma.gl/graph/gpu-data';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution
} from '../gpu-core/gpu-command-node';
import {GPUScan} from '../gpu-core/gpu-scan';
import {GPUScanUint64} from '../gpu-core/gpu-uint64-scan';
import {createTransientView, getViewElementOffset} from '../gpu-core/graph-data-view-utils';
import {
  type CompiledGPUCommandGraph,
  type GPUCommandGraph,
  type GraphDataView
} from '../gpu-core/gpu-command-graph';
import type {GPUTypeMap} from '@luma.gl/graph/gpu-tables';
import type {GPUDataFrame} from './gpu-data-frame';
import {
  assertCompatibleGPUDataFrameJoinDictionaries,
  type GPUDataFrameJoinType
} from './gpu-join-query';
import {
  getGPUDataFrameCountWord,
  type GPUDataFrameBoundedRowCounts,
  addGPUAnalyticsWordPass,
  createGPUAnalyticsOutputVector,
  validateGPUAnalyticsOutputLength,
  validateGPUAnalyticsSource
} from './gpu-analytics-compiler-utils';
import {
  buildGPUJoinPairIndex,
  makeGPUJoinPairProbeSource,
  type GPUJoinPairBatch,
  type GPUJoinPairIndex
} from './gpu-join-pair-index';
import {makeGPUFloatJoinKeySource} from './gpu-join-numeric-key';
import type {GPUDataFrameQueryParameters} from './gpu-query-compiler';

/** A GPU-resident equality join with explicitly bounded row-pair output. */
export type GPUDataFrameJoinPairsOptions<
  Left extends string = string,
  Right extends string = string
> = Readonly<{
  /** Ordered equality comparisons. All components must match. */
  keys: readonly Readonly<{left: Left; right: Right}>[];
  /** Maximum number of pairs to publish across all source batches. */
  capacity: number;
  /** Right candidate strategy. Auto indexes larger right inputs in bounded segments. */
  strategy?: 'auto' | 'tiled' | 'indexed';
  /** Optional maximum right tuples per index segment, capped by device binding limits. */
  maxIndexRows?: number;
  /** Join semantics. Defaults to inner. */
  type?: GPUDataFrameJoinType;
}>;

type GPUDataFrameJoinPairOutputs = {
  /** Left source row IDs in left-batch and row order. */
  readonly leftRowIndices: GPUVector<'uint32'>;
  /** Right source row IDs in right-batch and row order within each left row. */
  readonly rightRowIndices: GPUVector<'uint32'>;
  /** Right ID validity, independent of the bit pattern used for missing IDs. */
  readonly rightValidity: GPUVector<'uint32'>;
  /** Required count low word, published count, overflow flag, and optional required count high word. */
  readonly counts: GPUVector<'uint32'>;
  /** Candidate strategy selected for the join. */
  readonly strategy: 'tiled' | 'indexed';
};

/** Graph-owned join pair outputs, available to downstream passes in the same graph. */
export type GPUDataFrameJoinPairsContribution = GPUDataFrameJoinPairOutputs & {
  /** Count words borrowed from this contribution's packed diagnostics. */
  readonly rowCounts: GPUDataFrameBoundedRowCounts;
};

/** Reusable join graph and its GPU-resident row-pair output vectors. */
export class CompiledGPUDataFrameJoinPairs implements GPUDataFrameJoinPairOutputs {
  /** Left source row IDs in left-batch and row order. */
  readonly leftRowIndices: GPUVector<'uint32'>;
  /** Right source row IDs in right-batch and row order within each left row. */
  readonly rightRowIndices: GPUVector<'uint32'>;
  /** Right ID validity, independent of the bit pattern used for missing IDs. */
  readonly rightValidity: GPUVector<'uint32'>;
  /** Required count low word, published count, overflow flag, and optional required count high word. */
  readonly counts: GPUVector<'uint32'>;
  /** Candidate strategy selected for the join. */
  readonly strategy: 'tiled' | 'indexed';
  private destroyed = false;

  /** @internal */
  constructor(
    private readonly graph: CompiledGPUCommandGraph<GPUDataFrameQueryParameters>,
    private readonly contribution: GPUCommandGraphContribution<GPUDataFrameJoinPairsContribution>
  ) {
    const {leftRowIndices, rightRowIndices, rightValidity, counts, strategy} = contribution.result;
    this.leftRowIndices = leftRowIndices;
    this.rightRowIndices = rightRowIndices;
    this.rightValidity = rightValidity;
    this.counts = counts;
    this.strategy = strategy;
  }

  /** Encodes a fresh join into an application-owned encoder. */
  encode(encoder: CommandEncoder) {
    if (this.destroyed) throw new Error('Compiled GPUDataFrame join pairs has been destroyed');
    return this.graph.encode(encoder, {parameters: {}});
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Releases outputs, temporary storage, and retained inputs. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try {
      this.graph.destroy();
    } finally {
      this.contribution.destroy?.();
    }
  }
}

/** An immutable repeated-key or composite join over two existing GPU dataframes. */
export class GPUDataFrameJoinPairsQuery<Left extends GPUTypeMap, Right extends GPUTypeMap> {
  private readonly options: GPUDataFrameJoinPairsOptions<keyof Left & string, keyof Right & string>;

  constructor(
    private readonly left: GPUDataFrame<Left>,
    private readonly right: GPUDataFrame<Right>,
    options: GPUDataFrameJoinPairsOptions<keyof Left & string, keyof Right & string>
  ) {
    this.options = Object.freeze({
      ...options,
      keys: Object.freeze(options.keys.map(key => Object.freeze({...key})))
    });
    Object.freeze(this);
  }

  /** Adds both matching and bounded publication passes to an enclosing command graph. */
  [gpuCommandGraphContribution](
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
    {id}: {id: string}
  ): GPUCommandGraphContribution<GPUDataFrameJoinPairsContribution> {
    return addGPUDataFrameJoinPairsToGraph(this.left, this.right, this.options, graph, id);
  }

  /** Compiles this join as its own reusable execution. */
  compile(graph: GPUCommandGraph<GPUDataFrameQueryParameters>): CompiledGPUDataFrameJoinPairs {
    return compileGPUDataFrameJoinPairs(this.left, this.right, this.options, graph);
  }
}

/** Caps one invocation's sequential candidate work independently of batch size. */
const RIGHT_TILE_SIZE = 256;
/** Maximum representable row ID or count. */
const MAXIMUM_UINT32 = 0xffffffff;

/** Compiles a bounded pair join over the existing source batches. */
export function compileGPUDataFrameJoinPairs<Left extends GPUTypeMap, Right extends GPUTypeMap>(
  left: GPUDataFrame<Left>,
  right: GPUDataFrame<Right>,
  options: GPUDataFrameJoinPairsOptions<keyof Left & string, keyof Right & string>,
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  leftSelection?: keyof Left & string,
  rightSelection?: keyof Right & string
): CompiledGPUDataFrameJoinPairs {
  const contribution = addGPUDataFrameJoinPairsToGraph(
    left,
    right,
    options,
    graph,
    'join-pairs',
    leftSelection,
    rightSelection
  );
  try {
    return new CompiledGPUDataFrameJoinPairs(graph.compile(), contribution);
  } catch (error) {
    contribution.destroy?.();
    throw error;
  }
}

/** Adds bounded join passes and their owned outputs before graph compilation. @internal */
export function addGPUDataFrameJoinPairsToGraph<Left extends GPUTypeMap, Right extends GPUTypeMap>(
  left: GPUDataFrame<Left>,
  right: GPUDataFrame<Right>,
  options: GPUDataFrameJoinPairsOptions<keyof Left & string, keyof Right & string>,
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  leftSelection?: keyof Left & string,
  rightSelection?: keyof Right & string
): GPUCommandGraphContribution<GPUDataFrameJoinPairsContribution> {
  /** Validated operation selects whether to emit every match or one existence result. */
  const type = options.type ?? 'inner';
  /** The output allocation never exceeds this number of pairs. */
  const {capacity, keys} = options;
  if (!['inner', 'left', 'semi', 'anti'].includes(type))
    throw new Error('Unsupported GPU join type');
  if (!Number.isSafeInteger(capacity) || capacity < 0 || capacity > MAXIMUM_UINT32)
    throw new Error('GPU join pair capacity must fit uint32');
  if (!keys.length || keys.length > 4) throw new Error('GPU join pairs requires one to four keys');
  if (left.numRows > MAXIMUM_UINT32 || right.numRows > MAXIMUM_UINT32)
    throw new Error('GPU join input row counts must fit uint32');
  /** Guard prefix sums against overflow before allocating or scheduling any work. */
  const maximumPairs =
    left.numRows * (type === 'semi' || type === 'anti' ? 1 : Math.max(1, right.numRows));
  /** Switches to split-word counts only when the worst-case pair count needs them. */
  const wideCounts = maximumPairs > MAXIMUM_UINT32;
  /** Preserves the three-word layout for joins that fit in uint32. */
  const countWords = wideCounts ? 4 : 3;
  validateGPUAnalyticsOutputLength(graph, Math.max(capacity, countWords));
  validateGPUAnalyticsSource(
    left,
    keys.map(key => key.left)
  );
  validateGPUAnalyticsSource(
    right,
    keys.map(key => key.right)
  );
  /** Select a shared numeric comparison domain independently for each key component. */
  const domains = keys.map(key => {
    /** Physical format of the left key component. */
    const leftFormat = left.schema.fields.find(field => field.name === key.left)?.format;
    /** Physical format of the right key component. */
    const rightFormat = right.schema.fields.find(field => field.name === key.right)?.format;
    if (
      (leftFormat !== 'uint32' && leftFormat !== 'sint32' && leftFormat !== 'float32') ||
      (rightFormat !== 'uint32' && rightFormat !== 'sint32' && rightFormat !== 'float32')
    )
      throw new Error('GPU join pairs requires packed 32-bit scalar keys');
    assertCompatibleGPUDataFrameJoinDictionaries(
      left.dictionaries[key.left],
      right.dictionaries[key.right]
    );
    return {
      mixedInteger:
        leftFormat !== rightFormat && leftFormat !== 'float32' && rightFormat !== 'float32',
      leftTarget: leftFormat === 'float32' && rightFormat !== 'float32' ? rightFormat : undefined,
      rightTarget: rightFormat === 'float32' && leftFormat !== 'float32' ? leftFormat : undefined
    };
  });
  for (const source of [left, right]) {
    /** Fallback source row offset for batches without explicit provenance. */
    let offset = 0;
    for (const batch of source.batches) {
      /** Original source row ID at the start of this batch. */
      const first = batch.sourceInfo?.sourceRowIndexOffset ?? offset;
      if (
        !Number.isSafeInteger(first) ||
        first < 0 ||
        first + Math.max(0, batch.numRows - 1) > MAXIMUM_UINT32
      )
        throw new Error('GPU join pair source rows must fit uint32');
      offset += batch.numRows;
    }
  }

  /** Each segment stages one validity word and one original ID alongside the key. */
  const maximumIndexRows = Math.floor(
    Math.min(graph.device.limits.maxBufferSize, graph.device.limits.maxStorageBufferBindingSize) /
      (4 * (keys.length + 2))
  );
  /** Caller-provided row bound before device limits are applied. */
  const configuredIndexRows = options.maxIndexRows ?? maximumIndexRows;
  if (!Number.isSafeInteger(configuredIndexRows) || configuredIndexRows < 1)
    throw new Error('GPU join index segment size must be a positive integer');
  /** Effective number of staged tuples in one index binding. */
  const indexRows = Math.min(maximumIndexRows, configuredIndexRows);
  /** Indexes large or explicitly indexed right inputs instead of scanning raw tiles. */
  const indexRight =
    right.numRows > 0 &&
    (options.strategy === 'indexed' ||
      (options.strategy !== 'tiled' && right.numRows > RIGHT_TILE_SIZE));

  /** Lease only the key columns used by this compiled graph. */
  const retained: {destroy(): void}[] = [];
  /** Each independently allocated vector is tracked immediately for error cleanup. */
  const outputs: GPUVector<'uint32'>[] = [];
  const destroy = () => {
    for (const vector of outputs.splice(0)) vector.destroy();
    for (const source of retained.splice(0)) source.destroy();
  };
  try {
    /** Borrowed projection that keeps the left key buffers alive. */
    const leftSource = left.select([
      ...new Set([...keys.map(key => key.left), ...(leftSelection ? [leftSelection] : [])])
    ]);
    retained.push(leftSource);
    /** Borrowed projection that keeps the right key buffers alive. */
    const rightSource = right.select([
      ...new Set([...keys.map(key => key.right), ...(rightSelection ? [rightSelection] : [])])
    ]);
    retained.push(rightSource);
    /** Dense outputs sized by capacity plus fixed-size diagnostics. */
    const [leftRows, rightRows, rightValidity, counts] = (
      [
        ['left', capacity],
        ['right', capacity],
        ['right-validity', capacity],
        ['counts', countWords]
      ] as const
    ).map(([name, length]) => {
      /** Owned output allocated and tracked before its graph import. */
      const vector = createGPUAnalyticsOutputVector(
        graph.device,
        id + '-' + name,
        'uint32',
        length
      );
      outputs.push(vector);
      return graph.importGPUVector(id + '-' + name, vector).data[0];
    });
    /** Packed tuples in left input batch order. */
    const leftBatches = prepareBatches(
      graph,
      id + '-left',
      leftSource,
      keys.map(key => key.left),
      domains.map(({mixedInteger}) => mixedInteger),
      domains.map(({leftTarget}) => leftTarget),
      leftSelection
    );
    /** Packed tuples in right input batch order. */
    const rightBatches = prepareBatches(
      graph,
      id + '-right',
      rightSource,
      keys.map(key => key.right),
      domains.map(({mixedInteger}) => mixedInteger),
      domains.map(({rightTarget}) => rightTarget),
      rightSelection
    );
    /** Build right-side segments in source order and share them across every left probe batch. */
    const indexes = indexRight
      ? buildIndexSegments(graph, rightBatches, keys.length, indexRows, id)
      : [];
    addGPUAnalyticsWordPass(
      graph,
      id + '-reset',
      1,
      {counts: {view: counts, access: 'write'}},
      `counts[0] = 0u; counts[1] = 0u; counts[2] = 0u;${wideCounts ? ' counts[3] = 0u;' : ''}`
    );
    for (const [batchIndex, batch] of leftBatches.entries()) {
      addBatchJoin(
        graph,
        id + '-' + batchIndex,
        batch,
        rightBatches,
        keys.length,
        type,
        capacity,
        {leftRows, rightRows, rightValidity, counts},
        indexes,
        wideCounts
      );
    }
    const [leftRowIndices, rightRowIndices, rightIdValidity, pairCounts] = outputs;
    return {
      result: {
        leftRowIndices,
        rightRowIndices,
        rightValidity: rightIdValidity,
        counts: pairCounts,
        rowCounts: getGPUJoinPairRowCounts(graph, counts, capacity),
        strategy: indexes.length ? 'indexed' : 'tiled'
      },
      destroy
    };
  } catch (error) {
    destroy();
    throw error;
  }
}

/** Maps the packed join diagnostics to named views without allocating a new buffer. @internal */
export function getGPUJoinPairRowCounts(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  counts: GraphDataView<'uint32'>,
  capacity: number
): GPUDataFrameBoundedRowCounts {
  return {
    capacity,
    requiredLow: getGPUDataFrameCountWord(graph, counts, 0),
    published: getGPUDataFrameCountWord(graph, counts, 1),
    overflow: getGPUDataFrameCountWord(graph, counts, 2),
    ...(counts.length === 4 ? {requiredHigh: getGPUDataFrameCountWord(graph, counts, 3)} : {})
  };
}

/** Groups ordered right tuples into independently bindable indexes. */
function buildIndexSegments(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  batches: readonly GPUJoinPairBatch[],
  keyCount: number,
  maximumRows: number,
  id: string
): GPUJoinPairIndex[] {
  /** Completed indexes in original right source order. */
  const indexes: GPUJoinPairIndex[] = [];
  /** Borrowed tuple spans waiting to be staged in the next index. */
  let segment: GPUJoinPairBatch[] = [];
  /** Number of tuples already assigned to the open segment. */
  let rows = 0;
  for (const batch of batches) {
    for (let offset = 0; offset < batch.length; ) {
      /** Span ends at either the source-batch or index-segment boundary. */
      const length = Math.min(batch.length - offset, maximumRows - rows);
      segment.push({keys: batch.keys, first: batch.first + offset, offset, length});
      offset += length;
      rows += length;
      if (rows === maximumRows) {
        indexes.push(
          buildGPUJoinPairIndex(graph, segment, keyCount, id + '-index-' + indexes.length)
        );
        segment = [];
        rows = 0;
      }
    }
  }
  if (rows)
    indexes.push(buildGPUJoinPairIndex(graph, segment, keyCount, id + '-index-' + indexes.length));
  return indexes;
}

/** Packs one tuple per source row, preserving batches and original row offsets. */
function prepareBatches<Source extends GPUTypeMap>(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  source: GPUDataFrame<Source>,
  names: readonly (keyof Source & string)[],
  mixed: readonly boolean[],
  integerTargets: readonly ('sint32' | 'uint32' | undefined)[],
  selectionColumn?: keyof Source & string
): GPUJoinPairBatch[] {
  /** Words per tuple, including the initial eligibility word. */
  const stride = names.length + 1;
  /** Graph views of the source values and any null masks. */
  const columns = names.map((name, index) => ({
    vector: source.numRows
      ? graph.importGPUVector(id + '-column-' + index, source.table.gpuVectors[name])
      : undefined,
    validity: source.validity[name]
      ? graph.importGPUVector(id + '-validity-' + index, source.validity[name]!)
      : undefined
  }));
  /** A packed composite tuple can exceed a binding before any individual input column does. */
  const maximumRows = Math.floor(
    Math.min(graph.device.limits.maxBufferSize, graph.device.limits.maxStorageBufferBindingSize) /
      (stride * 4)
  );
  /** Optional publication mask supplied by a bounded upstream stage. */
  const selection =
    selectionColumn && source.numRows
      ? graph.importGPUVector(id + '-selection', source.table.gpuVectors[selectionColumn])
      : undefined;
  /** Prepared nonempty batches in source order. */
  const batches: GPUJoinPairBatch[] = [];
  /** Fallback source row offset for batches without explicit provenance. */
  let offset = 0;
  for (const [batchIndex, batch] of source.batches.entries()) {
    /** Original source row ID at the start of this batch. */
    const first = batch.sourceInfo?.sourceRowIndexOffset ?? offset;
    offset += batch.numRows;
    if (!batch.numRows) continue;
    for (let start = 0; start < batch.numRows; start += maximumRows) {
      /** Stable graph prefix for this source batch. */
      const batchId = id + '-' + batchIndex + '-' + start;
      /** Length of packed storage for this part of the original source batch. */
      const length = Math.min(batch.numRows - start, maximumRows);
      /** Source-aligned tuple storage shared by its component passes. */
      const packed = createTransientView(graph, batchId, 'uint32', stride * length);
      for (const [keyIndex, column] of columns.entries()) {
        /** The packed source key component for this batch. */
        const values = column.vector!.data[batchIndex];
        /** Explicit validity for a nullable key component. */
        const validity = column.validity?.data[batchIndex];
        /** Float32 normalizes signed zero and excludes NaN keys. */
        const floating = values.format === 'float32';
        /** Mixed float keys only match representable integral values exactly. */
        const integerTarget = integerTargets[keyIndex];
        /** Reads publication state once, while packing the first key component. */
        const mask = keyIndex === 0 ? selection?.data[batchIndex] : undefined;
        addGPUAnalyticsWordPass(
          graph,
          batchId + '-key-' + keyIndex,
          length,
          {
            values: {view: values, access: 'read'},
            packed: {view: packed, access: keyIndex ? 'read-write' : 'write'},
            ...(validity ? {validity: {view: validity, access: 'read' as const}} : {}),
            ...(mask ? {mask: {view: mask, access: 'read' as const}} : {})
          },
          `
let row = index * ${stride}u;
let sourceRow = ${start}u + index;
let rawKey = values[${getViewElementOffset(values)}u + sourceRow];
${integerTarget ? makeGPUFloatJoinKeySource(integerTarget) : 'let key = rawKey;'}
let valid = ${validity ? `validity[${getViewElementOffset(validity)}u + sourceRow] != 0u` : 'true'};
${floating && !integerTarget ? 'let magnitude = key & 0x7fffffffu;' : ''}
packed[row + ${keyIndex + 1}u] = ${floating && !integerTarget ? 'select(key, 0u, magnitude == 0u)' : 'key'};
${keyIndex ? 'if (packed[row] == 2u) { return; }' : ''}
${mask ? `if (mask[${getViewElementOffset(mask)}u + sourceRow] == 0u) { packed[row] = 2u; return; }` : ''}
packed[row] = select(0u, 1u, valid${keyIndex ? ' && packed[row] != 0u' : ''}${integerTarget ? ' && fits' : floating ? ' && magnitude <= 0x7f800000u' : ''}${mixed[keyIndex] ? ' && key <= 0x7fffffffu' : ''});
`
        );
      }
      batches.push({keys: packed, length, first: first + start});
    }
  }
  return batches;
}

/** Counts, scans, and scatters one left batch into its globally bounded output range. */
function addBatchJoin(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  left: GPUJoinPairBatch,
  rightBatches: readonly GPUJoinPairBatch[],
  keyCount: number,
  type: GPUDataFrameJoinType,
  capacity: number,
  output: Record<'leftRows' | 'rightRows' | 'rightValidity' | 'counts', GraphDataView<'uint32'>>,
  indexes: readonly GPUJoinPairIndex[],
  wideCounts: boolean
): void {
  /** Exact candidate matches per left source row. */
  const counts = createTransientView(graph, id + '-match-counts', 'uint32', left.length);
  /** Exclusive prefix of published lengths for the current left batch. */
  const offsets = createTransientView(graph, id + '-offsets', 'uint32', left.length);
  /** Global offset of this left batch, captured before updating the summary. */
  const base = createTransientView(graph, id + '-base', 'uint32', 1);
  /** Candidate counts updated by right-side tiles in order. */
  const matchCounts = {view: counts, access: 'read-write'} as const;
  addGPUAnalyticsWordPass(
    graph,
    id + '-reset',
    left.length,
    {matches: {view: counts, access: 'write'}},
    'matches[index] = 0u;'
  );

  /** Words per tuple, including the initial eligibility word. */
  const stride = keyCount + 1;
  /** Full component-wise equality, with no hash collision shortcuts. */
  const comparisons = Array.from(
    {length: keyCount},
    (_, index) => `leftKeys[leftRow + ${index + 1}u] == rightKeys[rightRow + ${index + 1}u]`
  ).join(' && ');
  /** Semi and anti joins only need the first match. */
  const existence = type === 'semi' || type === 'anti';
  /** Indexed segments and tiles both preserve the order of original right rows. */
  const candidates = indexes.length
    ? indexes.map((index, position) =>
        makeJoinCandidates(
          {keys: index.tuples, length: index.length, first: 0},
          keyCount,
          id + '-indexed-' + position,
          0,
          index.length,
          index
        )
      )
    : rightBatches.flatMap((batch, batchIndex) =>
        Array.from({length: Math.ceil(batch.length / RIGHT_TILE_SIZE)}, (_, tileIndex) => {
          /** First tuple represented by the raw candidate tile. */
          const start = tileIndex * RIGHT_TILE_SIZE;
          return makeJoinCandidates(
            batch,
            keyCount,
            id + '-right-' + batchIndex + '-' + tileIndex,
            start,
            Math.min(start + RIGHT_TILE_SIZE, batch.length)
          );
        })
      );

  for (const tile of candidates) {
    addGPUAnalyticsWordPass(
      graph,
      tile.id + '-count',
      left.length,
      {
        leftKeys: {view: left.keys, access: 'read'},
        rightKeys: {view: tile.batch.keys, access: 'read'},
        matches: matchCounts,
        ...tile.bindings
      },
      `
let leftRow = index * ${stride}u;
if (leftKeys[leftRow] != 1u${existence ? ' || matches[index] != 0u' : ''}) { return; }
var count = 0u;
${tile.probe}
for (var candidate = ${tile.start}; candidate < ${tile.end}; candidate++) {
  let rightRow = ${tile.rowAddress};
  if (rightKeys[rightRow] == 1u && ${comparisons}) {
    count += 1u;
    ${existence ? 'break;' : ''}
  }
}
matches[index] += count;
`
    );
  }

  /** Number of positions contributed by one left row under the join mode. */
  const emitted =
    type === 'inner'
      ? 'matches[index]'
      : type === 'left'
        ? 'max(1u, matches[index])'
        : type === 'semi'
          ? 'select(0u, 1u, matches[index] != 0u)'
          : 'select(0u, 1u, matches[index] == 0u)';
  /** Per-row lengths scanned into stable publication offsets. */
  const lengths =
    type === 'inner'
      ? counts
      : createTransientView(graph, id + '-output-lengths', 'uint32', left.length);
  if (type !== 'inner') {
    addGPUAnalyticsWordPass(
      graph,
      id + '-lengths',
      left.length,
      {
        matches: {view: counts, access: 'read'},
        lengths: {view: lengths, access: 'write'},
        keys: {view: left.keys, access: 'read'}
      },
      `lengths[index] = select(${emitted}, 0u, keys[index * ${stride}u] == 2u);`
    );
  }
  /** The fast path uses the existing 32-bit exclusive scan. */
  if (wideCounts) {
    addWideJoinOffsets(graph, id, lengths, offsets, base, output.counts, capacity);
  } else {
    graph.add(new GPUScan({id: id + '-scan', input: lengths, output: offsets}));
    addGPUAnalyticsWordPass(
      graph,
      id + '-totals',
      1,
      {
        offsets: {view: offsets, access: 'read'},
        lengths: {view: lengths, access: 'read'},
        base: {view: base, access: 'write'},
        counts: {view: output.counts, access: 'read-write'}
      },
      `
let last = ${left.length - 1}u;
base[0] = counts[1];
counts[0] += offsets[last] + lengths[last];
counts[1] = min(counts[0], ${capacity}u);
counts[2] = select(0u, 1u, counts[0] > ${capacity}u);
`
    );
  }
  if (!capacity) return;

  /** Dense output ranges shared by all left batches and tiles. */
  const destinations = {
    leftRows: {view: output.leftRows, access: 'write'},
    rightRows: {view: output.rightRows, access: 'write'},
    rightValidity: {view: output.rightValidity, access: 'write'}
  } as const;

  if (type !== 'inner') {
    addGPUAnalyticsWordPass(
      graph,
      id + '-emit-unpaired',
      left.length,
      {
        ...destinations,
        base: {view: base, access: 'read'},
        offsets: {view: offsets, access: 'read'},
        matches: {view: counts, access: 'read'},
        keys: {view: left.keys, access: 'read'}
      },
      `
let position = base[0] + min(offsets[index], ${capacity}u - base[0]);
if (position < ${capacity}u && keys[index * ${stride}u] != 2u && matches[index] ${type === 'semi' ? '!=' : '=='} 0u) {
  leftRows[position] = ${left.first}u + index;
  rightRows[position] = 0xffffffffu;
  rightValidity[position] = 0u;
}
`
    );
  }
  if (existence || !candidates.length) return;

  /** Capped absolute destinations advanced in right-tile order. */
  const cursors = createTransientView(graph, id + '-cursors', 'uint32', left.length);
  addGPUAnalyticsWordPass(
    graph,
    id + '-start-cursors',
    left.length,
    {
      cursors: {view: cursors, access: 'write'},
      base: {view: base, access: 'read'},
      offsets: {view: offsets, access: 'read'}
    },
    `cursors[index] = base[0] + min(offsets[index], ${capacity}u - base[0]);`
  );
  for (const tile of candidates) {
    addGPUAnalyticsWordPass(
      graph,
      tile.id + '-scatter',
      left.length,
      {
        ...destinations,
        leftKeys: {view: left.keys, access: 'read'},
        rightKeys: {view: tile.batch.keys, access: 'read'},
        cursors: {view: cursors, access: 'read-write'},
        ...tile.bindings
      },
      `
let leftRow = index * ${stride}u;
var position = cursors[index];
if (leftKeys[leftRow] != 1u || position >= ${capacity}u) { return; }
${tile.probe}
for (var candidate = ${tile.start}; candidate < ${tile.end} && position < ${capacity}u; candidate++) {
  let rightRow = ${tile.rowAddress};
  if (rightKeys[rightRow] == 1u && ${comparisons}) {
    leftRows[position] = ${left.first}u + index;
    rightRows[position] = ${tile.rightRow};
    rightValidity[position] = 1u;
    position += 1u;
  }
}
cursors[index] = position;
`
    );
  }
}

/** Supplies common probe expressions for an indexed segment or a raw tile. */
function makeJoinCandidates(
  batch: GPUJoinPairBatch,
  keyCount: number,
  id: string,
  start: number,
  end: number,
  index?: GPUJoinPairIndex
) {
  const stride = keyCount + 1;
  /** Indexed candidate reads shared by both count and scatter passes. */
  const bindings: Record<string, {view: GraphDataView<'uint32'>; access: 'read'}> = index
    ? {
        candidateHashes: {view: index.hashes, access: 'read'},
        candidateOrdinals: {view: index.ordinals, access: 'read'}
      }
    : {};
  return {
    batch,
    id,
    bindings,
    probe: index ? makeGPUJoinPairProbeSource(keyCount, index.length) : '',
    start: index ? 'candidateStart' : start + 'u',
    end: index ? 'candidateEnd' : end + 'u',
    rowAddress: index ? `candidateOrdinals[candidate] * ${stride + 1}u` : `candidate * ${stride}u`,
    rightRow: index ? `rightKeys[rightRow + ${stride}u]` : `${batch.first}u + candidate`
  };
}

/** Counts exact 64-bit cardinality while keeping all published offsets within capacity. */
function addWideJoinOffsets(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  lengths: GraphDataView<'uint32'>,
  offsets: GraphDataView<'uint32'>,
  base: GraphDataView<'uint32'>,
  counts: GraphDataView<'uint32'>,
  capacity: number
): void {
  /** Inclusive low-word prefix within the current left batch. */
  const prefixLow = createTransientView(graph, id + '-prefix-low', 'uint32', lengths.length);
  /** Inclusive carry-word prefix within the current left batch. */
  const prefixHigh = createTransientView(graph, id + '-prefix-high', 'uint32', lengths.length);
  /** Each individual left-row match count fits in the low word. */
  const zeros = createTransientView(graph, id + '-zero-high', 'uint32', lengths.length);
  addGPUAnalyticsWordPass(
    graph,
    id + '-zero-high',
    lengths.length,
    {
      zeros: {view: zeros, access: 'write'}
    },
    'zeros[index] = 0u;'
  );
  graph.add(
    new GPUScanUint64({
      id: id + '-wide-scan',
      inputLow: lengths,
      inputHigh: zeros,
      outputLow: prefixLow,
      outputHigh: prefixHigh
    })
  );
  addGPUAnalyticsWordPass(
    graph,
    id + '-capped-offsets',
    lengths.length,
    {
      prefixLow: {view: prefixLow, access: 'read'},
      prefixHigh: {view: prefixHigh, access: 'read'},
      offsets: {view: offsets, access: 'write'}
    },
    `
if (index == 0u) {
  offsets[index] = 0u;
} else {
  offsets[index] = select(min(prefixLow[index - 1u], ${capacity}u), ${capacity}u, prefixHigh[index - 1u] != 0u);
}
`
  );
  addGPUAnalyticsWordPass(
    graph,
    id + '-wide-totals',
    1,
    {
      prefixLow: {view: prefixLow, access: 'read'},
      prefixHigh: {view: prefixHigh, access: 'read'},
      base: {view: base, access: 'write'},
      counts: {view: counts, access: 'read-write'}
    },
    `
let last = ${lengths.length - 1}u;
base[0] = counts[1];
let low = counts[0] + prefixLow[last];
let high = counts[3] + prefixHigh[last] + select(0u, 1u, low < counts[0]);
counts[0] = low;
counts[1] = select(min(low, ${capacity}u), ${capacity}u, high != 0u);
counts[2] = select(0u, 1u, high != 0u || low > ${capacity}u);
counts[3] = high;
`
  );
}
