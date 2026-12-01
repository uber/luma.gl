// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {compileArrowGPUSQLUnnest} from '@luma.gl/graph/arrow';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {queryArrowSQL} from '@math.gl/sql/query';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

test('rejects LEFT JOIN UNNEST predicates other than ON TRUE through the shared parser', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const type = new arrow.List(new arrow.Field('item', new arrow.Int32()));
  const parents = new arrow.Table({items: arrow.vectorFromArray([[1]], type)});
  expect(() =>
    compileArrowGPUSQLUnnest(
      new GPUCommandGraph(device),
      'SELECT item FROM parents LEFT JOIN UNNEST(items) AS u(item) ON FALSE',
      {parents},
      {capacity: 1}
    )
  ).toThrow(/expected TRUE/);
});

test.each([
  'SELECT p.id AS parent, u.value AS value, u.position AS position FROM parents p CROSS JOIN UNNEST(p.items) WITH ORDINALITY AS u(value, position) WHERE u.value >= 2 ORDER BY value DESC LIMIT 2 OFFSET 1',
  'SELECT p.id AS parent, u.value AS value, u.position AS position FROM parents p LEFT JOIN UNNEST(p.items) WITH ORDINALITY AS u(value, position) ON TRUE ORDER BY parent, position',
  'SELECT p.id AS parent, SUM(CAST(u.value AS REAL)) AS total, COUNT(*) AS entries FROM parents p LEFT JOIN UNNEST(p.items) AS u(value) ON TRUE GROUP BY p.id HAVING SUM(CAST(u.value AS REAL)) >= 4 ORDER BY parent',
  'SELECT COUNT(*) AS entries, SUM(CAST(u.value AS REAL)) AS total FROM parents p CROSS JOIN UNNEST(p.items) AS u(value) WHERE u.value >= 2 HAVING COUNT(*) > 1'
])('matches math.gl Arrow SQL across batches for %s', async sql => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const type = new arrow.List(new arrow.Field('item', new arrow.Int32(), true));
  const items = arrow
    .vectorFromArray([[90], [10, null], []], type)
    .slice(1)
    .concat(arrow.vectorFromArray([null, [2, 4, 8]], type));
  const parents = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3, 4], new arrow.Uint32()),
    items
  });
  const reference = queryArrowSQL(sql, new Map([['parents', parents]]));
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    sql,
    {parents},
    {capacity: 16}
  );
  try {
    for (let replay = 0; replay < 2; replay++) {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      const result = await compiled.readArrow();
      expect(result.schema.fields.map(field => field.name)).toEqual(
        reference.schema.fields.map(field => field.name)
      );
      for (const field of reference.schema.fields) {
        expect(Array.from(result.getChild(field.name) ?? [])).toEqual(
          Array.from(reference.getChild(field.name) ?? [], value =>
            typeof value === 'bigint' ? Number(value) : value
          )
        );
      }
    }
  } finally {
    compiled.destroy();
  }
});

test.each([0, 3])('reports pre-SQL expansion overflow at capacity %s', async capacity => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const type = new arrow.List(new arrow.Field('item', new arrow.Int32(), true));
  const parents = new arrow.Table({
    items: arrow.vectorFromArray(
      [
        [1, 2],
        [3, 4]
      ],
      type
    )
  });
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    'SELECT COUNT(*) AS entries FROM parents CROSS JOIN UNNEST(items) AS u(value)',
    {parents},
    {capacity}
  );
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    const result = await compiled.readArrow();
    expect(Array.from(result.getChild('entries') ?? [])).toEqual([capacity]);
    const {buffer} = compiled.expansionCounts.data[0];
    const bytes = await (buffer instanceof Buffer ? buffer : buffer.buffer).readAsync(0, 8);
    expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 2))).toEqual([4, 1]);
  } finally {
    compiled.destroy();
  }
});

test('binds sliced map keys, nullable values, ordinality, and runtime parameters', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const mapType = new arrow.Map_(
    new arrow.Field(
      'entries',
      new arrow.Struct([
        new arrow.Field('key', new arrow.Int32(), false),
        new arrow.Field('value', new arrow.Float32(), true)
      ]),
      false
    )
  );
  const entries = arrow
    .vectorFromArray(
      [
        new Map([[99, 1]]),
        new Map([
          [2, 1.5],
          [3, null]
        ]),
        new Map()
      ],
      mapType
    )
    .slice(1);
  const parents = new arrow.Table({
    id: arrow.vectorFromArray([10, null], new arrow.Int32()),
    entries
  });
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    'SELECT p.id AS parent, m.key AS key, COALESCE(m.value, CAST(0 AS REAL)) AS value, m.position AS position FROM parents p LEFT JOIN UNNEST(p.entries) WITH ORDINALITY AS m(key, value, position) ON TRUE WHERE m.key IS NULL OR m.key >= :minimum',
    {parents},
    {capacity: 8, parameters: {minimum: 2}}
  );
  try {
    for (const [minimum, expected] of [
      [2, [2, 3, null]],
      [3, [3, null]]
    ] as const) {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {minimum});
      device.submit(encoder.finish());
      const result = await compiled.readArrow();
      expect(Array.from(result.getChild('key') ?? [])).toEqual(expected);
      expect(Array.from(result.getChild('parent') ?? [])).toEqual(
        expected.map(key => (key === null ? null : 10))
      );
      expect(Array.from(result.getChild('position') ?? [])).toEqual(
        expected.map(key => (key === null ? null : key - 1))
      );
      expect(Array.from(result.getChild('value') ?? [])).toEqual(
        expected.map(key => (key === 2 ? 1.5 : 0))
      );
    }
  } finally {
    compiled.destroy();
  }
});

