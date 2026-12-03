// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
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
  GPUDataFrame
} from '@luma.gl/graph/gpu-dataframe';
import {
  compileGPUSQLGeneralJoin,
  GPUSQLGeneralJoinQuery,
  type CompiledGPUSQLGeneralJoin,
  type GPUSQLGeneralJoinContribution
} from '@luma.gl/graph/gpu-sql';
import {queryArrowSQL} from '@math.gl/sql/query';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

const compositeOn = 'ON l.key = r.lookup AND r.region = l.region';
const fixture = () => {
  const ints = (values: (number | null)[]) => arrow.vectorFromArray(values, new arrow.Int32());
  const left = new arrow.Table({
    id: ints([1, 2, 3, 4, 5]),
    key: ints([7, 7]).concat(ints([7, 9, null])),
    region: ints([1, 2, 1, 1, 1])
  });
  const right = new arrow.Table({
    lookup: ints([7, 7]).concat(ints([7, 7, null])),
    region: ints([1, 2, 1, 1, 1]),
    reward: ints([10, 20, 30, null, 100])
  });
  return {left_records: left, right_records: right};
};

const joinCases = [
  {
    sql:
      'SELECT l.id AS id, r.reward AS reward FROM left_records l LEFT JOIN right_records r ' +
      compositeOn,
    expected: [
      [1, 1, 1, 2, 3, 3, 3, 4, 5],
      [10, 30, null, 20, 10, 30, null, null, null]
    ],
    capacity: 16,
    counts: [9, 9, 0]
  },
  {
    sql:
      'SELECT l.id AS id, r.reward AS reward FROM left_records l INNER JOIN right_records r ' +
      compositeOn +
      ' WHERE r.reward IS NOT NULL ORDER BY reward DESC, id LIMIT 3 OFFSET 1',
    expected: [
      [3, 2, 1],
      [30, 20, 10]
    ],
    capacity: 16,
    counts: [7, 7, 0]
  },
  {
    sql:
      'SELECT l.id AS id, r.reward AS reward FROM left_records l LEFT JOIN right_records r ' +
      compositeOn,
    expected: [
      [1, 1, 1, 2],
      [10, 30, null, 20]
    ],
    capacity: 4,
    counts: [9, 4, 1]
  },
  {
    sql:
      'SELECT l.region AS region, SUM(CAST(r.reward AS REAL)) AS points, COUNT(*) AS entries FROM left_records l LEFT JOIN right_records r ' +
      compositeOn +
      ' GROUP BY l.region HAVING COUNT(*) >= 2 ORDER BY points DESC',
    expected: [[1], [80], [8]],
    capacity: 16,
    counts: [9, 9, 0]
  },
  {
    sql:
      'SELECT l.region AS area, COUNT(*) AS entries FROM left_records l INNER JOIN right_records r ' +
      compositeOn +
      ' GROUP BY area ORDER BY area',
    expected: [
      [1, 2],
      [6, 1]
    ],
    capacity: 16,
    counts: [7, 7, 0]
  },
  {
    sql: 'SELECT COUNT(*) AS entries FROM left_records l INNER JOIN right_records r ' + compositeOn,
    expected: [[0]],
    capacity: 0,
    counts: [7, 0, 1]
  },
  {
    sql: 'SELECT region FROM left_records l SEMI JOIN right_records r ' + compositeOn,
    expected: [[1, 2, 1]],
    capacity: 8,
    counts: [3, 3, 0]
  },
  {
    sql: 'SELECT l.id AS id FROM left_records l ANTI JOIN right_records r ' + compositeOn,
    expected: [[4, 5]],
    capacity: 8,
    counts: [2, 2, 0]
  }
];
test('general joins contribute ordered, grouped, and aggregate results over one enclosing graph', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const frames = Object.fromEntries(
    Object.entries(fixture()).map(([name, table]) => [
      name,
      new GPUDataFrame({...makeGPUAnalyticsTableFromArrowTable(device, table), ownership: 'owned'})
    ])
  );
  const graph = new GPUCommandGraph(device);
  const readback = device.createBuffer({byteLength: 128, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  try {
    const makeQuery = (sql: string, capacity: number) =>
      new GPUSQLGeneralJoinQuery(sql, frames, {capacity});
    graph.add(makeQuery(joinCases[1].sql, 16), {id: 'ranked'});
    graph.add(makeQuery(joinCases[3].sql, 16), {id: 'grouped'});
    graph.add(
      makeQuery(
        'SELECT COUNT(*) AS entries FROM left_records l LEFT JOIN right_records r ' + compositeOn,
        4
      ),
      {id: 'aggregate'}
    );
    graph.add(
      makeQuery(
        'SELECT l.id AS id FROM left_records l LEFT JOIN right_records r ' +
          compositeOn +
          ' LIMIT 2 OFFSET 2',
        16
      ),
      {id: 'page'}
    );
    const ranked = graph.getContribution<GPUSQLGeneralJoinContribution>('ranked');
    const grouped = graph.getContribution<GPUSQLGeneralJoinContribution>('grouped');
    const aggregate = graph.getContribution<GPUSQLGeneralJoinContribution>('aggregate');
    const page = graph.getContribution<GPUSQLGeneralJoinContribution>('page');
    expect(ranked.explanation.execution).toBe('global-sort');
    expect(grouped.explanation.execution).toBe('observed-grouping');
    expect(aggregate.explanation.execution).toBe('global-aggregation');
    expect(page.explanation.execution).toBe('source-page');
    if (
      !('ordering' in ranked.result) ||
      !ranked.result.ordering ||
      !('ordering' in grouped.result) ||
      !grouped.result.ordering ||
      !('rowIndices' in page.result)
    ) {
      throw new Error('Expected SQL ordering and page selection');
    }
    expect(aggregate.rowCounts.capacity).toBe(4);
    const sources = [
      [ranked.result.getColumn('id').values.data[0], 64],
      [ranked.result.ordering.rowIndices.data[0], 4],
      [grouped.result.ordering.selectedCounts.data[0], 4],
      [grouped.result.getColumn('region').values.data[0], 4],
      [aggregate.result.getColumn('entries').values.data[0], 4],
      [aggregate.rowCounts.requiredLow, 4],
      [aggregate.rowCounts.published, 4],
      [aggregate.rowCounts.overflow, 4],
      [page.result.rowIndices.data[0], 8],
      [page.result.getColumn('id').values.data[0], 16]
    ] as const;
    const destination = graph.importBuffer(
      {
        id: 'readback',
        byteLength: readback.byteLength,
        usage: readback.usage
      },
      readback
    );
    graph.addCopyPass({
      id: 'consume-general-join-results',
      resources: [
        ...sources.map(([buffer]) => ({buffer, usage: 'copy-source' as const})),
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) => {
          let offset = 0;
          for (const [source, size] of sources) {
            commandEncoder.copyBufferToBuffer({
              sourceBuffer: getBuffer(source),
              sourceOffset: source.byteOffset,
              destinationBuffer: getBuffer(destination),
              destinationOffset: offset,
              size
            });
            offset += size;
          }
        }
      })
    });
    for (const frame of Object.values(frames)) frame.destroy();
    const compiled = graph.compile();
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {parameters: {}});
      device.submit(encoder.finish());
      const bytes = await readback.readAsync();
      const words = new Uint32Array(bytes.buffer, bytes.byteOffset);
      expect(words[words[16]]).toBe(3);
      expect(words[17]).toBe(1);
      expect(words[18]).toBe(1);
      expect(Array.from(words.slice(19, 23))).toEqual([4, 9, 4, 1]);
      expect([words[25 + words[23]], words[25 + words[24]]]).toEqual([1, 2]);
    } finally {
      compiled.destroy();
    }
    expect(() => aggregate.result.getColumn('entries')).toThrow(/destroyed/);
  } finally {
    graph.destroy();
    readback.destroy();
    for (const frame of Object.values(frames)) frame.destroy();
  }
});

