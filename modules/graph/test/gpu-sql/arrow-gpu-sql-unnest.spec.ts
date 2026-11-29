// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {compileArrowGPUSQLUnnest} from '@luma.gl/graph/arrow';
import {GPUCommandGraph} from '@luma.gl/graph/gpu-core';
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
