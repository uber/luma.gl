// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  encodeArrowGPUTextKeys,
  makeArrowGPUPayloadOPFSSpill,
  makeArrowGPUSQLSpillContext,
  sortArrowBatchesWithGPU,
  type ArrowGPUPayloadSpill,
  type ArrowGPUIndexSpill
} from '@luma.gl/graph/arrow';
import {queryArrowSQL} from '@math.gl/sql/query';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

test.each([
  'SELECT id FROM orders WHERE amount >= :minimum ORDER BY amount DESC, id LIMIT 3 OFFSET 1',
  'SELECT id AS minimum FROM orders ORDER BY :minimum DESC, id LIMIT 3 OFFSET 1',
  'SELECT id, amount + 1 AS score FROM orders WHERE amount >= :minimum ORDER BY 2 DESC, id LIMIT 3 OFFSET 1',
  'SELECT l.id AS id, r.score AS score FROM orders l LEFT JOIN payments r ON l.key = r.lookup WHERE l.amount >= :minimum ORDER BY score DESC NULLS LAST, id LIMIT 4 OFFSET 1'
])('executes ordinary SQL clauses across external runs and tiles for %s', async sql => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const orders = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3, 4, 5, 6], new arrow.Int32()),
    key: arrow
      .vectorFromArray([7, 8, 7], new arrow.Int32())
      .concat(arrow.vectorFromArray([null, 9, 7], new arrow.Int32())),
    amount: arrow.vectorFromArray([10, 4, 8, 9, 1, 12], new arrow.Int32())
  });
  const payments = arrow.tableFromArrays({
    lookup: Int32Array.of(7, 8, 7),
    score: Int32Array.of(1, 2, 3)
  });
  let writes = 0;
  let liveRuns = 0;
  const spill: ArrowGPUIndexSpill = {
    async write(ids) {
      writes++;
      liveRuns++;
      return {
        async read(offset, length) {
          return ids.slice(offset, offset + length);
        },
        destroy() {
          liveRuns--;
        }
      };
    }
  };
  const options = {parameters: {minimum: 4}};
  const context = makeArrowGPUSQLSpillContext(
    device,
    {orders, payments},
    {
      batchRows: 2,
      join: {tileRows: 2, pairCapacity: 2, partitions: 2, spill},
      order: {runRows: 2, outputRows: 2, spillPageRows: 1, spill}
    }
  );
  const plan = context.query(sql, options);
  expect(plan.explain()).toContain('external-sort');
  if (sql.includes('JOIN')) expect(plan.explain()).toContain('external-join');
  const result = [];
  for await (const batch of plan.execute()) {
    expect(batch.numRows).toBeLessThanOrEqual(2);
    result.push(...Array.from(batch, row => row.toJSON()));
  }
  if (sql.includes('ORDER BY :minimum')) {
    // A constant parameter leaves the secondary key to determine row order.
    expect(result).toEqual([{minimum: 2}, {minimum: 3}, {minimum: 4}]);
  } else {
    const reference = queryArrowSQL(
      sql,
      new Map([
        ['orders', orders],
        ['payments', payments]
      ]),
      options
    );
    expect(result).toEqual(Array.from(reference, row => row.toJSON()));
  }
  expect(writes).toBeGreaterThan(1);
  expect(liveRuns).toBe(0);
});

test('streams a filtered composite join page and releases spill state when the consumer stops', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const left = arrow.tableFromArrays({
    id: Int32Array.of(1, 2, 3),
    key: Int32Array.of(7, 7, 8),
    region: Int32Array.of(1, 2, 1)
  });
  const right = arrow.tableFromArrays({
    lookup: Int32Array.of(7, 7, 7),
    region: Int32Array.of(1, 2, 1),
    value: Int32Array.of(5, 6, 7)
  });
  let liveRuns = 0;
  const spill: ArrowGPUIndexSpill = {
    async write(ids) {
      liveRuns++;
      return {
        async read(offset, length) {
          return ids.slice(offset, offset + length);
        },
        destroy() {
          liveRuns--;
        }
      };
    }
  };
  const context = makeArrowGPUSQLSpillContext(
    device,
    {left_rows: left, right_rows: right},
    {
      batchRows: 1,
      join: {tileRows: 1, pairCapacity: 1, partitions: 1, spill},
      order: {runRows: 1}
    }
  );
  const plan = context.query(
    'SELECT l.id AS id, r.value AS value FROM left_rows l JOIN right_rows r ON l.key = r.lookup AND r.region = l.region WHERE r.value >= 6 LIMIT 2'
  );
  expect(plan.explain()).toEqual(['external-join', 'gpu-select', 'page']);
  for await (const batch of plan.execute()) {
    expect(Array.from(batch.getChild('value') ?? [])).toEqual([7]);
    break;
  }
  expect(liveRuns).toBe(0);
});

