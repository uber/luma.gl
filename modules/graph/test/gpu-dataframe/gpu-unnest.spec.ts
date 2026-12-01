// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  compileGPUUnnestFromArrow,
  gpuUnnestFromArrow,
  makeArrowTableFromGPUAnalyticsTable,
  type ArrowGPUUnnestContribution
} from '@luma.gl/graph/arrow';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {getViewElementOffset} from '../../src/gpu-core/graph-data-view-utils';
import type {GPUDataFrameQueryParameters} from '@luma.gl/graph/gpu-dataframe';
import {addGPUAnalyticsWordPass} from '../../src/gpu-dataframe/gpu-analytics-compiler-utils';
import {queryArrowSQL} from '@math.gl/sql/query';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

test.each([
  {type: 'cross', capacity: 8, counts: [4, 0], command: 'CROSS', tail: ''},
  {type: 'left', capacity: 8, counts: [6, 0], command: 'LEFT', tail: 'ON TRUE'},
  {type: 'left', capacity: 4, counts: [6, 1], command: 'LEFT', tail: 'ON TRUE'},
  {type: 'left', capacity: 0, counts: [6, 1], command: 'LEFT', tail: 'ON TRUE'}
] as const)('expands sliced Arrow lists with $type semantics and capacity $capacity', async example => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const listType = new arrow.List(new arrow.Field('item', new arrow.Int32(), true));
  const first = arrow.vectorFromArray([[99], [10, null], []], listType).slice(1);
  const second = arrow.vectorFromArray([null, [-7, 20], [99]], listType).slice(0, 2);
  const values = first.concat(second);
  const parents = new arrow.Table({
    id: arrow.vectorFromArray([0, 1, 2, 3], new arrow.Uint32()),
    items: values
  });
  const reference = queryArrowSQL(
    `SELECT p.id AS parentIndex, u.value AS value, u.position AS ordinality FROM parents p ${example.command} JOIN UNNEST(p.items) WITH ORDINALITY AS u(value, position) ${example.tail}`,
    new Map([['parents', parents]])
  );
  const compiled = compileGPUUnnestFromArrow(new GPUCommandGraph(device), values, {
    capacity: example.capacity,
    type: example.type
  });
  try {
    for (let execution = 0; execution < 2; execution++) {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      const output = await makeArrowTableFromGPUAnalyticsTable(compiled);
      for (const name of ['parentIndex', 'value', 'ordinality']) {
        expect(Array.from(output.getChild(name) ?? [])).toEqual(
          Array.from(reference.getChild(name) ?? []).slice(0, example.capacity)
        );
      }
      const {buffer} = compiled.counts.data[0];
      const bytes = await (buffer instanceof Buffer ? buffer : buffer.buffer).readAsync(0, 8);
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 2))).toEqual(
        example.counts
      );
    }
  } finally {
    compiled.destroy();
  }
});

test('expands nullable fixed-size Arrow lists using sliced child offsets', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const type = new arrow.FixedSizeList(2, new arrow.Field('item', new arrow.Float32(), true));
  const values = arrow.vectorFromArray([[99, 98], null, [1.25, null]], type).slice(1);
  const compiled = compileGPUUnnestFromArrow(new GPUCommandGraph(device), values, {
    capacity: 6,
    type: 'left'
  });
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    const result = await makeArrowTableFromGPUAnalyticsTable(compiled);
    expect(Array.from(result.getChild('parentIndex') ?? [])).toEqual([0, 1, 1]);
    expect(Array.from(result.getChild('ordinality') ?? [])).toEqual([null, 1, 2]);
    expect(Array.from(result.getChild('value') ?? [])).toEqual([null, 1.25, null]);
  } finally {
    compiled.destroy();
  }
});

