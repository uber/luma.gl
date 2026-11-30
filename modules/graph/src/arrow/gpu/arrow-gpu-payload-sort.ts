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

/** Stored handle and independent row extent for read validation. */
type StoredPage = {handle: ArrowGPUPayloadPage; rows: number};
/** Pages in the stable order produced by a run. */
type StoredRun = StoredPage[];
/** One active page and logical position in a sorted run. */
type PayloadCursor = {
  /** Complete page list for the current run. */
  run: StoredRun;
  /** Original run position used to break equal-key ties. */
  ordinal: number;
  /** First page still on disk. */
  nextPage: number;
  /** Current row within the resident page. */
  row: number;
  /** The single resident page for this run. */
  table: Table;
  /** Logical key vectors for the resident page. */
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
  /** Independent bounds for GPU work, spill pages, merge fan-in, and output chunks. */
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

  /** Every intermediate run can discard rows beyond the end of the global page. */
  const needed = offset + limit;
  /** Distinct input columns required by the GPU sort. */
  const keyNames = [...new Set(keys.map(({column}) => column))];
  /** Stable numeric and lexical sort modes shared with index spill. */
  const sortKeys = makeArrowGPUExternalSortKeys(keys);
  /** Includes unpublished pages so failures can always close them. */
  const live = new Set<ArrowGPUPayloadPage>();
  /** Current merge level in source order. */
  let runs: StoredRun[] = [];
  /** Commits a page and immediately registers its ownership. */
  const store = async (table: Table): Promise<StoredPage> => {
    signal?.throwIfAborted();
    /** Owned page published by the spill implementation. */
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
        /** Current GPU-sized view within the source batch. */
        const run = batch.slice(first, first + runRows);
        /** Stable permutation with local row identities. */
        const order = await sortGPURun(device, run, keyNames, sortKeys, onSample);
        /** Committed pages for the current output run. */
        const pages: StoredRun = [];
        /** Bounded prefix after applying the global page limit. */
        const retained = Math.min(order.length, needed);
        for (let start = 0; start < retained; start += spillPageRows) {
          /** Page of local row IDs used to gather the sorted payload. */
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
      /** Next level of merged runs in source order. */
      const merged: StoredRun[] = [];
      for (let first = 0; first < runs.length; first += mergeFanIn) {
        /** Earlier groups keep precedence for equal keys. */
        const group = runs.slice(first, first + mergeFanIn);
        if (group.length === 1) {
          merged.push(group[0]);
          continue;
        }
        /** Committed pages for the current output run. */
        const pages: StoredRun = [];
        for await (const table of mergePayloadRuns(group, keys, spillPageRows, 0, needed, signal))
          pages.push(await store(table));
        /** Previous-level pages superseded by the committed merged run. */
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
  /** Only this page is loaded from the backing store. */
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
  /** Holds one resident cursor for every run in this merge. */
  const heap: PayloadCursor[] = [];
  /** Compares logical values and uses source-run order for ties. */
  const compare = (left: PayloadCursor, right: PayloadCursor) =>
    compareArrowExternalSortKeys(left.row, right.row, keys, left.vectors, right.vectors) ||
    left.ordinal - right.ordinal;
  for (const [ordinal, run] of runs.entries()) {
    /** First page of this active run. */
    const page = await loadPayloadPage(run[0], keys, signal);
    pushSortCursor(heap, {...page, run, ordinal, nextPage: 1, row: 0}, compare);
  }

  /** Rows remaining before output begins. */
  let skipped = offset;
  /** Rows still eligible for output after the global offset. */
  let remaining = limit;
  /** Count of copied or pending rows in the current output chunk. */
  let size = 0;
  /** Compact fragments in exact output order. */
  let output: Table[] = [];
  // Copy only the selected contiguous span when switching pages or runs. The copy lets the
  // page be reclaimed without pinning its unrelated rows in a table retained by the consumer.
  /** Consecutive selection from one loaded page awaiting a single gather. */
  let pending: {table: Table; first: number; length: number} | undefined;
  /** Copies the pending span before its original page can leave memory. */
  const flush = () => {
    if (!pending) return;
    /** Extent of the pending contiguous selection. */
    const {table, first, length} = pending;
    output.push(
      takeArrowTableRows(
        table,
        Int32Array.from({length}, (_, index) => first + index)
      )
    );
    pending = undefined;
  };
  /** Publishes the current chunk and resets its staging state. */
  const takeOutput = () => {
    flush();
    /** Combines compact Arrow record batches without copying payloads again. */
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
    /** Smallest remaining row in the active runs. */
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
        /** Replacement for the just-consumed page. */
        const page = await loadPayloadPage(cursor.run[cursor.nextPage++], keys, signal);
        Object.assign(cursor, page, {row: 0});
      } else {
        /** Heap tail moved to the root before restoring order. */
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
  /** First failure, reported after attempting all remaining cleanups. */
  let failed: {reason: unknown} | undefined;
  for (const page of pages) {
    try {
      await page.destroy();
      live.delete(page);
    } catch (reason) {
      failed ??= {reason};
    }
  }
  if (failed) throw failed.reason;
}
