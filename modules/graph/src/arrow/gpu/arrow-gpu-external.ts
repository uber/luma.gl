// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core';
import {GPUCommandGraph} from '../../gpu-core/gpu-command-graph';
import type {GPUVector} from '@luma.gl/graph/gpu-data';
import {takeArrowTableRows} from '@math.gl/core/arrow';
import {compareUTF8} from '@math.gl/core/utf8';
import {DataType, type Table, type TypeMap, type Vector} from 'apache-arrow';
import {GPUDataFrame} from '../../gpu-dataframe/gpu-data-frame';
import {GPU_SQL_TEXT_KEY} from '../../gpu-sql/gpu-sql-text-key-metadata';
import {
  planGPUDataFrameGlobalSort,
  type GPUGlobalSortKey
} from '../../gpu-dataframe/gpu-global-sort-compiler';
import {
  makeGPUAnalyticsTableFromArrowTable,
  type GPUAnalyticsTypeMapForArrow
} from './arrow-gpu-analytics-adapters';

/** A stored run of ascending or descending source row identities. */
export type ArrowGPUIndexRun = {
  /** Reads exactly the specified page of the stored uint32 row identities. */
  read(offset: number, length: number): Promise<Uint32Array>;
  /** Releases the run and any backing storage. */
  destroy(): void | Promise<void>;
};

/** Host spill boundary used between independent GPU sort submissions. */
export type ArrowGPUIndexSpill = {
  /** Stores a run and returns a pageable handle owned by the sort. */
  write(indices: Uint32Array): Promise<ArrowGPUIndexRun>;
};

/** Basic host-memory run storage. Supply an ArrowGPUIndexSpill to use a different backing store. */
export const arrowGPUInMemorySpill: ArrowGPUIndexSpill = {
  async write(indices) {
    return {
      async read(offset, length) {
        return indices.subarray(offset, offset + length);
      },
      destroy() {}
    };
  }
};

/** Statistics for one tile or run, sampled before its readback. */
export type ArrowGPUExternalSample = Readonly<{
  /** Input rows resident for the submission. */
  inputRows: number;
  /** Reserved row identities or pair slots in GPU output buffers. */
  capacity: number;
  /** Observed increase in luma.gl buffer bytes while the compiled work is live. */
  bufferBytes: number;
}>;

/** One lexicographic key of an external Arrow GPU sort. */
export type ArrowGPUExternalSortKey = {
  /** Packed numeric field or a lexically encoded UTF-8 key. */
  column: string;
  /** Direction of the finite/infinite valid key values. */
  direction?: 'ascending' | 'descending';
  /** Absolute null ordering. NaN sorts after valid numeric values and before null by default. */
  nulls?: 'first' | 'last';
};

/** Bounds resident sort input and sizes host spill reads and output chunks. */
export type ArrowGPUExternalSortOptions = {
  /** Sort keys in descending significance. */
  keys: readonly ArrowGPUExternalSortKey[];
  /** Maximum rows uploaded to the GPU for any sort run. */
  runRows: number;
  /** Maximum row identities read at once from each host run. Defaults to 1,024. */
  spillPageRows?: number;
  /** Maximum rows in each yielded Arrow table. Defaults to 65,536. */
  outputRows?: number;
  /** Optional global offset applied after merging all runs. */
  offset?: number;
  /** Optional global limit applied after merging all runs. */
  limit?: number;
  /** Host storage for spilled permutations. Defaults to memory. */
  spill?: ArrowGPUIndexSpill;
  /** Stops at the next submission or spill boundary and releases all owned resources. */
  signal?: AbortSignal;
  /** Reports per-run buffer measurements for isolated benchmarks. */
  onSample?: (sample: ArrowGPUExternalSample) => void;
};

/** Cursor over one stored run, holding at most one spill page at a time. */
type SortCursor = {
  /** Owned spill handle. */
  run: ArrowGPUIndexRun;
  /** Total row count of the run. */
  length: number;
  /** Current page of absolute row identities. */
  page: Uint32Array;
  /** Position within the current page. */
  index: number;
  /** Absolute offset of the next spill read. */
  offset: number;
};

