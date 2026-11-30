// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  encodeArrowGPUTextKeys,
  makeArrowTableFromGPUAnalyticsTable,
  makeGPUAnalyticsTableFromArrowTable
} from '@luma.gl/graph/arrow';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {
  CompiledGPUDataFrameGlobalSort,
  CompiledGPUDataFrameGroupedAggregation,
  CompiledGPUDataFrameJoin,
  CompiledGPUDataFrameUnionAll,
  GPUDataFrame
} from '@luma.gl/graph/gpu-dataframe';
import {GPUSQLContext} from '@luma.gl/graph/gpu-sql';
import {queryArrowSQL} from '@math.gl/sql/query';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

/** UTF-8 ordering differs from UTF-16 ordering for these two suffixes. */
const BMP = '\ue000';
const ASTRAL = '\u{10000}';

/** Input types and codes differ, and left values include multiple slices and nulls. */
function makeTextCatalog() {
  const utf8 = new arrow.Utf8();
  const leftLabels = arrow
    .vectorFromArray(['skip', 'é', 'apple', null], utf8)
    .slice(1)
    .concat(arrow.vectorFromArray([ASTRAL, BMP, 'apple', 'UNION'], utf8));
  const rightLabels = arrow.vectorFromArray(
    [ASTRAL, 'apple', 'é', 'only-right'],
    new arrow.Dictionary(utf8, new arrow.Int8())
  );
  const left = new arrow.Table({
    id: arrow.vectorFromArray([1, 2, 3, 4, 5, 6, 7], new arrow.Int32()),
    label: leftLabels
  });
  const right = new arrow.Table({
    score: arrow.vectorFromArray([10, 20, 30, 40], new arrow.Int32()),
    key: rightLabels
  });
  return {left_records: left, right_records: right};
}

test('encodes one lexical dictionary without changing source schemas or source batches', () => {
  const catalog = makeTextCatalog();
  const normalized = encodeArrowGPUTextKeys(catalog, [
    [
      {table: 'left_records', column: 'label'},
      {table: 'right_records', column: 'key'}
    ]
  ]);
  const {left_records: left, right_records: right} = normalized;
  expect(left.batches.map(batch => batch.numRows)).toEqual(
    catalog.left_records.batches.map(batch => batch.numRows)
  );
  expect(left.batches[0].data.children[0]).toBe(catalog.left_records.batches[0].data.children[0]);
  expect(catalog.left_records.getChild('label')?.type).toBeInstanceOf(arrow.Utf8);
  expect(Array.from(left.getChild('label') ?? [])).toEqual(
    Array.from(catalog.left_records.getChild('label') ?? [])
  );
  expect(Array.from(right.getChild('key') ?? [])).toEqual(
    Array.from(catalog.right_records.getChild('key') ?? [])
  );
  for (const data of [
    ...(left.getChild('label')?.data ?? []),
    ...(right.getChild('key')?.data ?? [])
  ]) {
    expect(Array.from(data.dictionary ?? [])).toEqual([
      'UNION',
      'apple',
      'only-right',
      'é',
      BMP,
      ASTRAL
    ]);
  }
});

test('keeps the shared dictionary on schema-only tables', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const catalog = makeTextCatalog();
  const empty = new arrow.Table(
    new arrow.Schema([new arrow.Field('key', new arrow.Utf8(), true)]),
    []
  );
  const encoded = encodeArrowGPUTextKeys({...catalog, empty}, [
    [
      {table: 'left_records', column: 'label'},
      {table: 'empty', column: 'key'}
    ]
  ]);
  const frame = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(device, encoded.empty),
    ownership: 'owned'
  });
  try {
    expect(frame.batches).toHaveLength(0);
    expect(frame.dictionaries.key).toEqual({
      ordered: true,
      values: ['UNION', 'apple', 'é', BMP, ASTRAL]
    });
  } finally {
    frame.destroy();
  }
});

