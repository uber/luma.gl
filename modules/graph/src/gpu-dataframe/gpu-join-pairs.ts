// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import type {CommandEncoder} from '@luma.gl/core';
import type {GPUVector} from '@luma.gl/graph/gpu-data';
import {
  GPUScan,
  createTransientView,
  getViewElementOffset,
  type CompiledGPUCommandGraph,
  type GPUCommandGraph,
  type GraphDataView
} from '@luma.gl/graph/gpu-core';
import type {GPUTypeMap} from '@luma.gl/graph/gpu-tables';
import type {GPUDataFrame} from './gpu-data-frame';
import {
  assertCompatibleGPUDataFrameJoinDictionaries,
  type GPUDataFrameJoinType
} from './gpu-join-query';
import {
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
  /** Right candidate strategy. Auto indexes larger right inputs that fit one binding. */
  strategy?: 'auto' | 'tiled' | 'indexed';
  /** Join semantics. Defaults to inner. */
  type?: GPUDataFrameJoinType;
}>;

/** Reusable join graph and its GPU-resident row-pair output vectors. */
export class CompiledGPUDataFrameJoinPairs {
  /** Left source row IDs in left-batch and row order. */
  readonly leftRowIndices: GPUVector<'uint32'>;
  /** Right source row IDs in right-batch and row order within each left row. */
  readonly rightRowIndices: GPUVector<'uint32'>;
  /** Right ID validity, independent of the bit pattern used for missing IDs. */
  readonly rightValidity: GPUVector<'uint32'>;
  /** Three uint32 words containing required count, published count, and 0/1 overflow. */
  readonly counts: GPUVector<'uint32'>;
  /** Candidate strategy chosen for this compilation. */
  readonly strategy: 'tiled' | 'indexed';
  /** Owns the transient join graph. */
  private readonly graph: CompiledGPUCommandGraph<GPUDataFrameQueryParameters>;
  /** Retains key buffers across application-side source destruction. */
  private readonly retained: readonly {destroy(): void}[];
  /** Makes destruction idempotent. */
  private destroyed = false;

  /** @internal */
  constructor(
    graph: CompiledGPUCommandGraph<GPUDataFrameQueryParameters>,
    retained: readonly {destroy(): void}[],
    outputs: readonly GPUVector<'uint32'>[],
    strategy: 'tiled' | 'indexed'
  ) {
    this.graph = graph;
    this.strategy = strategy;
    this.retained = retained;
    [this.leftRowIndices, this.rightRowIndices, this.rightValidity, this.counts] = outputs;
  }

  /** Encodes a fresh join into an application-owned encoder. */
  encode(encoder: CommandEncoder) {
    if (this.destroyed) throw new Error('Compiled GPUDataFrame join pairs has been destroyed');
    return this.graph.encode(encoder, {parameters: {}});
  }

