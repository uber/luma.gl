// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  encodeArrowGPUTextKeys,
  joinArrowTablesWithGPU,
  makeArrowGPUOPFSSpill,
  sortArrowTableWithGPU,
  type ArrowGPUExternalSample,
  type ArrowGPUIndexSpill
} from '@luma.gl/graph/arrow';
import {queryArrowSQL} from '@math.gl/sql/query';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

test('spills bounded GPU sort runs and globally merges stable pages with normalized text keys', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const text = new arrow.Utf8();
  const first = arrow.vectorFromArray(['skip', 'b', null, 'a', 'z'], text).slice(1);
  const second = arrow.vectorFromArray(['b', 'a', 'a', 'z', null], text);
  const source = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3, 4, 5, 6, 7, 8, 9], new arrow.Uint32()),
    label: first.concat(second),
    score: arrow.vectorFromArray([4, 3, 5, 2, 4, 5, 5, 9, 3], new arrow.Int32())
  });
  const {source: encoded} = encodeArrowGPUTextKeys({source}, [
    [{table: 'source', column: 'label'}]
  ]);
  const samples: ArrowGPUExternalSample[] = [];
  const stored = new Set<Uint32Array>();
  const readSizes: number[] = [];
  const spill: ArrowGPUIndexSpill = {
    async write(indices) {
      const run = indices.slice();
      stored.add(run);
      return {
        async read(offset, length) {
          readSizes.push(length);
          return run.slice(offset, offset + length);
        },
        destroy() {
          stored.delete(run);
        }
      };
    }
  };
  const actual = [];
  for await (const chunk of sortArrowTableWithGPU(device, encoded, {
    keys: [
      {column: 'label', nulls: 'first'},
      {column: 'score', direction: 'descending'}
    ],
    runRows: 3,
    spillPageRows: 1,
    outputRows: 2,
    offset: 1,
    limit: 6,
    spill,
    onSample: sample => samples.push(sample)
  })) {
    expect(chunk.numRows).toBeLessThanOrEqual(2);
    actual.push(...(chunk.getChild('id') ?? []));
  }
  const expected = queryArrowSQL(
    'SELECT id FROM source ORDER BY label NULLS FIRST, score DESC LIMIT 6 OFFSET 1',
    new Map([['source', source]])
  );
  expect(actual).toEqual(Array.from(expected.getChild('id') ?? []));
  expect(samples.map(sample => sample.inputRows)).toEqual([3, 3, 3]);
  expect(samples.every(sample => sample.bufferBytes > 0)).toBe(true);
  expect(readSizes.every(length => length === 1)).toBe(true);
  expect(stored.size).toBe(0);

  for await (const chunk of sortArrowTableWithGPU(device, encoded, {
    keys: [{column: 'label'}],
    runRows: 3,
    outputRows: 1,
    spill
  })) {
    expect(chunk.numRows).toBe(1);
    break;
  }
  expect(stored.size).toBe(0);
});

test.each([
  {
    type: 'inner',
    expected: [
      [0, 0],
      [0, 2],
      [1, 1],
      [2, 0],
      [2, 2],
      [2, 3],
      [0, 3]
    ]
  },
  {
    type: 'left',
    expected: [
      [0, 0],
      [0, 2],
      [0, 3],
      [1, 1],
      [2, 0],
      [2, 2],
      [2, 3],
      [3, -1],
      [4, -1]
    ]
  },
  {
    type: 'semi',
    expected: [
      [0, -1],
      [1, -1],
      [2, -1]
    ]
  },
  {
    type: 'anti',
    expected: [
      [3, -1],
      [4, -1]
    ]
  }
] as const)('publishes all $type composite pairs through skewed bounded tiles', async ({
  type,
  expected
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const key = (values: (number | null)[]) => arrow.vectorFromArray(values, new arrow.Int32());
  const left = new arrow.Table({a: key([7, 7, 7, 7, null]), b: key([1, 2, 1, 3, 1])});
  const right = new arrow.Table({
    x: key([7, 7]).concat(key([7, 7, null])),
    y: key([1, 2, 1, 1, 1])
  });
  const samples: ArrowGPUExternalSample[] = [];
  const pairs = [];
  for await (const chunk of joinArrowTablesWithGPU(device, left, right, {
    keys: [
      {left: 'a', right: 'x'},
      {left: 'b', right: 'y'}
    ],
    tileRows: 3,
    pairCapacity: 3,
    partitions: 1,
    type,
    onSample: sample => samples.push(sample)
  })) {
    expect(chunk.left.length).toBeLessThanOrEqual(3);
    for (const [index, leftRow] of chunk.left.entries()) pairs.push([leftRow, chunk.right[index]]);
  }
  const byIdentity = (first: readonly number[], second: readonly number[]) =>
    first[0] - second[0] || first[1] - second[1];
  expect(pairs.sort(byIdentity)).toEqual([...expected].sort(byIdentity));
  expect(samples.every(sample => sample.capacity <= 3 && sample.inputRows <= 6)).toBe(true);
});

test('stores sort and join row identities in pageable OPFS files and removes them', async () => {
  const device = await getWebGPUTestDevice();
  if (!device || !navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  const name = 'luma-external-test-' + crypto.randomUUID();
  const directory = await root.getDirectoryHandle(name, {create: true});
  try {
    const spill = makeArrowGPUOPFSSpill(directory);
    const left = arrow.tableFromArrays({key: Uint32Array.of(3, 1, 3, 2)});
    const right = arrow.tableFromArrays({key: Uint32Array.of(3, 3)});
    const sorted = [];
    for await (const chunk of sortArrowTableWithGPU(device, left, {
      keys: [{column: 'key'}],
      runRows: 2,
      spillPageRows: 1,
      outputRows: 2,
      spill
    }))
      sorted.push(...(chunk.getChild('key') ?? []));
    expect(sorted).toEqual([1, 2, 3, 3]);
    const seen = [];
    for await (const pair of joinArrowTablesWithGPU(device, left, right, {
      keys: [{left: 'key', right: 'key'}],
      tileRows: 1,
      pairCapacity: 1,
      partitions: 2,
      spill
    }))
      seen.push(pair.left[0]);
    expect(seen.sort()).toEqual([0, 0, 2, 2]);
    const entries = [];
    for await (const entry of directory.values()) entries.push(entry.name);
    expect(entries).toEqual([]);
  } finally {
    await root.removeEntry(name, {recursive: true});
  }
});