/**
 * Sorts bounded runs on the GPU, spills their permutations, and streams globally sorted Arrow
 * rows through a stable host merge. Only keys are uploaded. Payloads stay in the source Arrow
 * table until the consumer asks for an output chunk.
 */
export async function* sortArrowTableWithGPU(
  device: Device,
  table: Table,
  options: ArrowGPUExternalSortOptions
): AsyncGenerator<Table> {
  /** Bounds allocation and slicing independently of the source batch topology. */
  const {
    keys,
    runRows,
    spillPageRows = 1024,
    outputRows = 65536,
    offset = 0,
    limit = table.numRows,
    signal,
    spill = arrowGPUInMemorySpill,
    onSample
  } = options;
  /** Host row selection uses signed 32-bit Arrow indices. */
  assertArrowGPUExternalSize(table.numRows, 'row count', true);
  assertArrowGPUExternalSize(runRows, 'runRows');
  assertArrowGPUExternalSize(spillPageRows, 'spillPageRows');
  assertArrowGPUExternalSize(outputRows, 'outputRows');
  assertArrowGPUExternalSize(offset, 'offset', true);
  assertArrowGPUExternalSize(limit, 'limit', true);
  if (!keys.length) throw new Error('External GPU sort requires at least one key');
  /** Upload each distinct sort column only once per run. */
  const keyNames = [...new Set(keys.map(({column}) => column))];
  const keyVectors = getArrowGPUExternalSortVectors(table, keys);
  const sortKeys = makeArrowGPUExternalSortKeys(keys);
  /** Every spill handle is tracked independently of its presence in the merge heap. */
  const runs: SortCursor[] = [];
  /** Heap contains exactly the active run heads. */
  const heap: SortCursor[] = [];
  /** Compare the next rows and use original identity to preserve cross-run ties. */
  const compare = (left: SortCursor, right: SortCursor) =>
    compareArrowExternalSortKeys(
      left.page[left.index],
      right.page[right.index],
      keys,
      keyVectors,
      keyVectors
    ) || left.page[left.index] - right.page[right.index];

  try {
    if (offset >= table.numRows || !limit) return;
    for (let first = 0; first < table.numRows; first += runRows) {
      signal?.throwIfAborted();
      /** This view retains source batches but uploads only the requested rows. */
      const slice = table.slice(first, first + runRows);
      /** GPU sort owns only one run's inputs, scratch, and output permutation. */
      const indices = await sortGPURun(device, slice, keyNames, sortKeys, onSample);
      for (let index = 0; index < indices.length; index++) indices[index] += first;
      signal?.throwIfAborted();
      /** Persist only row IDs so payload width has no effect on resident key buffers. */
      const run = await spill.write(indices);
      runs.push({run, length: indices.length, page: new Uint32Array(), index: 0, offset: 0});
    }

    for (const cursor of runs) {
      signal?.throwIfAborted();
      await readSortSpillPage(cursor, spillPageRows);
      pushSortCursor(heap, cursor, compare);
    }

    /** Output IDs are bounded separately from resident GPU run size. */
    let output: number[] = [];
    /** Global number of consumed rows, including skipped rows. */
    let consumed = 0;
    while (heap.length && consumed < offset + limit) {
      signal?.throwIfAborted();
      /** The current heap root is the next row in global order. */
      const cursor = heap[0];
      if (consumed++ >= offset) output.push(cursor.page[cursor.index]);
      cursor.index++;
      if (cursor.index === cursor.page.length) await readSortSpillPage(cursor, spillPageRows);
      if (!cursor.page.length) {
        /** Move the final heap entry to the root after exhausting a run. */
        const last = heap.pop()!;
        if (heap.length) heap[0] = last;
      }
      restoreSortHeap(heap, compare);
      if (output.length === outputRows) {
        yield takeArrowTableRows(table, Int32Array.from(output));
        output = [];
      }
    }
    if (output.length) yield takeArrowTableRows(table, Int32Array.from(output));
  } finally {
    // A cancelled consumer or spill read failure still releases every completed run.
    await destroyArrowGPUSpillRuns(runs.map(({run}) => run));
  }
}