  /** Releases outputs, temporary storage, and retained inputs. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.graph.destroy();
    this.leftRowIndices.destroy();
    this.rightRowIndices.destroy();
    this.rightValidity.destroy();
    this.counts.destroy();
    for (const source of this.retained) source.destroy();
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
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>
): CompiledGPUDataFrameJoinPairs {
  /** Validated operation selects whether to emit every match or one existence result. */
  const type = options.type ?? 'inner';
  /** The output allocation never exceeds this number of pairs. */
  const {capacity, keys} = options;
  if (!['inner', 'left', 'semi', 'anti'].includes(type))
    throw new Error('Unsupported GPU join type');
  if (!Number.isSafeInteger(capacity) || capacity < 0 || capacity > MAXIMUM_UINT32)
    throw new Error('GPU join pair capacity must fit uint32');
  if (!keys.length || keys.length > 4) throw new Error('GPU join pairs requires one to four keys');
  /** Guard prefix sums against overflow before allocating or scheduling any work. */
  const maximumPairs =
    left.numRows * (type === 'semi' || type === 'anti' ? 1 : Math.max(1, right.numRows));
  if (maximumPairs > MAXIMUM_UINT32)
    throw new Error('GPU join pair count upper bound exceeds uint32');
  validateGPUAnalyticsOutputLength(graph, Math.max(capacity, 3));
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
      if (batch.numRows) validateGPUAnalyticsOutputLength(graph, batch.numRows * (keys.length + 1));
      offset += batch.numRows;
    }
  }

  /** One staged indexed tuple includes the validity and original row-ID words. */
  const stagedWords = right.numRows * (keys.length + 2);
  /** The contiguous index must fit both buffer size and storage binding limits. */
  const indexFits =
    stagedWords * 4 <=
    Math.min(graph.device.limits.maxBufferSize, graph.device.limits.maxStorageBufferBindingSize);
  if (options.strategy === 'indexed' && !indexFits)
    throw new Error('GPU join pair index exceeds the GPU storage binding limit');
  /** Auto retains the tiled path for small or oversize builds. */
  const indexRight =
    right.numRows > 0 &&
    indexFits &&
    (options.strategy === 'indexed' ||
      (options.strategy !== 'tiled' && right.numRows > RIGHT_TILE_SIZE));

  /** Lease only the key columns used by this compiled graph. */
  const retained: {destroy(): void}[] = [];
  /** Each independently allocated vector is tracked immediately for error cleanup. */
  const outputs: GPUVector<'uint32'>[] = [];
  try {
    /** Borrowed projection that keeps the left key buffers alive. */
    const leftSource = left.select([...new Set(keys.map(key => key.left))]);
    retained.push(leftSource);
    /** Borrowed projection that keeps the right key buffers alive. */
    const rightSource = right.select([...new Set(keys.map(key => key.right))]);
    retained.push(rightSource);
    /** Dense outputs sized by capacity plus fixed-size diagnostics. */
    const [leftRows, rightRows, rightValidity, counts] = (
      [
        ['left', capacity],
        ['right', capacity],
        ['right-validity', capacity],
        ['counts', 3]
      ] as const
    ).map(([name, length]) => {
      /** Owned output allocated and tracked before its graph import. */
      const vector = createGPUAnalyticsOutputVector(
        graph.device,
        'join-pairs-' + name,
        'uint32',
        length
      );
      outputs.push(vector);
      return graph.importGPUVector('join-pairs-' + name, vector).data[0];
    });
    /** Packed tuples in left input batch order. */
    const leftBatches = prepareBatches(
      graph,
      'join-pairs-left',
      leftSource,
      keys.map(key => key.left),
      domains.map(({mixedInteger}) => mixedInteger),
      domains.map(({leftTarget}) => leftTarget)
    );
    /** Packed tuples in right input batch order. */
    const rightBatches = prepareBatches(
      graph,
      'join-pairs-right',
      rightSource,
      keys.map(key => key.right),
      domains.map(({mixedInteger}) => mixedInteger),
      domains.map(({rightTarget}) => rightTarget)
    );
    /** Build one shared right-side index for all left probe batches. */
    const index = indexRight ? buildGPUJoinPairIndex(graph, rightBatches, keys.length) : undefined;
    addGPUAnalyticsWordPass(
      graph,
      'join-pairs-reset',
      1,
      {counts: {view: counts, access: 'write'}},
      'counts[0] = 0u; counts[1] = 0u; counts[2] = 0u;'
    );
    for (const [batchIndex, batch] of leftBatches.entries()) {
      addBatchJoin(
        graph,
        'join-pairs-' + batchIndex,
        batch,
        rightBatches,
        keys.length,
        type,
        capacity,
        {leftRows, rightRows, rightValidity, counts},
        index
      );
    }
    return new CompiledGPUDataFrameJoinPairs(
      graph.compile(),
      retained,
      outputs,
      index ? 'indexed' : 'tiled'
    );
  } catch (error) {
    for (const vector of outputs) vector.destroy();
    for (const source of retained) source.destroy();
    throw error;
  }
}