test('null-extends an empty right relation and ignores unused Arrow columns', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const orders = arrow.tableFromArrays({
    id: Int32Array.of(1, 2, 3),
    description: arrow.vectorFromArray(['unused', 'unused', 'unused'], new arrow.Utf8())
  });
  const payments = arrow.tableFromArrays({id: new Int32Array(), amount: new Int32Array()});
  const context = makeArrowGPUSQLSpillContext(
    device,
    {orders, payments},
    {
      batchRows: 1,
      join: {tileRows: 1, pairCapacity: 1},
      order: {runRows: 1, outputRows: 1}
    }
  );

  const plan = context.query(
    'SELECT o.id AS id, p.amount AS amount FROM orders o LEFT JOIN payments p ON o.id = p.id WHERE p.amount IS NULL ORDER BY id DESC'
  );
  const results = [];
  for await (const batch of plan.execute()) {
    results.push(...Array.from(batch, row => row.toJSON()));
  }
  expect(results).toEqual([
    {id: 3, amount: null},
    {id: 2, amount: null},
    {id: 1, amount: null}
  ]);
  expect(() => context.query('SELECT missing FROM orders')).toThrow(/Unknown.*column/);
  expect(() => context.query('SELECT COUNT(*) FROM orders')).toThrow(/row-returning SELECT/);
});

test('orders hidden UTF-8 keys after GPU filtering without uploading unused text', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3, 4], new arrow.Int32()),
    label: arrow.vectorFromArray(['b', null, 'é', 'a'], new arrow.Utf8()),
    unused: arrow.vectorFromArray(['x', 'x', 'x', 'x'], new arrow.Utf8())
  });
  const catalog = encodeArrowGPUTextKeys({input}, [[{table: 'input', column: 'label'}]]);
  const context = makeArrowGPUSQLSpillContext(device, catalog, {
    batchRows: 2,
    join: {tileRows: 1, pairCapacity: 1},
    order: {runRows: 1}
  });
  const plan = context.query("SELECT id FROM input WHERE label >= 'b' ORDER BY label DESC");
  const ids = [];
  for await (const batch of plan.execute()) {
    expect(batch.schema.names).toEqual(['id']);
    ids.push(...(batch.getChild('id') ?? []));
  }
  expect(ids).toEqual([3, 1]);
});

test('projects literals without uploading unused columns and preserves the source row count', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = arrow.tableFromArrays({
    text: arrow.vectorFromArray(['a', 'b', 'c'], new arrow.Utf8())
  });
  const context = makeArrowGPUSQLSpillContext(
    device,
    {input},
    {
      batchRows: 2,
      join: {tileRows: 1, pairCapacity: 1},
      order: {runRows: 1}
    }
  );
  const flags = [];
  for await (const batch of context.query('SELECT 1 AS flag FROM input').execute()) {
    flags.push(...(batch.getChild('flag') ?? []));
  }
  expect(flags).toEqual([1, 1, 1]);
});

