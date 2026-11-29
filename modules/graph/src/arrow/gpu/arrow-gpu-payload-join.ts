// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core';
import {takeArrowTableRows} from '@math.gl/core/arrow';
import type {Table} from 'apache-arrow';
import {
  assertArrowGPUExternalSize,
  joinArrowTablesWithGPU,
  partitionArrowJoinRows,
  type ArrowGPUExternalJoinOptions,
  type ArrowGPUExternalJoinPairs
} from './arrow-gpu-external';
import {
  releaseArrowGPUPayloadPages,
  type ArrowGPUPayloadPage,
  type ArrowGPUPayloadSpill
} from './arrow-gpu-payload-sort';

/** Host Arrow page and GPU tile limits for a spill-backed input join. */
export type ArrowGPUPayloadJoinOptions = ArrowGPUExternalJoinOptions & {
  /** Maximum rows in one stored input page. */
  pageRows: number;
  /** Storage for the partitioned input payload pages. */
  payloadSpill: ArrowGPUPayloadSpill;
};

/** Pair IDs are local to the accompanying Arrow payload pages. */
export type ArrowGPUPayloadJoinBatch = {
  /** Payload page containing the left rows. */
  left: Table;
  /** Payload page containing the matched right rows, when emitted. */
  right?: Table;
  /** Local row IDs. Negative right IDs denote missing or unprojected right rows. */
  pairs: ArrowGPUExternalJoinPairs;
};

type StoredPage = {handle: ArrowGPUPayloadPage; rows: number};

/**
 * Hashes two incremental Arrow sources into spill-backed payload partitions, then joins
 * one pair of pages at a time. Outer matches are finalized only after the right partition
 * has been scanned. The join keeps at most one page and match bitset per active left page.
 */
export async function* joinArrowBatchesWithGPU(
  device: Device,
  left: AsyncIterable<Table> | Iterable<Table>,
  right: AsyncIterable<Table> | Iterable<Table>,
  options: ArrowGPUPayloadJoinOptions
): AsyncGenerator<ArrowGPUPayloadJoinBatch> {
  const {keys, payloadSpill, pageRows, partitions = 16, type = 'inner', signal} = options;
  assertArrowGPUExternalSize(partitions, 'partitions');
  assertArrowGPUExternalSize(pageRows, 'pageRows');
  assertArrowGPUExternalSize(options.tileRows, 'tileRows');
  assertArrowGPUExternalSize(options.pairCapacity, 'pairCapacity');
  if (!keys.length || keys.length > 4)
    throw new Error('External GPU join requires one to four key components');

  const live = new Set<ArrowGPUPayloadPage>();
  const partition = async (
    input: AsyncIterable<Table> | Iterable<Table>,
    columns: readonly string[]
  ) => {
    const output: StoredPage[][] = Array.from({length: partitions}, () => []);
    for await (const table of input) {
      signal?.throwIfAborted();
      for (let first = 0; first < table.numRows; first += pageRows) {
        signal?.throwIfAborted();
        const page = table.slice(first, first + pageRows);
        const buckets = partitionArrowJoinRows(page, columns, partitions, signal);
        for (const [index, rows] of buckets.entries()) {
          if (!rows.length) continue;
          signal?.throwIfAborted();
          const handle = await payloadSpill.write(takeArrowTableRows(page, Int32Array.from(rows)));
          live.add(handle);
          output[index].push({handle, rows: rows.length});
        }
      }
    }
    return output;
  };

  const read = async ({handle, rows}: StoredPage) => {
    signal?.throwIfAborted();
    const page = await handle.read();
    signal?.throwIfAborted();
    if (page.numRows !== rows) throw new Error('Unexpected external GPU payload page length');
    return page;
  };
  const retire = async ({handle}: StoredPage) => {
    live.delete(handle);
    await handle.destroy();
  };

  try {
    const leftPartitions = await partition(
      left,
      keys.map(key => key.left)
    );
    const rightPartitions = await partition(
      right,
      keys.map(key => key.right)
    );
    for (const [index, leftPages] of leftPartitions.entries()) {
      const rightPages = rightPartitions[index];
      for (const leftPage of leftPages) {
        const leftTable = await read(leftPage);
        const matched = type !== 'inner' ? new Uint8Array(leftTable.numRows) : undefined;
        let matchedCount = 0;
        for (const rightPage of rightPages) {
          const rightTable = await read(rightPage);
          for await (const pairs of joinArrowTablesWithGPU(device, leftTable, rightTable, {
            ...options,
            partitions: 1,
            type: 'inner'
          })) {
            if (matched) {
              for (const row of pairs.left) {
                if (matched[row]) continue;
                matched[row] = 1;
                matchedCount++;
              }
            }
            if (type === 'inner' || type === 'left')
              yield {left: leftTable, right: rightTable, pairs};
          }
          if ((type === 'semi' || type === 'anti') && matchedCount === leftTable.numRows) break;
        }
        if (matched) {
          // Match state spans all right pages. Bound these output pairs independently as well.
          for (let first = 0; first < matched.length; first += options.pairCapacity) {
            signal?.throwIfAborted();
            const rows: number[] = [];
            const end = Math.min(first + options.pairCapacity, matched.length);
            for (let row = first; row < end; row++) {
              if (Boolean(matched[row]) === (type === 'semi')) rows.push(row);
            }
            if (rows.length)
              yield {
                left: leftTable,
                pairs: {left: Int32Array.from(rows), right: new Int32Array(rows.length).fill(-1)}
              };
          }
        }
        await retire(leftPage);
      }
      for (const rightPage of rightPages) await retire(rightPage);
    }
  } finally {
    await releaseArrowGPUPayloadPages(live, live);
  }
}