test.each([
  new arrow.Utf8(),
  new arrow.Dictionary(new arrow.Utf8(), new arrow.Int8())
])('expands nullable %s children across slices and orders lexical values after GPU filtering', async itemType => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const list = new arrow.List(new arrow.Field('item', itemType, true));
  const items = arrow
    .vectorFromArray([['skip'], ['b', null], []], list)
    .slice(1)
    .concat(arrow.vectorFromArray([null, ['é', 'a']], list));
  const source = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3, 4], new arrow.Int16()),
    items
  });
  const sql =
    "SELECT p.id AS id, u.value AS value, u.position AS position FROM parents p LEFT JOIN UNNEST(p.items) WITH ORDINALITY AS u(value, position) ON TRUE WHERE u.value IS NULL OR u.value >= 'b' ORDER BY value NULLS LAST, id, position";
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    sql,
    {parents: source},
    {capacity: 12}
  );
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    const actual = await compiled.readArrow();
    const expected = queryArrowSQL(sql, new Map([['parents', source]]));
    for (const field of expected.schema.fields) {
      expect(Array.from(actual.getChild(field.name) ?? [])).toEqual(
        Array.from(expected.getChild(field.name) ?? [], value =>
          typeof value === 'bigint' ? Number(value) : value
        )
      );
    }
  } finally {
    compiled.destroy();
  }
});

test.each([
  'INNER',
  'LEFT'
])('combines lateral expansion with a downstream %s join and aggregation', async type => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const list = new arrow.List(new arrow.Field('item', new arrow.Int16(), true));
  const source = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3], new arrow.Int32()),
    items: arrow.vectorFromArray([[7, 8], []], list).concat(arrow.vectorFromArray([[7, 9]], list))
  });
  const scores = arrow.tableFromArrays({lookup: Int32Array.of(7, 8), score: Int32Array.of(4, 2)});
  const sql = `SELECT p.id AS id, COUNT(s.score) AS matches, COUNT(*) AS rows FROM parents p LEFT JOIN UNNEST(p.items) AS u(value) ON TRUE ${type} JOIN scores s ON u.value = s.lookup GROUP BY p.id ORDER BY id`;
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    sql,
    {parents: source, scores},
    {capacity: 16}
  );
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    const result = await compiled.readArrow();
    expect(Array.from(result.getChild('id') ?? [])).toEqual(type === 'INNER' ? [1, 3] : [1, 2, 3]);
    expect(Array.from(result.getChild('matches') ?? [])).toEqual(
      type === 'INNER' ? [2, 1] : [2, 0, 1]
    );
    expect(Array.from(result.getChild('rows') ?? [])).toEqual(
      type === 'INNER' ? [2, 1] : [2, 1, 2]
    );
  } finally {
    compiled.destroy();
  }
});

test('orders and paginates a right-side payload from an expanded wildcard projection', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const list = new arrow.List(new arrow.Field('item', new arrow.Uint8(), true));
  const parents = new arrow.Table({
    id: arrow.vectorFromArray([1, 2], new arrow.Int32()),
    items: arrow.vectorFromArray([[7, 8], [9]], list)
  });
  const scores = arrow.tableFromArrays({lookup: Uint32Array.of(7, 8), score: Int32Array.of(4, 2)});
  const sql =
    'SELECT * FROM parents p CROSS JOIN UNNEST(p.items) AS u(value) LEFT JOIN scores s ON u.value = s.lookup ORDER BY s.score DESC NULLS LAST LIMIT 2 OFFSET 1';
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    sql,
    {parents, scores},
    {capacity: 8}
  );
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    const result = await compiled.readArrow();
    expect(Array.from(result, row => row.toJSON())).toEqual([
      {id: 1, value: 8, lookup: 8, score: 2},
      {id: 2, value: 9, lookup: null, score: null}
    ]);
  } finally {
    compiled.destroy();
  }
});