test.each(
  joinCases.flatMap(example =>
    ['tiled', 'indexed'].map(strategy => ({
      ...example,
      strategy: strategy as 'tiled' | 'indexed'
    }))
  )
)('executes bounded $strategy GPU SQL $sql', async ({
  sql,
  expected,
  capacity,
  counts,
  strategy
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const frames = Object.fromEntries(
    Object.entries(fixture()).map(([name, table]) => [
      name,
      new GPUDataFrame({...makeGPUAnalyticsTableFromArrowTable(device, table), ownership: 'owned'})
    ])
  );
  const compiled = compileGPUSQLGeneralJoin(new GPUCommandGraph(device), sql, frames, {
    capacity,
    strategy
  });
  expect(compiled.strategy).toBe(strategy);
  // Compiled pair leases retain both source tables across execution.
  for (const frame of Object.values(frames)) frame.destroy();
  try {
    for (let execution = 0; execution < 2; execution++) {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      const output = await readGeneralJoinResult(compiled);
      expect(
        output.schema.fields.map(field => Array.from(output.getChild(field.name) ?? []))
      ).toEqual(expected);
      const {buffer} = compiled.pairCounts.data[0];
      const bytes = await (buffer instanceof Buffer ? buffer : buffer.buffer).readAsync(0, 12);
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 3))).toEqual(counts);
    }
  } finally {
    compiled.destroy();
  }
});