test('expands numeric Arrow maps with key, value, and ordinality', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const type = new arrow.Map_(
    new arrow.Field(
      'entries',
      new arrow.Struct([
        new arrow.Field('key', new arrow.Int32(), false),
        new arrow.Field('value', new arrow.Float32(), true)
      ]),
      false
    )
  );
  const values = arrow.vectorFromArray(
    [
      new Map([
        [2, 1.5],
        [-3, null]
      ]),
      new Map(),
      null
    ],
    type
  );
  const compiled = compileGPUUnnestFromArrow(new GPUCommandGraph(device), values, {
    capacity: 4,
    type: 'left'
  });
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder);
    device.submit(encoder.finish());
    const result = await makeArrowTableFromGPUAnalyticsTable(compiled);
    expect(Array.from(result.getChild('key') ?? [])).toEqual([2, -3, null, null]);
    expect(Array.from(result.getChild('value') ?? [])).toEqual([1.5, null, null, null]);
    expect(Array.from(result.getChild('ordinality') ?? [])).toEqual([1, 2, null, null]);
  } finally {
    compiled.destroy();
  }
});

test('consumes bounded Arrow expansions and their GPU counts in one graph', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();

  const listType = new arrow.List(new arrow.Field('item', new arrow.Uint32(), true));
  const collection = arrow
    .vectorFromArray([[10, 90], []], listType)
    .concat(arrow.vectorFromArray([null, [7, 20]], listType));

  using graph = new GPUCommandGraph<GPUDataFrameQueryParameters>(device);
  graph
    .add(gpuUnnestFromArrow, {id: 'capped', collection, capacity: 1})
    .add(gpuUnnestFromArrow, {id: 'left', collection, type: 'left', capacity: 8});
  const summaries = [];
  const outputBuffers = [];
  try {
    for (const id of ['capped', 'left']) {
      const result = graph.getContribution<ArrowGPUUnnestContribution>(id);
      const {values, validity} = result.getColumn('value');
      const {published, requiredLow, overflow, capacity} = result.rowCounts;
      expect(capacity).toBe(id === 'capped' ? 1 : 8);
      expect(result.rowCounts.requiredHigh).toBeUndefined();
      expect(validity).toBeDefined();
      const output = result.table.gpuVectors.value.data[0].buffer;
      outputBuffers.push(output);
      const summary = device.createBuffer({
        byteLength: 16,
        usage: Buffer.STORAGE | Buffer.COPY_SRC
      });
      summaries.push(summary);
      const handle = graph.importBuffer(
        {id: id + '-summary', byteLength: summary.byteLength, usage: summary.usage},
        summary
      );
      addGPUAnalyticsWordPass(
        graph,
        id + '-summarize',
        1,
        {
          values: {view: values, access: 'read'},
          validity: {view: validity!, access: 'read'},
          rowIds: {view: result.rowIndices, access: 'read'},
          selected: {view: published, access: 'read'},
          required: {view: requiredLow, access: 'read'},
          overflow: {view: overflow, access: 'read'},
          summary: {
            view: graph.createDataView(handle, {format: 'uint32', length: 4}),
            access: 'write'
          }
        },
        `
var total = 0u;
for (var row = 0u; row < selected[0]; row++) {
  let rowId = rowIds[row];
  if (validity[rowId] != 0u) { total += values[rowId]; }
}
summary[0] = total;
summary[1] = selected[0];
summary[2] = required[${getViewElementOffset(requiredLow)}u];
summary[3] = overflow[${getViewElementOffset(overflow)}u];
`
      );
    }

    using compiled = graph.compile();
    const encoder = device.createCommandEncoder();
    try {
      compiled.encode(encoder, {parameters: {}});
      device.submit(encoder.finish());
      const results = await Promise.all(
        summaries.map(async buffer => {
          const bytes = await buffer.readAsync();
          return Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 4));
        })
      );
      expect(results).toEqual([
        [10, 1, 4, 1],
        [127, 6, 6, 0]
      ]);
    } finally {
      encoder.destroy();
    }
    compiled.destroy();
    expect(outputBuffers.every(buffer => buffer.destroyed)).toBe(true);
  } finally {
    for (const summary of summaries) summary.destroy();
  }
});