/** Validates and reads logical Arrow values for merging sorted runs. @internal */
export function getArrowGPUExternalSortVectors(
  table: Table,
  keys: readonly ArrowGPUExternalSortKey[]
): Vector[] {
  return keys.map(({column}) => {
    const vector = table.getChild(column);
    if (!vector) throw new Error('Unknown external GPU sort key: ' + column);
    if (
      DataType.isDictionary(vector.type) &&
      !table.schema.fields.find(field => field.name === column)?.metadata.has(GPU_SQL_TEXT_KEY)
    )
      throw new Error('External GPU sort requires text keys encoded in lexical order');
    return vector;
  });
}

/** Selects the same stable GPU sort modes for both external storage strategies. @internal */
export function makeArrowGPUExternalSortKeys(
  keys: readonly ArrowGPUExternalSortKey[]
): GPUGlobalSortKey[] {
  return keys.map(({column, direction, nulls}) => ({
    column,
    options: {
      direction: direction ?? 'ascending',
      nulls: nulls ?? 'last',
      nans: 'last',
      algorithm: 'radix'
    }
  }));
}

/** Compiles, submits, and reads exactly one run before releasing its GPU resources. @internal */
export async function sortGPURun(
  device: Device,
  table: Table,
  columns: readonly string[],
  keys: readonly GPUGlobalSortKey[],
  onSample: ArrowGPUExternalSortOptions['onSample']
): Promise<Uint32Array> {
  /** The buffer statistic measures a worktree-local workload on an otherwise idle device. */
  const baseline = getArrowGPUBufferBytes(device);
  /** Pack one bounded run so sort scratch does not depend on its source fragmentation. */
  const frame = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(device, table, {columns, packBatches: true}),
    ownership: 'owned'
  });
  try {
    /** Existing GPU global sort produces a stable numeric permutation. */
    const compiled = planGPUDataFrameGlobalSort(
      frame,
      [],
      columns,
      [],
      keys[0].column,
      keys[0].options,
      undefined,
      keys.slice(1)
    ).compile(new GPUCommandGraph(device));
    try {
      /** Submission writes all order identities before the explicit readback. */
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      onSample?.({
        inputRows: table.numRows,
        capacity: table.numRows,
        bufferBytes: getArrowGPUBufferBytes(device) - baseline
      });
      return await readArrowGPUWords(compiled.globalRowIndices, table.numRows);
    } finally {
      compiled.destroy();
    }
  } finally {
    frame.destroy();
  }
}

/** Compares logical values in different pages using the shared sort rules. @internal */
export function compareArrowExternalSortKeys(
  left: number,
  right: number,
  keys: readonly ArrowGPUExternalSortKey[],
  leftVectors: readonly Vector[],
  rightVectors: readonly Vector[]
): number {
  for (const [index, key] of keys.entries()) {
    /** Logical values are loaded from the original Arrow columns during the host merge. */
    const leftValue = leftVectors[index].get(left);
    /** Right logical value for the current sort key. */
    const rightValue = rightVectors[index].get(right);
    /** Null and NaN classification is independent of ascending or descending numeric order. */
    const classification = (value: unknown): number =>
      value === null
        ? key.nulls === 'first'
          ? 0
          : 3
        : typeof value === 'number' && Number.isNaN(value)
          ? 2
          : 1;
    /** A class comparison decides the row before comparing valid values. */
    const leftClass = classification(leftValue);
    /** Right value class before numeric ordering. */
    const rightClass = classification(rightValue);
    if (leftClass !== rightClass) return leftClass - rightClass;
    if (leftClass !== 1 || leftValue === rightValue) continue;
    /** Text compares by UTF-8 bytes, exactly like a normalized GPU text key. */
    const order =
      typeof leftValue === 'string' && typeof rightValue === 'string'
        ? compareExternalUTF8(leftValue, rightValue)
        : leftValue < rightValue
          ? -1
          : 1;
    if (order) return key.direction === 'descending' ? -order : order;
  }
  return 0;
}