test('matches math.gl for repeated text keys, named parameters, and a null-extended right projection', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const left_records = arrow.tableFromArrays({
    id: Int32Array.of(1, 2, 3, 4),
    label: arrow.vectorFromArray(['b', 'b', 'missing', null], new arrow.Utf8())
  });
  const right_records = arrow.tableFromArrays({
    code: arrow.vectorFromArray(['b', 'b', 'a'], new arrow.Utf8()),
    amount: Int32Array.of(3, 5, 2)
  });
  const catalog = encodeArrowGPUTextKeys({left_records, right_records}, [
    [
      {table: 'left_records', column: 'label'},
      {table: 'right_records', column: 'code'}
    ]
  ]);
  const frames = Object.fromEntries(
    Object.entries(catalog).map(([name, table]) => [
      name,
      new GPUDataFrame({...makeGPUAnalyticsTableFromArrowTable(device, table), ownership: 'owned'})
    ])
  );
  const sql =
    "SELECT l.id AS id, r.code AS code, r.amount AS amount FROM left_records l LEFT JOIN right_records r ON l.label = r.code WHERE r.code IS NULL OR (r.code = 'b' AND r.amount >= :minimum) ORDER BY id, amount";
  const compiled = compileGPUSQLGeneralJoin(new GPUCommandGraph(device), sql, frames, {
    capacity: 8,
    parameters: {minimum: 3}
  });
  try {
    for (const minimum of [3, 5]) {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {minimum});
      device.submit(encoder.finish());
      const output = await readGeneralJoinResult(compiled);
      const reference = queryArrowSQL(sql, new Map(Object.entries(catalog)), {
        parameters: {minimum}
      });
      for (const {name} of reference.schema.fields) {
        expect(Array.from(output.getChild(name) ?? [])).toEqual(
          Array.from(reference.getChild(name) ?? [])
        );
      }
    }
  } finally {
    compiled.destroy();
    for (const frame of Object.values(frames)) frame.destroy();
  }
});

test.each([
  false,
  true
])('gathers packed vectors and preserves the schema when the right is empty (%s)', async empty => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const vectorType = new arrow.FixedSizeList(2, new arrow.Field('component', new arrow.Float32()));
  const left = new arrow.Table({
    label: arrow.vectorFromArray([1, 2], new arrow.Int32()),
    xy: arrow.vectorFromArray(
      [
        [1, 2],
        [3, 4]
      ],
      vectorType
    )
  });
  const right = new arrow.Table({
    key: arrow.vectorFromArray([1, 1], new arrow.Int32()),
    uv: arrow.vectorFromArray(
      [
        [5, 6],
        [7, 8]
      ],
      vectorType
    )
  });
  const frames = Object.fromEntries(
    Object.entries({left_records: left, right_records: empty ? right.slice(0, 0) : right}).map(
      ([name, table]) => [
        name,
        new GPUDataFrame({
          ...makeGPUAnalyticsTableFromArrowTable(device, table),
          ownership: 'owned'
        })
      ]
    )
  );
  try {
    const compiled = compileGPUSQLGeneralJoin(
      new GPUCommandGraph(device),
      'SELECT l.xy AS xy, r.uv AS uv FROM left_records l LEFT JOIN right_records r ON l.label = r.key',
      frames,
      {capacity: 4}
    );
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      const output = await readGeneralJoinResult(compiled);
      expect(Array.from(output.getChild('xy') ?? [], value => Array.from(value))).toEqual(
        empty
          ? [
              [1, 2],
              [3, 4]
            ]
          : [
              [1, 2],
              [1, 2],
              [3, 4]
            ]
      );
      expect(Array.from(output.getChild('uv') ?? [], value => value && Array.from(value))).toEqual(
        empty ? [null, null] : [[5, 6], [7, 8], null]
      );
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const frame of Object.values(frames)) frame.destroy();
  }
});