test('shares lexical text lookup keys and qualifies colliding wildcard names', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const list = new arrow.List(new arrow.Field('item', new arrow.Utf8(), true));
  const parents = new arrow.Table({
    id: arrow.vectorFromArray([1, 2], new arrow.Int32()),
    labels: arrow.vectorFromArray([['é', 'b'], ['missing']], list)
  });
  const lookup = new arrow.Table({
    id: arrow.vectorFromArray([7, 8, 9], new arrow.Int32()),
    label: arrow.vectorFromArray(
      ['é', 'a', 'b'],
      new arrow.Dictionary(new arrow.Utf8(), new arrow.Int8())
    )
  });
  const sql = `SELECT * FROM parents p CROSS JOIN UNNEST(p.labels) AS u(value)
    LEFT JOIN lookup l ON u.value = l.label ORDER BY p.id, u.value`;
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    sql,
    {parents, lookup},
    {capacity: 8}
  );
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    const result = await compiled.readArrow();
    expect(Array.from(result, row => row.toJSON())).toEqual([
      {id: 1, value: 'b', 'l.id': 9, label: 'b'},
      {id: 1, value: 'é', 'l.id': 7, label: 'é'},
      {id: 2, value: 'missing', 'l.id': null, label: null}
    ]);
  } finally {
    compiled.destroy();
  }
});

test('bounds a composite repeated-key join after LEFT UNNEST without joining unpublished rows', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const list = new arrow.List(new arrow.Field('item', new arrow.Int16(), true));
  const parents = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3, 4], new arrow.Int32()),
    region: arrow.vectorFromArray([2, 2, 2, 3], new arrow.Int32()),
    items: arrow.vectorFromArray([[7, 8], [], [null], [7]], list)
  });
  const scores = arrow.tableFromArrays({
    lookup: Int32Array.of(7, 7, 7, 8),
    region: Int32Array.of(2, 3, 2, 2),
    score: Int32Array.of(30, 90, 10, 20)
  });
  const sql = `SELECT p.id AS id, COUNT(s.score) AS matches, COUNT(*) AS rows
    FROM parents p LEFT JOIN UNNEST(p.items) AS u(value) ON TRUE
    LEFT JOIN scores s ON u.value = s.lookup AND p.region = s.region
    GROUP BY p.id ORDER BY id`;
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    sql,
    {parents, scores},
    {capacity: 12, join: {capacity: 5, maxIndexRows: 2, strategy: 'indexed'}}
  );
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    const result = await compiled.readArrow();
    expect(Array.from(result.getChild('id') ?? [])).toEqual([1, 2, 3]);
    expect(Array.from(result.getChild('matches') ?? [])).toEqual([3, 0, 0]);
    expect(Array.from(result.getChild('rows') ?? [])).toEqual([3, 1, 1]);
    const buffer = compiled.pairCounts?.data[0].buffer;
    if (!(buffer instanceof Buffer)) throw new Error('Expected a GPU count buffer');
    const bytes = await buffer.readAsync(0, 12);
    expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 3))).toEqual([6, 5, 1]);
  } finally {
    compiled.destroy();
  }
});

test('correlates two sibling expansions in parent and child order and retains LEFT null rows', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const numbers = new arrow.List(new arrow.Field('item', new arrow.Int32(), true));
  const labels = new arrow.List(new arrow.Field('item', new arrow.Utf8(), true));
  const parents = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3], new arrow.Int32()),
    numbers: arrow.vectorFromArray([[7, 8], [], [9]], numbers),
    labels: arrow.vectorFromArray([['b', 'a'], ['unused'], null], labels)
  });
  const sql = `SELECT p.id AS id, u.number AS number, v.label AS label, v.position AS position
    FROM parents p CROSS JOIN UNNEST(p.numbers) AS u(number)
    LEFT JOIN UNNEST(p.labels) WITH ORDINALITY AS v(label, position) ON TRUE
    ORDER BY id, number, position`;
  const compiled = compileArrowGPUSQLUnnest(
    new GPUCommandGraph(device),
    sql,
    {parents},
    {capacity: 6, secondaryCapacity: 8, join: {capacity: 12, maxIndexRows: 2, strategy: 'indexed'}}
  );
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    expect(compiled.secondaryExpansionCounts).toBeDefined();
    const result = await compiled.readArrow();
    expect(Array.from(result, row => row.toJSON())).toEqual([
      {id: 1, number: 7, label: 'b', position: 1},
      {id: 1, number: 7, label: 'a', position: 2},
      {id: 1, number: 8, label: 'b', position: 1},
      {id: 1, number: 8, label: 'a', position: 2},
      {id: 3, number: 9, label: null, position: null}
    ]);
  } finally {
    compiled.destroy();
  }
});