test.each([
  true,
  false
])('streams an OPFS-backed LEFT JOIN into a bounded multipass sort (stream left: %s)', async streamLeft => {
  const device = await getWebGPUTestDevice();
  if (!device || !navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  const directoryName = 'luma-payload-test-' + crypto.randomUUID();
  const directory = await root.getDirectoryHandle(directoryName, {create: true});
  try {
    const store = makeArrowGPUPayloadOPFSSpill(directory);
    let projectedWrites = 0;
    const payloadSpill: ArrowGPUPayloadSpill = {
      write(page) {
        if (page.getChild('id') && page.getChild('score')) projectedWrites++;
        return store.write(page);
      }
    };
    const orders = new arrow.Table({
      id: arrow.vectorFromArray([1, 2, 3, 4, 5], new arrow.Int32()),
      key: arrow.vectorFromArray([7, 8, null, 7, 10], new arrow.Int32())
    });
    const scores = arrow.tableFromArrays({
      lookup: Int32Array.of(7, 8, 7, 9),
      score: Int32Array.of(3, 15, 11, 10)
    });
    let sourceExecutions = 0;
    let closed = 0;
    const stream = (table: arrow.Table) => ({
      schema: table.schema,
      async *batches() {
        sourceExecutions++;
        try {
          for (let index = 0; index < table.numRows; index++) yield table.slice(index, index + 1);
        } finally {
          closed++;
        }
      }
    });
    const context = makeArrowGPUSQLSpillContext(
      device,
      {orders: streamLeft ? stream(orders) : orders, scores: stream(scores)},
      {
        batchRows: 1,
        join: {tileRows: 1, pairCapacity: 1, partitions: 2, pageRows: 1, payloadSpill},
        order: {
          runRows: 1,
          outputRows: 2,
          spillPageRows: 1,
          mergeFanIn: 2,
          ...(streamLeft ? {payloadSpill} : {})
        }
      }
    );
    const sql =
      'SELECT l.id AS id, r.score AS score FROM orders l LEFT JOIN scores r ON l.key = r.lookup ORDER BY score DESC NULLS LAST, id LIMIT 5 OFFSET 1';
    const plan = context.query(sql);
    const expected = queryArrowSQL(
      sql,
      new Map([
        ['orders', orders],
        ['scores', scores]
      ])
    );
    const output = [];
    for await (const batch of plan.execute()) {
      expect(batch.numRows).toBeLessThanOrEqual(2);
      output.push(...Array.from(batch, row => row.toJSON()));
    }
    expect(output).toEqual(Array.from(expected, row => row.toJSON()));
    for await (const batch of plan.execute()) {
      expect(batch.numRows).toBe(2);
      break;
    }
    expect(sourceExecutions).toBe(streamLeft ? 4 : 2);
    expect(closed).toBe(sourceExecutions);
    expect(projectedWrites).toBeGreaterThan(6);
    const remaining = [];
    for await (const entry of directory.values()) remaining.push(entry.name);
    expect(remaining).toEqual([]);
  } finally {
    await root.removeEntry(directoryName, {recursive: true});
  }
});

test('merges UTF-8 spill pages stably across runs and releases pages on read failure', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const batches = Array.from({length: 7}, (_, index) => {
    const raw = new arrow.Table({
      id: arrow.vectorFromArray([index], new arrow.Int32()),
      label: arrow.vectorFromArray([index === 4 ? null : index === 1 ? 'a' : 'é'], new arrow.Utf8())
    });
    return encodeArrowGPUTextKeys({raw}, [[{table: 'raw', column: 'label'}]]).raw;
  });
  let failRead = false;
  let failDestroy = false;
  let reads = 0;
  let live = 0;
  const payloadSpill: ArrowGPUPayloadSpill = {
    async write(table) {
      const bytes = arrow.tableToIPC(table);
      live++;
      return {
        async read() {
          if (++reads === 3 && failRead) throw new Error('Injected payload read failure');
          return arrow.tableFromIPC(bytes);
        },
        destroy() {
          if (failDestroy) {
            failDestroy = false;
            throw new Error('Injected retirement failure');
          }
          live--;
        }
      };
    }
  };
  const sort = () =>
    sortArrowBatchesWithGPU(device, batches, {
      keys: [{column: 'label', nulls: 'first'}],
      runRows: 1,
      spillPageRows: 2,
      outputRows: 3,
      mergeFanIn: 2,
      payloadSpill
    });
  const out = [];
  for await (const chunk of sort()) out.push(...Array.from(chunk.getChild('id') ?? []));
  expect(out).toEqual([4, 1, 0, 2, 3, 5, 6]);
  expect(live).toBe(0);
  reads = 0;
  failRead = true;
  await expect(async () => {
    for await (const _chunk of sort()) {
      // The third spill read fails before emitting any result.
    }
  }).rejects.toThrow('Injected payload read failure');
  expect(live).toBe(0);
  failRead = false;
  failDestroy = true;
  await expect(async () => {
    for await (const _chunk of sort()) {
      // Intermediate run retirement fails once before the final cleanup sweep.
    }
  }).rejects.toThrow('Injected retirement failure');
  expect(live).toBe(0);
});

test('serializes projected columns from a shared text codebook into OPFS payload pages', async () => {
  const device = await getWebGPUTestDevice();
  if (!device || !navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  const name = 'luma-text-spill-test-' + crypto.randomUUID();
  const directory = await root.getDirectoryHandle(name, {create: true});
  try {
    const raw = arrow.tableFromArrays({
      first: arrow.vectorFromArray(['b', 'a', 'é'], new arrow.Utf8()),
      second: arrow.vectorFromArray(['a', 'é', 'b'], new arrow.Utf8())
    });
    const {words} = encodeArrowGPUTextKeys({words: raw}, [
      [
        {table: 'words', column: 'first'},
        {table: 'words', column: 'second'}
      ]
    ]);
    const payloadSpill = makeArrowGPUPayloadOPFSSpill(directory);
    const context = makeArrowGPUSQLSpillContext(
      device,
      {words},
      {
        batchRows: 1,
        join: {tileRows: 1, pairCapacity: 1},
        order: {runRows: 1, spillPageRows: 1, mergeFanIn: 2, payloadSpill}
      }
    );
    const rows = [];
    for await (const table of context
      .query('SELECT first, second FROM words ORDER BY first')
      .execute())
      rows.push(...Array.from(table, row => row.toJSON()));
    expect(rows).toEqual([
      {first: 'a', second: 'é'},
      {first: 'b', second: 'a'},
      {first: 'é', second: 'b'}
    ]);
  } finally {
    await root.removeEntry(name, {recursive: true});
  }
});