test('automatically indexes a larger right relation while preserving repeated right key order', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const left = arrow.tableFromArrays({key: Int32Array.of(5, 7, -9, 301)});
  const right = arrow.tableFromArrays({
    lookup: Int32Array.from({length: 1024}, (_, index) => index % 512),
    payload: Int32Array.from({length: 1024}, (_, index) => index)
  });
  const batched = new arrow.Table(right.schema, [
    right.slice(0, 511).batches[0],
    right.slice(511).batches[0]
  ]);
  const frames = Object.fromEntries(
    Object.entries({left_records: left, right_records: batched}).map(([name, table]) => [
      name,
      new GPUDataFrame({...makeGPUAnalyticsTableFromArrowTable(device, table), ownership: 'owned'})
    ])
  );
  try {
    const compiled = compileGPUSQLGeneralJoin(
      new GPUCommandGraph(device),
      'SELECT l.key AS key, r.payload AS payload FROM left_records l LEFT JOIN right_records r ON l.key = r.lookup',
      frames,
      {capacity: 16}
    );
    try {
      expect(compiled.strategy).toBe('indexed');
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      const output = await readGeneralJoinResult(compiled);
      expect(Array.from(output.getChild('key') ?? [])).toEqual([5, 5, 7, 7, -9, 301, 301]);
      expect(Array.from(output.getChild('payload') ?? [])).toEqual([
        5,
        517,
        7,
        519,
        null,
        301,
        813
      ]);
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const frame of Object.values(frames)) frame.destroy();
  }
});

test('verifies complete tuples within a shared indexed hash interval', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  // These two distinct tuples collide under the staged uint32 hash.
  const left = arrow.tableFromArrays({
    first: Uint32Array.of(56074),
    second: Uint32Array.of(951355279)
  });
  const right = arrow.tableFromArrays({
    first: Uint32Array.of(67680, 56074, 67680, 56074),
    second: Uint32Array.of(3500509948, 951355279, 3500509948, 951355279),
    marker: Uint32Array.of(1, 2, 3, 4)
  });
  const frames = Object.fromEntries(
    Object.entries({left_records: left, right_records: right}).map(([name, table]) => [
      name,
      new GPUDataFrame({...makeGPUAnalyticsTableFromArrowTable(device, table), ownership: 'owned'})
    ])
  );
  try {
    const compiled = compileGPUSQLGeneralJoin(
      new GPUCommandGraph(device),
      'SELECT r.marker AS marker FROM left_records l INNER JOIN right_records r ON l.first = r.first AND l.second = r.second',
      frames,
      {capacity: 4, strategy: 'indexed'}
    );
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      const output = await readGeneralJoinResult(compiled);
      expect(Array.from(output.getChild('marker') ?? [])).toEqual([2, 4]);
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const frame of Object.values(frames)) frame.destroy();
  }
});

test.each([
  false,
  true
])('matches Float32 and integer keys without rounding either side (%s)', async reverse => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const integers = arrow.tableFromArrays({
    key: Int32Array.of(16777216, 16777217, -1, 0),
    id: Int32Array.of(1, 2, 3, 4)
  });
  const floats = arrow.tableFromArrays({
    key: Float32Array.of(16777216, -1, -0, 1.5, 16777216),
    id: Int32Array.of(10, 11, 12, 13, 14)
  });
  const tables = {
    left_records: reverse ? floats : integers,
    right_records: reverse ? integers : floats
  };
  const frames = Object.fromEntries(
    Object.entries(tables).map(([name, table]) => [
      name,
      new GPUDataFrame({...makeGPUAnalyticsTableFromArrowTable(device, table), ownership: 'owned'})
    ])
  );
  const sql =
    'SELECT l.id AS left_id, r.id AS right_id FROM left_records l LEFT JOIN right_records r ON l.key = r.key ORDER BY left_id, right_id';
  try {
    const compiled = compileGPUSQLGeneralJoin(new GPUCommandGraph(device), sql, frames, {
      capacity: 10,
      strategy: 'indexed'
    });
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      const actual = await readGeneralJoinResult(compiled);
      const expected = queryArrowSQL(sql, new Map(Object.entries(tables)));
      for (const column of ['left_id', 'right_id']) {
        expect(Array.from(actual.getChild(column) ?? [])).toEqual(
          Array.from(expected.getChild(column) ?? [])
        );
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const frame of Object.values(frames)) frame.destroy();
  }
});

/** Uses the shared SQL route's readback contract. */
function readGeneralJoinResult(compiled: CompiledGPUSQLGeneralJoin) {
  const {result, explanation} = compiled;
  const columns = {
    table: result.table,
    validity: result.validity,
    dictionaries: result.dictionaries
  };
  if (
    (result instanceof CompiledGPUDataFrameGlobalSort ||
      result instanceof CompiledGPUDataFrameGroupedAggregation) &&
    result.globalRowIndices
  ) {
    return makeArrowTableFromGPUAnalyticsTable({
      ...columns,
      globalRowIndices: result.globalRowIndices,
      globalSelectedCount: result.globalSelectedCount
    });
  }
  if (explanation.execution === 'global-aggregation' && !explanation.having && !explanation.page) {
    return makeArrowTableFromGPUAnalyticsTable(columns);
  }
  return makeArrowTableFromGPUAnalyticsTable({
    ...columns,
    rowIndices: result.rowIndices,
    selectedCounts: result.selectedCounts
  });
}