/** Packs one tuple per source row, preserving batches and original row offsets. */
function prepareBatches<Source extends GPUTypeMap>(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  source: GPUDataFrame<Source>,
  names: readonly (keyof Source & string)[],
  mixed: readonly boolean[],
  integerTargets: readonly ('sint32' | 'uint32' | undefined)[]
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
  /** Prepared nonempty batches in source order. */
  const batches: GPUJoinPairBatch[] = [];
  /** Fallback source row offset for batches without explicit provenance. */
  let offset = 0;
  for (const [batchIndex, batch] of source.batches.entries()) {
    /** Original source row ID at the start of this batch. */
    const first = batch.sourceInfo?.sourceRowIndexOffset ?? offset;
    offset += batch.numRows;
    if (!batch.numRows) continue;
    /** Stable graph prefix for this source batch. */
    const batchId = id + '-' + batchIndex;
    /** Source-aligned tuple storage shared by its component passes. */
    const packed = createTransientView(graph, batchId, 'uint32', stride * batch.numRows);
    for (const [keyIndex, column] of columns.entries()) {
      /** The packed source key component for this batch. */
      const values = column.vector!.data[batchIndex];
      /** Explicit validity for a nullable key component. */
      const validity = column.validity?.data[batchIndex];
      /** Float32 normalizes signed zero and excludes NaN keys. */
      const floating = values.format === 'float32';
      /** Mixed float keys only match representable integral values exactly. */
      const integerTarget = integerTargets[keyIndex];
      addGPUAnalyticsWordPass(
        graph,
        batchId + '-key-' + keyIndex,
        batch.numRows,
        {
          values: {view: values, access: 'read'},
          packed: {view: packed, access: keyIndex ? 'read-write' : 'write'},
          ...(validity ? {validity: {view: validity, access: 'read' as const}} : {})
        },
        `
let row = index * ${stride}u;
let rawKey = values[${getViewElementOffset(values)}u + index];
${integerTarget ? makeGPUFloatJoinKeySource(integerTarget) : 'let key = rawKey;'}
let valid = ${validity ? `validity[${getViewElementOffset(validity)}u + index] != 0u` : 'true'};
${floating && !integerTarget ? 'let magnitude = key & 0x7fffffffu;' : ''}
packed[row + ${keyIndex + 1}u] = ${floating && !integerTarget ? 'select(key, 0u, magnitude == 0u)' : 'key'};
packed[row] = select(0u, 1u, valid${keyIndex ? ' && packed[row] != 0u' : ''}${integerTarget ? ' && fits' : floating ? ' && magnitude <= 0x7f800000u' : ''}${mixed[keyIndex] ? ' && key <= 0x7fffffffu' : ''});
`
      );
    }
    batches.push({keys: packed, length: batch.numRows, first});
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
  index?: GPUJoinPairIndex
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
  /** Indexed probes share two read-only sidecars in both count and scatter passes. */
  const indexBindings: Record<string, {view: GraphDataView<'uint32'>; access: 'read'}> = index
    ? {
        candidateHashes: {view: index.hashes, access: 'read' as const},
        candidateOrdinals: {view: index.ordinals, access: 'read' as const}
      }
    : {};
  /** Indexed candidates use the sorted permutation; tiles preserve the original nested scan. */
  const tiles = index
    ? [
        {
          batch: {keys: index.tuples, length: index.length, first: 0},
          id: id + '-indexed',
          start: 0,
          end: index.length
        }
      ]
    : rightBatches.flatMap((batch, batchIndex) => {
        return Array.from({length: Math.ceil(batch.length / RIGHT_TILE_SIZE)}, (_, tileIndex) => {
          /** First candidate in this tile. */
          const start = tileIndex * RIGHT_TILE_SIZE;
          /** Exclusive end of this tile. */
          const end = Math.min(start + RIGHT_TILE_SIZE, batch.length);
          return {batch, id: id + '-right-' + batchIndex + '-' + tileIndex, start, end};
        });
      });
  /** Hash probing supplies candidate bounds before full tuple equality checks. */
  const probe = index ? makeGPUJoinPairProbeSource(keyCount, index.length) : '';
  /** Indexed storage retains each original right row ID as the final tuple word. */
  const rowAddress = index
    ? `candidateOrdinals[candidate] * ${stride + 1}u`
    : `candidate * ${stride}u`;

  for (const tile of tiles) {
    addGPUAnalyticsWordPass(
      graph,
      tile.id + '-count',
      left.length,
      {
        leftKeys: {view: left.keys, access: 'read'},
        rightKeys: {view: tile.batch.keys, access: 'read'},
        matches: matchCounts,
        ...indexBindings
      },
      `
let leftRow = index * ${stride}u;
if (leftKeys[leftRow] == 0u${existence ? ' || matches[index] != 0u' : ''}) { return; }
var count = 0u;
${probe}
for (var candidate = ${index ? 'candidateStart' : tile.start + 'u'}; candidate < ${index ? 'candidateEnd' : tile.end + 'u'}; candidate++) {
  let rightRow = ${rowAddress};
  if (rightKeys[rightRow] != 0u && ${comparisons}) {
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
        lengths: {view: lengths, access: 'write'}
      },
      `lengths[index] = ${emitted};`
    );
  }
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
base[0] = counts[0];
counts[0] += offsets[last] + lengths[last];
counts[1] = min(counts[0], ${capacity}u);
counts[2] = select(0u, 1u, counts[0] > ${capacity}u);
`
  );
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
        matches: {view: counts, access: 'read'}
      },
      `
let position = base[0] + offsets[index];
if (position < ${capacity}u && matches[index] ${type === 'semi' ? '!=' : '=='} 0u) {
  leftRows[position] = ${left.first}u + index;
  rightRows[position] = 0xffffffffu;
  rightValidity[position] = 0u;
}
`
    );
  }
  if (existence || !tiles.length) return;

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
    'cursors[index] = base[0] + offsets[index];'
  );
  for (const tile of tiles) {
    addGPUAnalyticsWordPass(
      graph,
      tile.id + '-scatter',
      left.length,
      {
        ...destinations,
        leftKeys: {view: left.keys, access: 'read'},
        rightKeys: {view: tile.batch.keys, access: 'read'},
        cursors: {view: cursors, access: 'read-write'},
        ...indexBindings
      },
      `
let leftRow = index * ${stride}u;
var position = cursors[index];
if (leftKeys[leftRow] == 0u || position >= ${capacity}u) { return; }
${probe}
for (var candidate = ${index ? 'candidateStart' : tile.start + 'u'}; candidate < ${index ? 'candidateEnd' : tile.end + 'u'} && position < ${capacity}u; candidate++) {
  let rightRow = ${rowAddress};
  if (rightKeys[rightRow] != 0u && ${comparisons}) {
    leftRows[position] = ${left.first}u + index;
    rightRows[position] = ${index ? `rightKeys[rightRow + ${stride}u]` : tile.batch.first + 'u + candidate'};
    rightValidity[position] = 1u;
    position += 1u;
  }
}
cursors[index] = position;
`
    );
  }
}