test.each([
  "SELECT id, label AS tag FROM left_records ORDER BY CASE WHEN label = 'apple' THEN 0 ELSE 1 END, id",
  "SELECT label AS tag, COUNT(*) AS entries FROM left_records GROUP BY label HAVING tag = 'apple' OR tag = 'é' ORDER BY tag",
  "SELECT label AS tag, COUNT(*) AS entries FROM left_records GROUP BY label ORDER BY CASE WHEN tag = 'apple' THEN 0 ELSE 1 END, tag",
  "SELECT id, label FROM left_records WHERE label >= 'book' ORDER BY label, id",
  "SELECT id, label FROM left_records WHERE 'b' > label ORDER BY label, id",
  "SELECT id, label FROM left_records WHERE label IN ('apple', 'UNION', NULL) ORDER BY label, id",
  "SELECT id, label FROM left_records WHERE label NOT IN ('missing', NULL) ORDER BY label, id",
  "SELECT id, label FROM left_records WHERE label != 'missing' ORDER BY label DESC LIMIT 3 OFFSET 1",
  "SELECT label, COUNT(*) AS entries FROM left_records WHERE label >= 'a' GROUP BY label ORDER BY label",
  "SELECT l.id AS id, r.key AS tag FROM left_records l LEFT JOIN right_records r ON l.label = r.key ORDER BY CASE WHEN tag = 'apple' THEN 0 ELSE 1 END, id",
  'SELECT l.id AS id, r.score AS score, r.key AS key FROM left_records l LEFT JOIN right_records r ON l.label = r.key ORDER BY id',
  "SELECT l.id AS id, r.score AS score FROM left_records l LEFT JOIN right_records r ON l.label = r.key WHERE r.key >= 'apple' ORDER BY id",
  "SELECT l.label AS label, COUNT(*) AS entries FROM left_records l INNER JOIN right_records r ON l.label = r.key WHERE r.key >= 'apple' GROUP BY l.label ORDER BY l.label",
  "SELECT label FROM left_records WHERE label != 'UNION' UNION ALL SELECT key FROM right_records ORDER BY label LIMIT 5 OFFSET 2"
])('matches math.gl for text SQL %s', async sql => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const catalog = makeTextCatalog();
  const normalized = encodeArrowGPUTextKeys(catalog, [
    [
      {table: 'left_records', column: 'label'},
      {table: 'right_records', column: 'key'}
    ]
  ]);
  const reference = queryArrowSQL(sql, new Map(Object.entries(normalized)));
  const frames = Object.fromEntries(
    Object.entries(normalized).map(([name, table]) => [
      name,
      new GPUDataFrame({...makeGPUAnalyticsTableFromArrowTable(device, table), ownership: 'owned'})
    ])
  );
  try {
    const compiled = new GPUSQLContext(frames).query(sql).compile(new GPUCommandGraph(device));
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      const selection =
        (compiled instanceof CompiledGPUDataFrameGlobalSort ||
          compiled instanceof CompiledGPUDataFrameGroupedAggregation ||
          compiled instanceof CompiledGPUDataFrameJoin ||
          compiled instanceof CompiledGPUDataFrameUnionAll) &&
        compiled.globalRowIndices
          ? {
              globalRowIndices: compiled.globalRowIndices,
              globalSelectedCount: compiled.globalSelectedCount
            }
          : {rowIndices: compiled.rowIndices, selectedCounts: compiled.selectedCounts};
      const output = await makeArrowTableFromGPUAnalyticsTable({
        table: compiled.table,
        validity: compiled.validity,
        dictionaries: compiled.dictionaries,
        ...selection
      });
      for (const {name} of reference.schema.fields) {
        expect(Array.from(output.getChild(name) ?? [])).toEqual(
          Array.from(reference.getChild(name) ?? [], value =>
            typeof value === 'bigint' ? Number(value) : value
          )
        );
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const frame of Object.values(frames)) frame.destroy();
  }
});