/** Shares the reference SQL UTF-8 collation in the host merge. */
function compareExternalUTF8(left: string, right: string): number {
  /** Encoder for the reference UTF-8 collation. */
  const encoder = new TextEncoder();
  /** Byte sequence of the first candidate. */
  const leftBytes = encoder.encode(left);
  /** Byte sequence of the second candidate. */
  const rightBytes = encoder.encode(right);
  return compareUTF8(leftBytes, 0, leftBytes.length, rightBytes, 0, rightBytes.length);
}

/** Advances a run cursor to its next bounded spill page. */
async function readSortSpillPage(cursor: SortCursor, pageRows: number): Promise<void> {
  /** A zero remainder removes the cursor from the heap. */
  const length = Math.min(pageRows, cursor.length - cursor.offset);
  cursor.page = length
    ? await readArrowGPUSpillPage(cursor.run, cursor.offset, length)
    : new Uint32Array();
  cursor.offset += length;
  cursor.index = 0;
}

/** Inserts one run head into the binary merge heap. @internal */
export function pushSortCursor<Cursor>(
  heap: Cursor[],
  cursor: Cursor,
  compare: (left: Cursor, right: Cursor) => number
): void {
  /** Insert at the bottom and bubble toward the root. */
  let index = heap.length;
  heap.push(cursor);
  while (index > 0) {
    /** Parent position of the current heap entry. */
    const parent = Math.floor((index - 1) / 2);
    if (compare(heap[parent], cursor) <= 0) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = cursor;
}

/** Restores ordering after the smallest run head advances or disappears. @internal */
export function restoreSortHeap<Cursor>(
  heap: Cursor[],
  compare: (left: Cursor, right: Cursor) => number
): void {
  /** Only the root may need to move downward. */
  let parent = 0;
  while (parent * 2 + 1 < heap.length) {
    /** Select the smaller existing child. */
    let child = parent * 2 + 1;
    if (child + 1 < heap.length && compare(heap[child + 1], heap[child]) < 0) child++;
    if (compare(heap[parent], heap[child]) <= 0) break;
    [heap[parent], heap[child]] = [heap[child], heap[parent]];
    parent = child;
  }
}

/** Validates signed Arrow row identities and explicitly bounded capacities. @internal */
export function assertArrowGPUExternalSize(value: number, name: string, zero = false): void {
  if (!Number.isSafeInteger(value) || value < (zero ? 0 : 1) || value > 0x7fffffff)
    throw new Error('Invalid external GPU ' + name);
}

/** Reads a contiguous scalar result and gives the caller an independent uint32 view. */
async function readArrowGPUWords(vector: GPUVector<'uint32'>, count: number): Promise<Uint32Array> {
  if (!count) return new Uint32Array();
  /** Data wrappers may refer directly to a buffer or an explicit buffer view. */
  const {buffer} = vector.data[0];
  /** Result buffers are independent GPU allocations with offset zero. */
  const bytes = await (buffer instanceof Buffer ? buffer : buffer.buffer).readAsync(0, count * 4);
  return new Uint32Array(bytes.buffer, bytes.byteOffset, count);
}

/** Samples luma.gl's tracked buffer allocation total. */
function getArrowGPUBufferBytes(device: Device): number {
  return device.statsManager.get('GPU Time and Memory').get('Buffer Memory').count;
}

/** Bounds each resident tile and the maximum number of pairs in one GPU submission. */
export type ArrowGPUExternalJoinOptions = {
  /** Equality compares one to four packed scalar key components. */
  keys: readonly Readonly<{left: string; right: string}>[];
  /** INNER, LEFT, SEMI or ANTI semantics. Defaults to INNER. */
  type?: 'inner' | 'left' | 'semi' | 'anti';
  /** Number of host hash partitions. Defaults to 16. */
  partitions?: number;
  /** Maximum input rows per side per submission. */
  tileRows: number;
  /** Maximum pairs allocated by one GPU submission, including skewed keys. */
  pairCapacity: number;
  /** Host storage for partition row IDs. Defaults to memory. */
  spill?: ArrowGPUIndexSpill;
  /** Stops between tiles and releases all GPU resources. */
  signal?: AbortSignal;
  /** Reports per-tile buffer measurements for isolated benchmarks. */
  onSample?: (sample: ArrowGPUExternalSample) => void;
};

/** Original Arrow row identities from one bounded join output chunk. */
export type ArrowGPUExternalJoinPairs = {
  /** One global left row ID per result. */
  left: Int32Array;
  /** One global right row ID per result, or -1 for unmatched LEFT, SEMI, or ANTI rows. */
  right: Int32Array;
};

/**
 * Partitions Arrow equality keys on the host and runs the native repeated-key GPU join on
 * independent bounded tiles. Streamed pair IDs refer to the original input tables. Partitions
 * and tiles use deterministic order. Materialize payload columns as each output chunk is consumed.
 */
export async function* joinArrowTablesWithGPU(
  device: Device,
  left: Table,
  right: Table,
  options: ArrowGPUExternalJoinOptions
): AsyncGenerator<ArrowGPUExternalJoinPairs> {
  /** Both input axes and the reservation for pair output have independent limits. */
  const {
    keys,
    tileRows,
    pairCapacity,
    partitions = 16,
    type = 'inner',
    spill = arrowGPUInMemorySpill,
    signal,
    onSample
  } = options;
  assertArrowGPUExternalSize(left.numRows, 'left row count', true);
  assertArrowGPUExternalSize(right.numRows, 'right row count', true);
  assertArrowGPUExternalSize(tileRows, 'tileRows');
  assertArrowGPUExternalSize(pairCapacity, 'pairCapacity');
  assertArrowGPUExternalSize(partitions, 'partitions');
  if (!keys.length || keys.length > 4)
    throw new Error('External GPU join requires one to four key components');
  /** Key fields retained in the host-only views used when uploading a tile. */
  const leftNames = [...new Set(keys.map(key => key.left))];
  /** Right upload columns in first-key order. */
  const rightNames = [...new Set(keys.map(key => key.right))];
  /** Borrow only the left key vectors from the original Arrow table. */
  const leftKeys = left.select(leftNames);
  /** Borrow only the right key vectors from the original Arrow table. */
  const rightKeys = right.select(rightNames);
  /** Limit empty partition allocation for very small inputs. */
  const bucketCount = Math.min(partitions, Math.max(1, left.numRows, right.numRows));
  /** Spill lifetime includes failed writes and abandoned async iteration. */
  const runs: ArrowGPUIndexRun[] = [];
  /** A tile with one row on the other side still fits its entire pair output. */
  const leftTileRows = Math.min(tileRows, pairCapacity);
  try {
    /** Hash and spill each side before reserving any GPU buffers. */
    const leftPartitions = await spillArrowJoinPartitions(
      leftKeys,
      keys.map(key => key.left),
      bucketCount,
      spill,
      runs,
      signal
    );
    /** Right rows hashed into the same partition domain as left rows. */
    const rightPartitions = await spillArrowJoinPartitions(
      rightKeys,
      keys.map(key => key.right),
      bucketCount,
      spill,
      runs,
      signal
    );
    for (const [partitionIndex, leftPartition] of leftPartitions.entries()) {
      if (!leftPartition) continue;
      /** Matching keys always belong to the same partition, on both sides. */
      const rightPartition = rightPartitions[partitionIndex];
      for (let start = 0; start < leftPartition.length; start += leftTileRows) {
        signal?.throwIfAborted();
        /** Original left IDs for this tile, retaining stable order within the partition. */
        const leftIds = await readArrowGPUSpillPage(
          leftPartition.run,
          start,
          Math.min(leftTileRows, leftPartition.length - start)
        );
        /** Choose the other dimension so even a complete Cartesian tile fits. */
        const rightTileRows = Math.min(tileRows, Math.floor(pairCapacity / leftIds.length));
        /** Match state survives right tiles and decides outer/existence semantics once. */
        const matched = new Uint8Array(leftIds.length);
        /** Tracked GPU buffer bytes before allocating this left tile. */
        const baseline = getArrowGPUBufferBytes(device);
        /** Keep one left tile uploaded while walking all compatible right tiles. */
        const residentLeft = new GPUDataFrame({
          ...makeGPUAnalyticsTableFromArrowTable(
            device,
            takeArrowTableRows(leftKeys, Int32Array.from(leftIds)),
            {packBatches: true}
          ),
          ownership: 'owned'
        });
        try {
          for (
            /** Row offset of the current page within the right partition. */
            let rightStart = 0;
            rightPartition && rightStart < rightPartition.length;
            rightStart += rightTileRows
          ) {
            signal?.throwIfAborted();
            /** Only matches within this right tile can contribute pairs to its submission. */
            const rightIds = await readArrowGPUSpillPage(
              rightPartition.run,
              rightStart,
              Math.min(rightTileRows, rightPartition.length - rightStart)
            );
            /** GPU-published pairs in the local identities of this tile. */
            const tile = await readJoinGPUTile(
              device,
              residentLeft,
              takeArrowTableRows(rightKeys, Int32Array.from(rightIds)),
              keys,
              baseline,
              onSample
            );
            for (let pair = 0; pair < tile.left.length; pair++) {
              matched[tile.left[pair]] = 1;
              tile.left[pair] = leftIds[tile.left[pair]];
              tile.right[pair] = rightIds[tile.right[pair]];
            }
            signal?.throwIfAborted();
            if (tile.left.length && (type === 'inner' || type === 'left')) yield tile;
          }
        } finally {
          residentLeft.destroy();
        }

        if (type !== 'inner') {
          /** One row per successful SEMI key or unmatched LEFT/ANTI key. */
          const selected = leftIds.filter(
            (_, index) => Boolean(matched[index]) === (type === 'semi')
          );
          if (selected.length) {
            yield {
              left: Int32Array.from(selected),
              right: new Int32Array(selected.length).fill(-1)
            };
          }
        }
      }
    }
  } finally {
    await destroyArrowGPUSpillRuns(runs);
  }
}

/** Row identities spilled for one nonempty join partition. */
type ArrowGPUJoinPartition = {
  /** Stored since each right partition can be read by several left tiles. */
  run: ArrowGPUIndexRun;
  /** Total rows in the partition. */
  length: number;
};

/** Spills per-bucket identities so only the active tile is reloaded during GPU execution. */
async function spillArrowJoinPartitions(
  table: Table,
  columns: readonly string[],
  partitions: number,
  spill: ArrowGPUIndexSpill,
  runs: ArrowGPUIndexRun[],
  signal?: AbortSignal
): Promise<(ArrowGPUJoinPartition | undefined)[]> {
  /** Host hashing is performed once per input relation. */
  const buckets = partitionArrowJoinRows(table, columns, partitions, signal);
  /** Preserve partition order without opening run handles for empty buckets. */
  const result: (ArrowGPUJoinPartition | undefined)[] = [];
  for (const bucket of buckets) {
    signal?.throwIfAborted();
    if (bucket.length) {
      /** Running byte storage belongs to the spill implementation from this point. */
      const run = await spill.write(Uint32Array.from(bucket));
      runs.push(run);
      result.push({run, length: bucket.length});
      bucket.length = 0;
    } else {
      result.push(undefined);
    }
  }
  return result;
}

/** Reads a page of exactly the requested size from a user-provided spill store. */
async function readArrowGPUSpillPage(
  run: ArrowGPUIndexRun,
  offset: number,
  length: number
): Promise<Uint32Array> {
  /** A truncated read can otherwise silently displace original row identities. */
  const rows = await run.read(offset, length);
  if (rows.length !== length) throw new Error('Unexpected external GPU spill page length');
  return rows;
}

/** Finalizes all run handles even on cancellation or a failing spill cleanup. @internal */
export async function destroyArrowGPUSpillRuns(
  runs: readonly Pick<ArrowGPUIndexRun, 'destroy'>[]
): Promise<void> {
  /** Start every cleanup before propagating any individual cleanup failure. */
  const outcomes = await Promise.allSettled(runs.map(async run => run.destroy()));
  /** Surface the first failure once every handle had a chance to release storage. */
  const failure = outcomes.find(outcome => outcome.status === 'rejected');
  if (failure) throw failure.reason;
}

/** Uses deterministic host hashing to restrict the candidate tiles for each tuple. @internal */
export function partitionArrowJoinRows(
  table: Table,
  columns: readonly string[],
  partitions: number,
  signal?: AbortSignal
): number[][] {
  /** Missing names are diagnosed even when no rows reach the GPU. */
  const keys = columns.map(name => {
    /** Logical values are comparable across different Arrow chunk layouts. */
    const column = table.getChild(name);
    if (!column) throw new Error('Unknown external GPU join key: ' + name);
    return column;
  });
  /** Each bucket is split into GPU tiles independently, including under severe skew. */
  const buckets = Array.from({length: partitions}, (): number[] => []);
  for (let row = 0; row < table.numRows; row++) {
    if (row % 1024 === 0) signal?.throwIfAborted();
    /** FNV-1a over the logical tuple. Nulls and collisions are checked by the GPU join. */
    let hash = 2166136261;
    for (const key of keys) {
      /** String conversion also canonicalizes positive and negative zero. */
      const value = String(key.get(row));
      for (let index = 0; index < value.length; index++) {
        hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
      }
      hash = Math.imul(hash ^ 0xff, 16777619);
    }
    buckets[(hash >>> 0) % partitions].push(row);
  }
  return buckets;
}

/** Dynamic Arrow upload binds named packed key fields at runtime. */
type ArrowGPUExternalFrame = GPUDataFrame<GPUAnalyticsTypeMapForArrow<TypeMap>>;

/** Runs one bounded native inner tile and reads the exact published pair count. */
async function readJoinGPUTile(
  device: Device,
  left: ArrowGPUExternalFrame,
  right: Table,
  keys: ArrowGPUExternalJoinOptions['keys'],
  baseline: number,
  onSample: ArrowGPUExternalJoinOptions['onSample']
): Promise<ArrowGPUExternalJoinPairs> {
  /** Right key payloads are released before the next tile is allocated. */
  const frame = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(device, right, {packBatches: true}),
    ownership: 'owned'
  });
  try {
    /** Full tile capacity eliminates overflow even if all rows have the same tuple. */
    const capacity = left.numRows * right.numRows;
    /** Existing graph-native repeated-key join over one tile. */
    const compiled = left.joinPairs(frame, {keys, capacity}, new GPUCommandGraph(device));
    try {
      /** Each tile has one submission and disjoint output buffers. */
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      onSample?.({
        inputRows: left.numRows + right.numRows,
        capacity,
        bufferBytes: getArrowGPUBufferBytes(device) - baseline
      });
      /** Read the published cardinality before sizing host transfer and output chunks. */
      const [, count, overflow] = await readArrowGPUWords(compiled.counts, 3);
      if (overflow) throw new Error('External GPU join tile exceeded its pair capacity');
      /** Read both pair columns sequentially so staging buffers do not overlap. */
      const leftIndices = await readArrowGPUWords(compiled.leftRowIndices, count);
      /** Right pair identities are always valid for the inner tile. */
      const rightIndices = await readArrowGPUWords(compiled.rightRowIndices, count);
      return {
        left: new Int32Array(leftIndices.buffer, leftIndices.byteOffset, count),
        right: new Int32Array(rightIndices.buffer, rightIndices.byteOffset, count)
      };
    } finally {
      compiled.destroy();
    }
  } finally {
    frame.destroy();
  }
}
