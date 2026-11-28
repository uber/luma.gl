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
  addGPUAnalyticsComputePass,
  createGPUAnalyticsOutputVector,
  getGPUAnalyticsInvocationIndexSource,
  LU_ANALYTICS_WORKGROUP_SIZE,
  validateGPUAnalyticsOutputLength,
  validateGPUAnalyticsSource
} from './gpu-analytics-compiler-utils';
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
    outputs: readonly GPUVector<'uint32'>[]
  ) {
    this.graph = graph;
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

/** Read/write declaration for one kernel binding. */
type JoinBinding = Readonly<{view: GraphDataView; access: 'read' | 'write' | 'read-write'}>;
/** A canonical packed key tuple and original batch identity. */
type JoinBatch = Readonly<{keys: GraphDataView<'uint32'>; length: number; first: number}>;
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
  const mixed = keys.map(key => {
    /** Physical format of the left key component. */
    const leftFormat = left.schema.fields.find(field => field.name === key.left)?.format;
    /** Physical format of the right key component. */
    const rightFormat = right.schema.fields.find(field => field.name === key.right)?.format;
    if (
      (leftFormat !== 'uint32' && leftFormat !== 'sint32' && leftFormat !== 'float32') ||
      (leftFormat !== rightFormat &&
        !(
          (leftFormat === 'uint32' && rightFormat === 'sint32') ||
          (leftFormat === 'sint32' && rightFormat === 'uint32')
        ))
    )
      throw new Error('GPU join pairs requires compatible packed 32-bit scalar keys');
    assertCompatibleGPUDataFrameJoinDictionaries(
      left.dictionaries[key.left],
      right.dictionaries[key.right]
    );
    return leftFormat !== rightFormat;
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
      mixed
    );
    /** Packed tuples in right input batch order. */
    const rightBatches = prepareBatches(
      graph,
      'join-pairs-right',
      rightSource,
      keys.map(key => key.right),
      mixed
    );
    addPairPass(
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
        {leftRows, rightRows, rightValidity, counts}
      );
    }
    return new CompiledGPUDataFrameJoinPairs(graph.compile(), retained, outputs);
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
  mixed: readonly boolean[]
): JoinBatch[] {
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
  const batches: JoinBatch[] = [];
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
      addPairPass(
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
let key = values[${getViewElementOffset(values)}u + index];
let valid = ${validity ? `validity[${getViewElementOffset(validity)}u + index] != 0u` : 'true'};
${floating ? 'let magnitude = key & 0x7fffffffu;' : ''}
packed[row + ${keyIndex + 1}u] = ${floating ? 'select(key, 0u, magnitude == 0u)' : 'key'};
packed[row] = select(0u, 1u, valid${keyIndex ? ' && packed[row] != 0u' : ''}${floating ? ' && magnitude <= 0x7f800000u' : ''}${mixed[keyIndex] ? ' && key <= 0x7fffffffu' : ''});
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
  left: JoinBatch,
  rightBatches: readonly JoinBatch[],
  keyCount: number,
  type: GPUDataFrameJoinType,
  capacity: number,
  output: Record<'leftRows' | 'rightRows' | 'rightValidity' | 'counts', GraphDataView<'uint32'>>
): void {
  /** Exact candidate matches per left source row. */
  const counts = createTransientView(graph, id + '-match-counts', 'uint32', left.length);
  /** Exclusive prefix of published lengths for the current left batch. */
  const offsets = createTransientView(graph, id + '-offsets', 'uint32', left.length);
  /** Global offset of this left batch, captured before updating the summary. */
  const base = createTransientView(graph, id + '-base', 'uint32', 1);
  /** Candidate counts updated by right-side tiles in order. */
  const matchCounts = {view: counts, access: 'read-write'} as const;
  addPairPass(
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
  /** Right candidate tiles in batch and row order. */
  const tiles = rightBatches.flatMap((batch, batchIndex) => {
    return Array.from({length: Math.ceil(batch.length / RIGHT_TILE_SIZE)}, (_, tileIndex) => {
      /** First candidate in this tile. */
      const start = tileIndex * RIGHT_TILE_SIZE;
      /** Exclusive end of this tile. */
      const end = Math.min(start + RIGHT_TILE_SIZE, batch.length);
      return {batch, id: id + '-right-' + batchIndex + '-' + tileIndex, start, end};
    });
  });

  for (const tile of tiles) {
    addPairPass(
      graph,
      tile.id + '-count',
      left.length,
      {
        leftKeys: {view: left.keys, access: 'read'},
        rightKeys: {view: tile.batch.keys, access: 'read'},
        matches: matchCounts
      },
      `
let leftRow = index * ${stride}u;
if (leftKeys[leftRow] == 0u${existence ? ' || matches[index] != 0u' : ''}) { return; }
var count = 0u;
for (var candidate = ${tile.start}u; candidate < ${tile.end}u; candidate++) {
  let rightRow = candidate * ${stride}u;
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
    addPairPass(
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
  addPairPass(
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
    addPairPass(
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
  addPairPass(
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
    addPairPass(
      graph,
      tile.id + '-scatter',
      left.length,
      {
        ...destinations,
        leftKeys: {view: left.keys, access: 'read'},
        rightKeys: {view: tile.batch.keys, access: 'read'},
        cursors: {view: cursors, access: 'read-write'}
      },
      `
let leftRow = index * ${stride}u;
var position = cursors[index];
if (leftKeys[leftRow] == 0u || position >= ${capacity}u) { return; }
for (var candidate = ${tile.start}u; candidate < ${tile.end}u && position < ${capacity}u; candidate++) {
  let rightRow = candidate * ${stride}u;
  if (rightKeys[rightRow] != 0u && ${comparisons}) {
    leftRows[position] = ${left.first}u + index;
    rightRows[position] = ${tile.batch.first}u + candidate;
    rightValidity[position] = 1u;
    position += 1u;
  }
}
cursors[index] = position;
`
    );
  }
}

/** Adds one bounds-checked join kernel with resource uses derived from its bindings. */
function addPairPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  length: number,
  bindings: Readonly<Record<string, JoinBinding>>,
  body: string
): void {
  /** Binding order shared by the WGSL declarations and the graph. */
  const entries = Object.entries(bindings);
  /** Storage declarations matching each graph resource access. */
  const declarations = entries
    .map(
      ([name, binding], index) =>
        `@group(0) @binding(${index}) var<storage, ${binding.access === 'read' ? 'read' : 'read_write'}> ${name}: array<u32>;`
    )
    .join('\n');
  addGPUAnalyticsComputePass(graph, {
    id,
    length,
    source: `${declarations}
@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, length)}
  if (index >= ${length}u) { return; }
  ${body}
}`,
    bindings: Object.fromEntries(entries.map(([name, binding]) => [name, binding.view])),
    resources: entries.map(([, binding]) => ({
      buffer: binding.view,
      usage:
        binding.access === 'read'
          ? 'storage-read'
          : binding.access === 'write'
            ? 'storage-write'
            : 'storage-read-write'
    }))
  });
}
