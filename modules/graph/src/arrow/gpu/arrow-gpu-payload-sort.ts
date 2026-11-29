// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core';
import {takeArrowTableRows} from '@math.gl/core/arrow';
import {Table, type Vector} from 'apache-arrow';
import {
  assertArrowGPUExternalSize,
  compareArrowExternalSortKeys,
  getArrowGPUExternalSortVectors,
  makeArrowGPUExternalSortKeys,
  pushSortCursor,
  restoreSortHeap,
  sortGPURun,
  type ArrowGPUExternalSortKey,
  type ArrowGPUExternalSortOptions
} from './arrow-gpu-external';

/** Owns one bounded table page in an external store. */
export type ArrowGPUPayloadPage = {
  /** Reads the page independently of future spill operations. */
  read(): Promise<Table>;
  /** Releases the page after consumption or cancellation. */
  destroy(): void | Promise<void>;
};

/** Spill storage for ordered Arrow rows, including their payload columns. */
export type ArrowGPUPayloadSpill = {
  /** Commits one page before returning its owned handle. */
  write(table: Table): Promise<ArrowGPUPayloadPage>;
};

/** Bounded run generation and external merge over a batch stream. */
export type ArrowGPUPayloadSortOptions = Omit<ArrowGPUExternalSortOptions, 'spill'> & {
  /** Required destination for sorted Arrow pages. */
  payloadSpill: ArrowGPUPayloadSpill;
  /** Maximum open input pages in a merge, defaulting to 8. */
  mergeFanIn?: number;
};

type StoredPage = {handle: ArrowGPUPayloadPage; rows: number};
type StoredRun = StoredPage[];
type PayloadCursor = {
  run: StoredRun;
  ordinal: number;
  nextPage: number;
  row: number;
  table: Table;
  vectors: Vector[];
};

/**
 * Consumes Arrow batches incrementally, builds bounded sorted GPU runs, and streams a stable
 * merge of spilled Arrow pages. Each merge holds one input page per run and one output chunk.
 */
export async function* sortArrowBatchesWithGPU(
  device: Device,
  batches: AsyncIterable<Table> | Iterable<Table>,
  options: ArrowGPUPayloadSortOptions
): AsyncGenerator<Table> {
  const {
    keys,
    runRows,
    spillPageRows = 1024,
    outputRows = 65536,
    offset = 0,
    limit = Infinity,
    payloadSpill,
    mergeFanIn = 8,
    signal,
    onSample
  } = options;
  assertArrowGPUExternalSize(runRows, 'runRows');
  assertArrowGPUExternalSize(spillPageRows, 'spillPageRows');
  assertArrowGPUExternalSize(outputRows, 'outputRows');
  assertArrowGPUExternalSize(offset, 'offset', true);
  if (options.limit !== undefined) assertArrowGPUExternalSize(options.limit, 'limit', true);
  assertArrowGPUExternalSize(mergeFanIn, 'mergeFanIn');
  if (mergeFanIn < 2)
    throw new Error('External payload sort requires a merge fan-in of at least two');
  if (!keys.length) throw new Error('External GPU sort requires at least one key');
  if (!limit) return;
  signal?.throwIfAborted();

  const needed = offset + limit;
  const keyNames = [...new Set(keys.map(({column}) => column))];
  const sortKeys = makeArrowGPUExternalSortKeys(keys);
  const live = new Set<ArrowGPUPayloadPage>();
  let runs: StoredRun[] = [];
  const store = async (table: Table): Promise<StoredPage> => {
    signal?.throwIfAborted();
    const handle = await payloadSpill.write(table);
    live.add(handle);
    return {handle, rows: table.numRows};
  };

  try {
    for await (const batch of batches) {
      signal?.throwIfAborted();
      getArrowGPUExternalSortVectors(batch, keys);
      for (let first = 0; first < batch.numRows; first += runRows) {
        signal?.throwIfAborted();
        const run = batch.slice(first, first + runRows);
        const order = await sortGPURun(device, run, keyNames, sortKeys, onSample);
        const pages: StoredRun = [];
        const retained = Math.min(order.length, needed);
        for (let start = 0; start < retained; start += spillPageRows) {
          const rows = Int32Array.from(
            order.subarray(start, Math.min(start + spillPageRows, retained))
          );
          pages.push(await store(takeArrowTableRows(run, rows)));
        }
        if (pages.length) runs.push(pages);
      }
    }

    // Consecutive groups and stable run ordinals preserve input order for ties at every level.
    while (runs.length > mergeFanIn) {
      const merged: StoredRun[] = [];
      for (let first = 0; first < runs.length; first += mergeFanIn) {
        const group = runs.slice(first, first + mergeFanIn);
        if (group.length === 1) {
          merged.push(group[0]);
          continue;
        }
        const pages: StoredRun = [];
        for await (const table of mergePayloadRuns(group, keys, spillPageRows, 0, needed, signal))
          pages.push(await store(table));
        const retired = group.flat().map(({handle}) => handle);
        await releaseArrowGPUPayloadPages(retired, live);
        merged.push(pages);
      }
      runs = merged;
    }

    yield* mergePayloadRuns(runs, keys, outputRows, offset, limit, signal);
  } finally {
    await releaseArrowGPUPayloadPages(live, live);
  }
}

/** Reads and checks a page before installing it as the current run head. */
async function loadPayloadPage(
  page: StoredPage,
  keys: readonly ArrowGPUExternalSortKey[],
  signal?: AbortSignal
) {
  signal?.throwIfAborted();
  const table = await page.handle.read();
  signal?.throwIfAborted();
  if (table.numRows !== page.rows) throw new Error('Unexpected external GPU payload page length');
  return {table, vectors: getArrowGPUExternalSortVectors(table, keys)};
}

/** Merges a bounded group without retaining Arrow buffers after their page is consumed. */
async function* mergePayloadRuns(
  runs: readonly StoredRun[],
  keys: readonly ArrowGPUExternalSortKey[],
  outputRows: number,
  offset: number,
  limit: number,
  signal?: AbortSignal
): AsyncGenerator<Table> {
  const heap: PayloadCursor[] = [];
  const compare = (left: PayloadCursor, right: PayloadCursor) =>
    compareArrowExternalSortKeys(left.row, right.row, keys, left.vectors, right.vectors) ||
    left.ordinal - right.ordinal;
  for (const [ordinal, run] of runs.entries()) {
    const page = await loadPayloadPage(run[0], keys, signal);
    pushSortCursor(heap, {...page, run, ordinal, nextPage: 1, row: 0}, compare);
  }

  let skipped = offset;
  let remaining = limit;
  let size = 0;
  let output: Table[] = [];
  // Copy only the selected contiguous span when switching pages or runs. The copy lets the
  // page be reclaimed without pinning its unrelated rows in a table retained by the consumer.
  let pending: {table: Table; first: number; length: number} | undefined;
  const flush = () => {
    if (!pending) return;
    const {table, first, length} = pending;
    output.push(
      takeArrowTableRows(
        table,
        Int32Array.from({length}, (_, index) => first + index)
      )
    );
    pending = undefined;
  };
  const takeOutput = () => {
    flush();
    const table = new Table(
      output[0].schema,
      output.flatMap(piece => piece.batches)
    );
    output = [];
    size = 0;
    return table;
  };
  while (heap.length && remaining) {
    signal?.throwIfAborted();
    const cursor = heap[0];
    if (skipped) {
      skipped--;
    } else {
      if (pending?.table === cursor.table && pending.first + pending.length === cursor.row) {
        pending.length++;
      } else {
        flush();
        pending = {table: cursor.table, first: cursor.row, length: 1};
      }
      size++;
      remaining--;
    }
    cursor.row++;
    if (size === outputRows || (!remaining && size)) yield takeOutput();
    if (!remaining) break;
    if (cursor.row === cursor.table.numRows) {
      flush();
      if (cursor.nextPage < cursor.run.length) {
        const page = await loadPayloadPage(cursor.run[cursor.nextPage++], keys, signal);
        Object.assign(cursor, page, {row: 0});
      } else {
        const last = heap.pop()!;
        if (heap.length) heap[0] = last;
      }
    }
    restoreSortHeap(heap, compare);
  }
  if (size) yield takeOutput();
}

/** Closes every page without scheduling an unbounded number of concurrent file operations. @internal */
export async function releaseArrowGPUPayloadPages(
  pages: Iterable<ArrowGPUPayloadPage>,
  live: Set<ArrowGPUPayloadPage>
): Promise<void> {
  let failed: {reason: unknown} | undefined;
  for (const page of pages) {
    live.delete(page);
    try {
      await page.destroy();
    } catch (reason) {
      failed ??= {reason};
    }
  }
  if (failed) throw failed.reason;
}
