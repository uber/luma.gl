// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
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
import {
  ABS,
  ACOS,
  ASIN,
  ATAN,
  ATAN2,
  COS,
  DEGREES,
  EXP,
  LN,
  LOG10,
  MOD,
  POWER,
  RADIANS,
  ROUND,
  SIGN,
  SIN,
  SQRT,
  TAN
} from '@math.gl/sql/math-functions';
import {queryArrowSQL} from '@math.gl/sql/query';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

/** Shared source rows, including equal sort keys in different batches. */
const samples = new arrow.Table([
  ...makeSamples([1, 2, 3], [null, -2.5, -0.75]).batches,
  ...makeSamples([4, 5, 6], [1.5, 3.75, 1.5]).batches
]);

/** Queries with independently specified expectations for the shared SQL subset. */
const queries = [
  {
    name: 'IN keeps matches when the list contains null',
    sql: 'SELECT id FROM samples WHERE score IN (-2.5, 1.5, NULL)',
    expectedIdentifiers: [2, 4, 6]
  },
  {
    name: 'NOT IN excludes unknown results',
    sql: 'SELECT id FROM samples WHERE score NOT IN (1.5, NULL)',
    expectedIdentifiers: []
  },
  {
    name: 'CASE uses parameter defaults and preserves null output',
    sql: 'SELECT id, CASE WHEN score > :threshold THEN ROUND(score) ELSE NULL END AS result FROM samples',
    expectedIdentifiers: [1, 2, 3, 4, 5, 6],
    expectedValues: [null, null, null, 2, 4, 2]
  },
  {
    name: 'COALESCE fills a null with a named parameter',
    sql: 'SELECT id, COALESCE(score, :fallback) AS result FROM samples',
    expectedIdentifiers: [1, 2, 3, 4, 5, 6],
    expectedValues: [99, -2.5, -0.75, 1.5, 3.75, 1.5]
  },
  {
    name: 'integer CAST truncates toward zero on in-range inputs',
    sql: 'SELECT id, CAST(score AS INTEGER) AS result FROM samples',
    expectedIdentifiers: [1, 2, 3, 4, 5, 6],
    expectedValues: [null, -2, 0, 1, 3, 1]
  },
  {
    name: 'ordered pagination retains stable ties across batches',
    sql: 'SELECT id, ABS(score) AS result FROM samples ORDER BY result DESC NULLS LAST LIMIT 3 OFFSET 1',
    expectedIdentifiers: [2, 4, 6],
    expectedValues: [2.5, 1.5, 1.5]
  }
];

test.each(queries)('$name', async ({sql, expectedIdentifiers, expectedValues}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const parameters = {threshold: 0, fallback: 99};
  const expected = queryArrowSQL(sql, new Map([['samples', samples]]), {
    parameters,
    functions: [ABS, ROUND]
  });
  const actual = await executeGPUQuery(device, samples, sql, parameters);

  expect(Array.from(expected.getChild('id') ?? [])).toEqual(expectedIdentifiers);
  if (expectedValues) {
    expect(Array.from(expected.getChild('result') ?? [])).toEqual(expectedValues);
  }
  expect(actual.schema.fields.map(field => [field.name, String(field.type)])).toEqual(
    expected.schema.fields.map(field => [field.name, String(field.type)])
  );
  for (const field of expected.schema.fields) {
    expect(Array.from(actual.getChild(field.name) ?? [])).toEqual(
      Array.from(expected.getChild(field.name) ?? [])
    );
  }
});

test('GPU SQL tracks integer CAST overflow for TRY', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4], [4294967296, -1.5, -0.75, null]);
  const sql = 'SELECT CAST(score AS UINT32) AS result FROM samples';

  expect(() => queryArrowSQL(sql, new Map([['samples', input]]))).toThrow(/overflow/i);
  const output = await executeGPUQuery(device, input, sql);
  expect(output.getChild('result')?.type).toBeInstanceOf(arrow.Uint32);
  expect(Array.from(output.getChild('result') ?? [])).toEqual([null, null, 0, null]);
  const fallbackSQL = 'SELECT TRY(CAST(score AS UINT32), 7) AS result FROM samples';
  const reference = queryArrowSQL(fallbackSQL, new Map([['samples', input]]));
  const fallback = await executeGPUQuery(device, input, fallbackSQL);
  expect(Array.from(fallback.getChild('result') ?? [])).toEqual(
    Array.from(reference.getChild('result') ?? [])
  );
});

test.each([
  {
    sql: 'SELECT TRY(CAST(id AS INTEGER), -7) AS result FROM samples',
    expected: [2147483647, -7, -7]
  },
  {
    sql: 'SELECT CAST(4294967295 AS UINT32) AS result FROM samples',
    expected: [4294967295, 4294967295, 4294967295]
  },
  {
    sql: 'SELECT TRY(CAST(4294967296 AS UINT32), 7) AS result FROM samples',
    expected: [7, 7, 7]
  }
])('matches exact integer bounds with $sql', async ({sql, expected}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([2147483647, 2147483648, 4294967295], [0, 0, 0]);
  const reference = queryArrowSQL(sql, new Map([['samples', input]]));
  const output = await executeGPUQuery(device, input, sql);
  expect(Array.from(reference.getChild('result') ?? [])).toEqual(expected);
  expect(Array.from(output.getChild('result') ?? [])).toEqual(expected);
});

test('replays exact integer casts of named parameters without losing error or null status', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1], [0]);
  const sql =
    'SELECT TRY(CAST(:signed AS INTEGER), -7) AS signed, TRY(CAST(:unsigned AS UINT32), 7) AS unsigned FROM samples';
  const frame = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(device, input),
    ownership: 'owned'
  });
  try {
    const plan = new GPUSQLContext({samples: frame}).query(sql, {
      parameters: {signed: 2147483647, unsigned: 4294967295}
    });
    const result = plan.compile(new GPUCommandGraph(device));
    try {
      for (const [parameters, expected] of [
        [{signed: 2147483647, unsigned: 4294967295}, [2147483647, 4294967295]],
        [{signed: 2147483648, unsigned: 4294967296}, [-7, 7]],
        [{signed: -2147483648, unsigned: -0.75}, [-2147483648, 0]],
        [{signed: null, unsigned: null}, [null, null]]
      ] as const) {
        const encoder = device.createCommandEncoder();
        result.encode(encoder, parameters);
        device.submit(encoder.finish());
        const output = await makeArrowTableFromGPUAnalyticsTable({
          table: result.table,
          validity: result.validity,
          rowIndices: result.rowIndices,
          selectedCounts: result.selectedCounts
        });
        expect([output.getChild('signed')?.get(0), output.getChild('unsigned')?.get(0)]).toEqual(
          expected
        );
        const reference = queryArrowSQL(sql, new Map([['samples', input]]), {parameters});
        expect([
          reference.getChild('signed')?.get(0),
          reference.getChild('unsigned')?.get(0)
        ]).toEqual(expected);
      }
    } finally {
      result.destroy();
    }
  } finally {
    frame.destroy();
  }
});

/** Float32 domains and finite values shared with math.gl Arrow. */
const domainFunctions = [
  {name: 'SQRT', implementation: SQRT, scores: [0, 4, -1, null]},
  {name: 'LN', implementation: LN, scores: [1, 4, 0, null]},
  {name: 'LOG10', implementation: LOG10, scores: [1, 100, -1, null]},
  {name: 'ASIN', implementation: ASIN, scores: [-1, 1, 2, null]},
  {name: 'ACOS', implementation: ACOS, scores: [-1, 1, -2, null]}
];

test.each(domainFunctions)('$name agrees on valid inputs and writes null for invalid rows', async ({
  name,
  implementation,
  scores
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4, 5, 6], [...scores, Infinity, NaN]);
  const projection = 'SELECT ' + name + '(score) AS result FROM samples';
  const catalog = new Map([['samples', input]]);
  const options = {functions: [implementation]};
  const reference = queryArrowSQL(projection + ' WHERE id <= 2', catalog, options);
  expect(() => queryArrowSQL(projection, catalog, options)).toThrow(/invalid argument/i);
  const output = await executeGPUQuery(device, input, projection);
  const result = output.getChild('result');
  expect(result?.type).toBeInstanceOf(arrow.Float32);
  for (const index of [0, 1]) {
    expect(result?.get(index)).toBeCloseTo(reference.getChild('result')?.get(index), 5);
  }
  expect(result?.get(2)).toBeNull();
  expect(result?.get(3)).toBeNull();
  expect(result?.get(4)).toBeNull();
  expect(result?.get(5)).toBeNull();
});

// WGSL allows 2^-11 absolute error for f32 sin/cos on [-pi, pi].
const trigTolerance = 2 ** -11 + 2 ** -24;
test.each([
  {name: 'SIN', implementation: SIN, tolerance: trigTolerance},
  {name: 'COS', implementation: COS, tolerance: trigTolerance},
  // tan inherits error from sin(x) / cos(x), bounded here for |x| <= 0.75.
  {name: 'TAN', implementation: TAN, tolerance: 0.0014},
  {name: 'ATAN', implementation: ATAN, tolerance: 0.000005},
  {name: 'EXP', implementation: EXP, tolerance: 0.000005}
])('$name matches math.gl Arrow on finite inputs and preserves nulls', async ({
  name,
  implementation,
  tolerance
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4, 5, 6], [-0.75, 0, 0.75, null, Infinity, NaN]);
  const sql = `SELECT ${name}(score) AS result FROM samples`;
  const reference = queryArrowSQL(sql + ' WHERE id <= 3', new Map([['samples', input]]), {
    functions: [implementation]
  });
  const result = (await executeGPUQuery(device, input, sql)).getChild('result');
  expect(result?.type).toBeInstanceOf(arrow.Float32);
  for (const index of [0, 1, 2]) {
    const actual = result?.get(index);
    expect(typeof actual).toBe('number');
    expect(Math.abs(actual - reference.getChild('result')?.get(index))).toBeLessThanOrEqual(
      tolerance
    );
  }
  expect(Array.from(result ?? []).slice(3)).toEqual([null, null, null]);
});

test('EXP returns null when its Float32 result would overflow', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4], [88, 88.72283935546875, 100, -105]);
  const output = await executeGPUQuery(device, input, 'SELECT EXP(score) AS result FROM samples');
  const result = output.getChild('result');
  expect(result?.get(0) / Math.exp(88)).toBeCloseTo(1, 5);
  expect(Array.from(result ?? []).slice(1)).toEqual([null, null, 0]);
});

test('SIGN preserves each scalar format and nulls', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([0, 1, 2, 3], [-2.5, 0, 3.75, null]);
  const sql = `SELECT SIGN(score) AS float_sign, SIGN(CAST(score AS INTEGER)) AS int_sign,
                      SIGN(id) AS uint_sign FROM samples`;
  const reference = queryArrowSQL(sql, new Map([['samples', input]]), {functions: [SIGN]});
  const actual = await executeGPUQuery(device, input, sql);
  expect(actual.schema.fields.map(field => String(field.type))).toEqual([
    'Float32',
    'Int32',
    'Uint32'
  ]);
  for (const field of actual.schema.fields) {
    expect(Array.from(actual.getChild(field.name) ?? [])).toEqual(
      Array.from(reference.getChild(field.name) ?? [])
    );
  }
  expect(Array.from(actual.getChild('uint_sign') ?? [])).toEqual([0, 1, 1, 1]);
});

test('angle conversions agree with Arrow SQL and reject invalid Float32 inputs', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4, 5, 6, 7], [-0.75, 0, 0.75, null, Infinity, NaN, -6e36]);
  const sql = 'SELECT DEGREES(score) AS degrees, RADIANS(score) AS radians FROM samples';
  const reference = queryArrowSQL(sql + ' WHERE id <= 3', new Map([['samples', input]]), {
    functions: [DEGREES, RADIANS]
  });
  const actual = await executeGPUQuery(device, input, sql);
  for (const name of ['degrees', 'radians']) {
    const values = actual.getChild(name);
    expect(values?.type).toBeInstanceOf(arrow.Float32);
    for (const index of [0, 1, 2]) {
      expect(values?.get(index)).toBeCloseTo(reference.getChild(name)?.get(index), 5);
    }
    expect(Array.from(values ?? []).slice(3, 6)).toEqual([null, null, null]);
  }
  expect(actual.getChild('degrees')?.get(6)).toBeNull();
  expect(actual.getChild('radians')?.get(6) / ((-6e36 * Math.PI) / 180)).toBeCloseTo(1, 5);
});

test.each([
  {page: 'LIMIT 3 OFFSET 1', expected: [6, 5, 2]},
  {page: 'OFFSET 4', expected: [3, 1]},
  {page: 'LIMIT 2 OFFSET 6', expected: []}
])('agrees with Arrow SQL on a computed multi-key sort with $page', async ({page, expected}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const sql = `SELECT id, SIGN(score) AS direction FROM samples
               ORDER BY direction DESC NULLS LAST,
                        RADIANS(score) + :threshold ASC NULLS LAST ${page}`;
  const parameters = {threshold: -0.01};
  // The Arrow executor binds sort keys by column name.
  const referenceSql = `SELECT id, SIGN(score) AS direction,
                               RADIANS(score) + :threshold AS angle
                        FROM samples ORDER BY direction DESC NULLS LAST,
                                              angle ASC NULLS LAST ${page}`;
  const reference = queryArrowSQL(referenceSql, new Map([['samples', samples]]), {
    functions: [SIGN, RADIANS],
    parameters
  });
  expect(Array.from(reference.getChild('id') ?? [])).toEqual(expected);
  const result = await executeGPUQuery(device, samples, sql, parameters);
  expect(result.schema.fields.map(field => field.name)).toEqual(['id', 'direction']);
  expect(Array.from(result.getChild('id') ?? [])).toEqual(expected);
  expect(Array.from(result.getChild('direction') ?? [])).toEqual(
    Array.from(reference.getChild('direction') ?? [])
  );
});

test('ATAN2 agrees with Arrow SQL on quadrants and axes across batches', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const rows = arrow.tableFromArrays({
    id: new Uint32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    y: arrow.vectorFromArray([1, 1, -1, -1, 1, -1, 0, 0, 0, null, Infinity], new arrow.Float32()),
    x: arrow.vectorFromArray([1, -1, -1, 1, 0, 0, -1, 1, 0, 1, 1], new arrow.Float32())
  });
  const input = new arrow.Table([...rows.slice(0, 4).batches, ...rows.slice(4).batches]);
  const sql = 'SELECT ATAN2(y, x) AS result FROM samples';
  const reference = queryArrowSQL(sql + ' WHERE id <= 8', new Map([['samples', input]]), {
    functions: [ATAN2]
  });
  const output = await executeGPUQuery(device, input, sql);
  const result = output.getChild('result');
  expect(result?.type).toBeInstanceOf(arrow.Float32);
  const referenceAngles = reference.getChild('result');
  for (let index = 0; index < 4; index++) {
    const angle = referenceAngles?.get(index);
    // WGSL allows 4096 ULP for atan2 with normal inputs in this range.
    const tolerance = 4097 * 2 ** (Math.floor(Math.log2(Math.abs(angle))) - 23);
    expect(Math.abs(result?.get(index) - angle)).toBeLessThanOrEqual(tolerance);
  }
  expect(Array.from(result ?? []).slice(4, 8)).toEqual(Array.from(referenceAngles ?? []).slice(4));
  expect(Array.from(result ?? []).slice(8)).toEqual([null, null, null]);
  expect(output.batches.map(batch => batch.numRows)).toEqual([4, 7]);
});

test('integer MOD preserves sign and format and returns null for a zero divisor', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = arrow.tableFromArrays({
    id: new Uint32Array([1, 2, 3, 4, 5, 6]),
    dividend: arrow.vectorFromArray([-7, 7, -2147483648, 3, null, 7], new arrow.Int32()),
    divisor: arrow.vectorFromArray([3, -3, -1, 0, 2, null], new arrow.Int32()),
    unsigned_value: new Uint32Array([7, 1, 4294967295, 3, 3, 7]),
    unsigned_divisor: new Uint32Array([3, 3, 2, 0, 2, 2])
  });
  for (const {operands, type, expected} of [
    {operands: 'dividend, divisor', type: arrow.Int32, expected: [-1, 1, 0, null, null, null]},
    {
      operands: 'unsigned_value, unsigned_divisor',
      type: arrow.Uint32,
      expected: [1, 1, 1, null, 1, 1]
    }
  ]) {
    const sql = `SELECT MOD(${operands}) AS result FROM samples`;
    const reference = queryArrowSQL(sql + ' WHERE id <= 3', new Map([['samples', input]]), {
      functions: [MOD]
    });
    const output = await executeGPUQuery(device, input, sql);
    const values = output.getChild('result');
    expect(values?.type).toBeInstanceOf(type);
    expect(Array.from(values ?? []).slice(0, 3)).toEqual(
      Array.from(reference.getChild('result') ?? [])
    );
    expect(Array.from(values ?? [])).toEqual(expected);
  }
});

test('Float32 MOD agrees with Arrow SQL across batches and exponent ranges', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const smallestSubnormal = 2 ** -149;
  const smallestNormal = 2 ** -126;
  const largestFinite = (2 - 2 ** -23) * 2 ** 127;
  const rows = arrow.tableFromArrays({
    dividend: new Float32Array([
      7.75,
      -7.75,
      -1,
      -8,
      -0,
      largestFinite,
      -largestFinite,
      7 * smallestSubnormal,
      smallestNormal,
      smallestSubnormal,
      1
    ]),
    divisor: new Float32Array([
      2.5,
      -2.5,
      4,
      2,
      1,
      0.375,
      3 * smallestSubnormal,
      3 * smallestSubnormal,
      3 * smallestSubnormal,
      smallestNormal,
      largestFinite
    ])
  });
  const input = new arrow.Table([...rows.slice(0, 5).batches, ...rows.slice(5).batches]);
  const sql = 'SELECT MOD(dividend, divisor) AS result FROM samples';
  const reference = queryArrowSQL(sql, new Map([['samples', input]]), {functions: [MOD]});
  const actual = await executeGPUQuery(device, input, sql);
  expect(actual.getChild('result')?.type).toBeInstanceOf(arrow.Float32);
  expect(Array.from(actual.getChild('result') ?? [])).toEqual(
    Array.from(reference.getChild('result') ?? [])
  );
  expect(actual.batches.map(batch => batch.numRows)).toEqual([5, 6]);
});

test('Float32 MOD returns null for both signed zeros, nulls, and nonfinite inputs', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = arrow.tableFromArrays({
    dividend: arrow.vectorFromArray([1, 1, 1, null, Infinity, 1, NaN, 1], new arrow.Float32()),
    divisor: arrow.vectorFromArray([0, -0, null, 1, 1, Infinity, 1, NaN], new arrow.Float32())
  });
  const actual = await executeGPUQuery(
    device,
    input,
    'SELECT MOD(dividend, divisor) AS result FROM samples'
  );
  expect(Array.from(actual.getChild('result') ?? [])).toEqual(Array(8).fill(null));
});

test.each([
  {page: 'LIMIT 3 OFFSET 1', expected: [3, 4, 5]},
  {page: 'OFFSET 4', expected: [6]},
  {page: 'LIMIT 0', expected: []},
  {page: 'LIMIT 3 OFFSET 20', expected: []}
])('pages filtered source rows across batches with $page', async ({page, expected}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const sql = `SELECT id FROM samples WHERE score IS NOT NULL ${page}`;
  const reference = queryArrowSQL(sql, new Map([['samples', samples]]));
  const result = await executeGPUQuery(device, samples, sql);
  expect(Array.from(reference.getChild('id') ?? [])).toEqual(expected);
  expect(Array.from(result.getChild('id') ?? [])).toEqual(expected);
});

test('source-order paging preserves the schema of a table without batches', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const empty = new arrow.Table(samples.schema);
  const result = await executeGPUQuery(device, empty, 'SELECT id FROM samples LIMIT 2 OFFSET 1');
  expect(result.schema.fields.map(field => field.name)).toEqual(['id']);
  expect(result.batches).toHaveLength(0);
});

test('POWER and TRY agree with Arrow for valid, invalid, and null inputs', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = arrow.tableFromArrays({
    base: arrow.vectorFromArray([-2, -2, 0, 0, null, 4, 2], new arrow.Float32()),
    exponent: new Float32Array([3, 0.5, 0, -1, 2, -0.5, 128])
  });
  const sql = 'SELECT TRY(POWER(base, exponent), -77) AS result FROM samples';
  const result = await executeGPUQuery(device, input, sql);
  const reference = queryArrowSQL(sql, new Map([['samples', input.slice(0, 6)]]), {
    functions: [POWER]
  });
  expect(Array.from(reference.getChild('result') ?? [])).toEqual([-8, -77, 1, -77, null, 0.5]);
  const values = Array.from(result.getChild('result') ?? []);
  expect(values.slice(1, 5)).toEqual([-77, 1, -77, null]);
  expect(values[0]).toBeCloseTo(-8, 4);
  expect(values[5]).toBeCloseTo(0.5, 5);
  expect(values[6]).toEqual(-77);
});

test('TRY only substitutes for checked math errors', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3], [-1, null, 4]);
  const sql = 'SELECT TRY(SQRT(score), 9) AS result FROM samples';
  const reference = queryArrowSQL(sql, new Map([['samples', input]]), {functions: [SQRT]});
  const result = await executeGPUQuery(device, input, sql);
  expect(Array.from(reference.getChild('result') ?? [])).toEqual([9, null, 2]);
  expect(Array.from(result.getChild('result') ?? [])).toEqual([9, null, 2]);
});

test('TRY propagates nested math errors only from selected CASE branches', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4], [-1, -1, null, 4]);
  const sql = `SELECT TRY(CASE WHEN CAST(id AS REAL) = 1 THEN 5
                             ELSE ABS(SQRT(score)) + 1 END, 9) AS result FROM samples`;
  const expected = queryArrowSQL(sql, new Map([['samples', input]]), {functions: [ABS, SQRT]});
  const result = await executeGPUQuery(device, input, sql);
  expect(Array.from(expected.getChild('result') ?? [])).toEqual([5, 9, null, 3]);
  expect(Array.from(result.getChild('result') ?? [])).toEqual([5, 9, null, 3]);
});

test('Boolean TRY can recover a predicate or preserve an unknown result', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4], [-1, null, 0, 4]);
  const sql = 'SELECT id FROM samples WHERE TRY(SQRT(score) > 0, TRUE)';
  const reference = queryArrowSQL(sql, new Map([['samples', input]]), {functions: [SQRT]});
  const result = await executeGPUQuery(device, input, sql);
  expect(Array.from(reference.getChild('id') ?? [])).toEqual([1, 4]);
  expect(Array.from(result.getChild('id') ?? [])).toEqual([1, 4]);
});

test.each([
  'COALESCE(SQRT(score), 1)',
  'CASE WHEN SQRT(score) IS NULL THEN 1 ELSE 2 END'
])('TRY distinguishes checked errors from null handling in %s', async expression => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2], [-1, null]);
  const sql = `SELECT TRY(${expression}, 9) AS result FROM samples`;
  const reference = queryArrowSQL(sql, new Map([['samples', input]]), {functions: [SQRT]});
  const result = await executeGPUQuery(device, input, sql);
  expect(Array.from(reference.getChild('result') ?? [])).toEqual([9, 1]);
  expect(Array.from(result.getChild('result') ?? [])).toEqual([9, 1]);
});

test('binds quoted dotted columns separately from table-qualified columns', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = arrow.tableFromArrays({
    'samples.score': Float32Array.of(9, 5, 2),
    score: Float32Array.of(3, 4, 8)
  });
  const output = await executeGPUQuery(
    device,
    input,
    'SELECT "samples.score", samples.score FROM samples WHERE samples."samples.score" > samples.score ORDER BY "samples.score"'
  );
  expect(Array.from(output.getChild('samples.score') ?? [])).toEqual([5, 9]);
  expect(Array.from(output.getChild('score') ?? [])).toEqual([4, 3]);
});

test('sorts by hidden source and computed keys without publishing either key', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const orderedQueries = [
    {clause: 'score DESC NULLS LAST', expectedIdentifiers: [4, 6, 3]},
    {clause: 'ABS(score) DESC NULLS LAST', expectedIdentifiers: [2, 4, 6]}
  ];
  for (const {clause, expectedIdentifiers} of orderedQueries) {
    const result = await executeGPUQuery(
      device,
      samples,
      'SELECT id FROM samples ORDER BY ' + clause + ' LIMIT 3 OFFSET 1'
    );
    expect(result.schema.fields.map(field => field.name)).toEqual(['id']);
    expect(Array.from(result.getChild('id') ?? [])).toEqual(expectedIdentifiers);
  }
});

test.each([
  'INNER',
  'LEFT'
] as const)('%s JOIN agrees with math.gl on right payloads, nulls, and joined arithmetic', async joinType => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const rightRows = makeSamples([5, 2, 4, 9], [null, 6, 3, 100]);
  const right = new arrow.Table([
    ...rightRows.slice(0, 1).batches,
    ...rightRows.slice(1, 4).batches
  ]);
  const sql = `SELECT l.id AS id, r.score AS right_score,
                        l.score + r.score AS combined
                 FROM samples AS l ${joinType} JOIN payloads AS r ON l.id = r.id`;
  const reference = queryArrowSQL(
    sql,
    new Map([
      ['samples', samples],
      ['payloads', right]
    ])
  );
  const actual = await executeGPUQuery(device, samples, sql, undefined, right);
  const rows = (table: arrow.Table) =>
    Array.from(table, row => [row.id, row.right_score, row.combined]);
  expect(rows(reference)).toEqual(
    joinType === 'INNER'
      ? [
          [2, 6, 3.5],
          [4, 3, 4.5],
          [5, null, null]
        ]
      : [
          [1, null, null],
          [2, 6, 3.5],
          [3, null, null],
          [4, 3, 4.5],
          [5, null, null],
          [6, null, null]
        ]
  );
  expect(rows(actual)).toEqual(rows(reference));
  expect(actual.schema.fields.map(field => [field.name, String(field.type)])).toEqual(
    reference.schema.fields.map(field => [field.name, String(field.type)])
  );
  expect(actual.batches.map(batch => batch.numRows)).toEqual(
    joinType === 'INNER' ? [1, 2] : [3, 3]
  );
});

test('GROUP BY agrees with math.gl on nullable keys and ordered pagination', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const sql = `SELECT score, COUNT(*) AS row_count, COUNT(score) AS known
               FROM samples GROUP BY score
               ORDER BY row_count DESC, score ASC NULLS LAST LIMIT 4 OFFSET 1`;
  const reference = queryArrowSQL(sql, new Map([['samples', samples]]));
  const actual = await executeGPUQuery(device, samples, sql);
  const rows = (table: arrow.Table) =>
    Array.from(table, row => [row.score, Number(row.row_count), Number(row.known)]);
  expect(rows(reference)).toEqual([
    [-2.5, 1, 1],
    [-0.75, 1, 1],
    [3.75, 1, 1],
    [null, 1, 0]
  ]);
  expect(rows(actual)).toEqual(rows(reference));
  expect(actual.schema.fields.map(field => field.name)).toEqual(
    reference.schema.fields.map(field => field.name)
  );
});

test.each([
  {predicate: 'total > 0 AND known = 5', tail: 'ORDER BY COUNT(score) LIMIT 1', expected: [3.5]},
  {predicate: 'total > 0 AND known = 5', tail: 'ORDER BY 1 LIMIT 0', expected: []},
  {predicate: 'known = 5', tail: 'OFFSET 1', expected: []},
  {predicate: 'total < 0', tail: '', expected: []},
  {predicate: 'total > NULL', tail: '', expected: []}
])('global HAVING matches Arrow execution for $predicate $tail', async ({
  predicate,
  tail,
  expected
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const referenceInput = queryArrowSQL(
    'SELECT SUM(score) AS total, COUNT(score) AS known FROM samples',
    new Map([['samples', samples]])
  );
  // The installed math.gl version predates HAVING. Execute the same stages through Arrow SQL.
  const reference = queryArrowSQL(
    `SELECT total FROM aggregated WHERE ${predicate} ${tail.replace('COUNT(score)', 'total').replace('ORDER BY 1', 'ORDER BY total')}`,
    new Map([['aggregated', referenceInput]])
  );
  const actual = await executeGPUQuery(
    device,
    samples,
    `SELECT SUM(score) AS total FROM samples HAVING ${predicate.replace('known', 'COUNT(score)')} ${tail}`
  );
  expect(Array.from(reference.getChild('total') ?? [])).toEqual(expected);
  expect(Array.from(actual.getChild('total') ?? [])).toEqual(expected);
  expect(actual.schema.fields.map(field => field.name)).toEqual(['total']);
});

test('global HAVING retains the empty-input aggregate row when COUNT is zero', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const empty = new arrow.Table(samples.schema);
  const output = await executeGPUQuery(
    device,
    empty,
    'SELECT COUNT(*) AS total FROM samples HAVING COUNT(*) = 0'
  );
  expect(Array.from(output.getChild('total') ?? [])).toEqual([0]);
});

test('joined global HAVING can filter an alias with a hidden right aggregate', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const right = makeSamples([2, 4, 5], [6, 3, null]);
  const from = 'FROM samples l LEFT JOIN payloads r ON l.id = r.id';
  const aggregate = queryArrowSQL(
    `SELECT SUM(r.score) AS total, COUNT(r.score) AS known ${from}`,
    new Map([
      ['samples', samples],
      ['payloads', right]
    ])
  );
  const parameters = {minimum: 8};
  const reference = queryArrowSQL(
    'SELECT total FROM aggregated WHERE total > :minimum AND known = 2 LIMIT 1',
    new Map([['aggregated', aggregate]]),
    {parameters}
  );
  const result = await executeGPUQuery(
    device,
    samples,
    `SELECT SUM(r.score) AS total ${from} HAVING total > :minimum AND COUNT(r.score) = 2 LIMIT 1`,
    parameters,
    right
  );
  expect(Array.from(reference.getChild('total') ?? [])).toEqual([9]);
  expect(Array.from(result.getChild('total') ?? [])).toEqual([9]);
  expect(result.schema.fields.map(field => field.name)).toEqual(['total']);
});

test('unordered grouped pagination applies after HAVING', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4, 5], [1, 1, 2, 3, 3]);
  const aggregated = queryArrowSQL(
    'SELECT score, COUNT(*) AS total FROM samples GROUP BY score',
    new Map([['samples', input]])
  );
  const expected = queryArrowSQL(
    'SELECT score FROM aggregated WHERE total > 1 LIMIT 1 OFFSET 1',
    new Map([['aggregated', aggregated]])
  );
  const output = await executeGPUQuery(
    device,
    input,
    'SELECT score, COUNT(*) AS total FROM samples GROUP BY score HAVING total > 1 LIMIT 1 OFFSET 1'
  );
  expect(Array.from(output.getChild('score') ?? [])).toEqual(
    Array.from(expected.getChild('score') ?? [])
  );
  expect(Array.from(output.getChild('total') ?? [])).toEqual([2]);
});

test.each([
  {clause: 'ORDER BY COALESCE(r.score, 0) DESC, 1 ASC LIMIT 3 OFFSET 1', ordered: true},
  {clause: 'LIMIT 2 OFFSET 2', ordered: false}
])('GPU left join agrees with Arrow for $clause', async ({clause, ordered}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const right = makeSamples([2, 4, 5], [6, 3, null]);
  const from = 'FROM samples l LEFT JOIN payloads r ON l.id = r.id';
  const reference = queryArrowSQL(
    ordered
      ? `SELECT l.id AS id, COALESCE(r.score, 0) AS key ${from} ORDER BY key DESC, id ASC LIMIT 3 OFFSET 1`
      : `SELECT l.id AS id ${from} ${clause}`,
    new Map([
      ['samples', samples],
      ['payloads', right]
    ])
  );
  const result = await executeGPUQuery(
    device,
    samples,
    `SELECT l.id AS id ${from} ${clause}`,
    undefined,
    right
  );
  expect(Array.from(result.getChild('id') ?? [])).toEqual(
    Array.from(reference.getChild('id') ?? [])
  );
  expect(Array.from(result.getChild('id') ?? [])).toEqual(ordered ? [4, 1, 3] : [3, 4]);
  expect(result.schema.fields.map(field => field.name)).toEqual(['id']);
});

test('TRY catches MOD division by zero and does not replace a null dividend', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = makeSamples([1, 2, 3, 4], [1.5, null, 5, -3]);
  const sql = 'SELECT TRY(MOD(score, score - 1.5), 9) AS result FROM samples';
  const reference = queryArrowSQL(sql, new Map([['samples', input]]), {functions: [MOD]});
  const result = await executeGPUQuery(device, input, sql);
  expect(Array.from(reference.getChild('result') ?? [])).toEqual([9, null, 1.5, -3]);
  expect(Array.from(result.getChild('result') ?? [])).toEqual([9, null, 1.5, -3]);
});

test('key-only grouping deduplicates nullable keys across Arrow batches before pagination', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const reference = queryArrowSQL(
    'SELECT score, COUNT(*) AS total FROM samples GROUP BY score ORDER BY score ASC NULLS LAST LIMIT 3 OFFSET 1',
    new Map([['samples', samples]])
  );
  const result = await executeGPUQuery(
    device,
    samples,
    'SELECT score FROM samples GROUP BY score ORDER BY score ASC NULLS LAST LIMIT 3 OFFSET 1'
  );
  expect(result.schema.fields.map(field => field.name)).toEqual(['score']);
  expect(Array.from(result.getChild('score') ?? [])).toEqual(
    Array.from(reference.getChild('score') ?? [])
  );
  expect(Array.from(result.getChild('score') ?? [])).toEqual([-0.75, 1.5, 3.75]);
});

test('key-only dictionary grouping emits observed values and preserves dictionary readback', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const type = new arrow.Dictionary(new arrow.Utf8(), new arrow.Uint32(), 1);
  const bucket = new arrow.Vector([
    arrow.makeData({
      type,
      length: 3,
      data: Uint32Array.of(2, 0, 2),
      dictionary: arrow.vectorFromArray(['first', 'unused', 'last'], new arrow.Utf8())
    })
  ]);
  const result = await executeGPUQuery(
    device,
    arrow.tableFromArrays({bucket}),
    'SELECT bucket FROM samples GROUP BY bucket'
  );
  expect(Array.from(result.getChild('bucket') ?? []).sort()).toEqual(['first', 'last']);
});

test('grouped HAVING and ORDER BY use keys omitted from SELECT', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const reference = queryArrowSQL(
    'SELECT score, COUNT(*) AS total FROM samples WHERE score >= 0 GROUP BY score ORDER BY score DESC LIMIT 2',
    new Map([['samples', samples]])
  );
  const result = await executeGPUQuery(
    device,
    samples,
    'SELECT COUNT(*) AS total FROM samples s GROUP BY s.score HAVING s.score >= 0 ORDER BY s.score DESC LIMIT 2'
  );
  expect(result.schema.fields.map(field => field.name)).toEqual(['total']);
  expect(Array.from(result.getChild('total') ?? [])).toEqual(
    Array.from(reference.getChild('total') ?? [], Number)
  );
  expect(Array.from(result.getChild('total') ?? [])).toEqual([1, 2]);
});

test('grouped ORDER BY matches a hidden computed key', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const result = await executeGPUQuery(
    device,
    samples,
    'SELECT COUNT(*) AS total FROM samples GROUP BY FLOOR(score) ORDER BY FLOOR(score) DESC NULLS LAST LIMIT 1 OFFSET 1'
  );
  expect(result.schema.fields.map(field => field.name)).toEqual(['total']);
  expect(Array.from(result.getChild('total') ?? [])).toEqual([2]);
});

test('grouped HAVING uses a hidden computed key and ORDER BY uses a nested aggregate', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const actual = await executeGPUQuery(
    device,
    samples,
    'SELECT COUNT(*) AS total FROM samples GROUP BY FLOOR(score) HAVING FLOOR(score) >= 0 ORDER BY ABS(SUM(score) - 3) ASC, FLOOR(score) DESC LIMIT 1'
  );
  expect(actual.schema.fields.map(field => field.name)).toEqual(['total']);
  expect(Array.from(actual.getChild('total') ?? [])).toEqual([2]);
});

test('grouped ordering computes nullable expressions from output aliases', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const actual = await executeGPUQuery(
    device,
    samples,
    'SELECT score AS key FROM samples GROUP BY score ORDER BY ABS(key) DESC NULLS FIRST, key ASC LIMIT 3'
  );
  const reference = queryArrowSQL(
    'SELECT score, ABS(score) AS sort_key, COUNT(*) AS total FROM samples GROUP BY score, ABS(score) ORDER BY sort_key DESC NULLS FIRST, score ASC LIMIT 3',
    new Map([['samples', samples]]),
    {functions: [ABS]}
  );
  expect(actual.schema.fields.map(field => field.name)).toEqual(['key']);
  expect(Array.from(actual.getChild('key') ?? [])).toEqual(
    Array.from(reference.getChild('score') ?? [])
  );
  expect(Array.from(actual.getChild('key') ?? [])).toEqual([null, 3.75, -2.5]);
});

test('dense categorical grouping sorts by a computed aggregate expression', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const type = new arrow.Dictionary(new arrow.Utf8(), new arrow.Uint32(), 1);
  const bucket = new arrow.Vector([
    arrow.makeData({
      type,
      length: 3,
      data: Uint32Array.of(2, 0, 2),
      dictionary: arrow.vectorFromArray(['first', 'unused', 'last'], new arrow.Utf8())
    })
  ]);
  const output = await executeGPUQuery(
    device,
    arrow.tableFromArrays({bucket}),
    'SELECT bucket, COUNT(*) AS total FROM samples GROUP BY bucket ORDER BY total + 1 DESC'
  );
  expect(Array.from(output.getChild('bucket') ?? [])).toEqual(['last', 'first', 'unused']);
  expect(Array.from(output.getChild('total') ?? [])).toEqual([2, 1, 0]);
});

test('joined global aggregates evaluate mixed-side expressions before reducing', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const right = makeSamples([2, 4, 5], [6, 3, null]);
  const sql =
    'SELECT SUM(COALESCE(l.score, 0) + COALESCE(r.score, 0)) AS total FROM samples l LEFT JOIN payloads r ON l.id = r.id';
  const reference = queryArrowSQL(
    sql,
    new Map([
      ['samples', samples],
      ['payloads', right]
    ])
  );
  const result = await executeGPUQuery(
    device,
    samples,
    sql + ' HAVING COUNT(*) = 6',
    undefined,
    right
  );
  expect(Array.from(result.getChild('total') ?? [])).toEqual(
    Array.from(reference.getChild('total') ?? [])
  );
  expect(Array.from(result.getChild('total') ?? [])).toEqual([12.5]);
});

test('joined GROUP BY preserves unmatched and matched-null rows in one right-key group', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const right = makeSamples([2, 4, 5], [6, 3, null]);
  const sql =
    'SELECT r.score AS bucket, COUNT(*) AS total FROM samples l LEFT JOIN payloads r ON l.id = r.id GROUP BY r.score ORDER BY bucket ASC NULLS LAST';
  const reference = queryArrowSQL(
    sql,
    new Map([
      ['samples', samples],
      ['payloads', right]
    ])
  );
  const result = await executeGPUQuery(device, samples, sql, undefined, right);
  expect(Array.from(result.getChild('bucket') ?? [])).toEqual([3, 6, null]);
  expect(Array.from(result.getChild('total') ?? [])).toEqual(
    Array.from(reference.getChild('total') ?? [], Number)
  );
  expect(Array.from(result.getChild('total') ?? [])).toEqual([1, 1, 4]);
});

test('joined computed group keys can feed hidden HAVING and sort aggregates', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const right = makeSamples([2, 4, 5], [6, 3, null]);
  const result = await executeGPUQuery(
    device,
    samples,
    'SELECT COUNT(*) AS total FROM samples l LEFT JOIN payloads r ON l.id = r.id GROUP BY COALESCE(r.score, 0) HAVING COALESCE(r.score, 0) < 6 AND SUM(COALESCE(r.score, 1)) >= 3 ORDER BY SUM(COALESCE(r.score, 1)) DESC',
    undefined,
    right
  );
  expect(result.schema.fields.map(field => field.name)).toEqual(['total']);
  expect(Array.from(result.getChild('total') ?? [])).toEqual([4, 1]);
});

test.each([
  {
    join: 'LEFT',
    where: 'r.score IS NULL',
    suffix: 'ORDER BY l.id DESC LIMIT 2 OFFSET 1',
    expected: [5, 3]
  },
  {join: 'LEFT', where: 'r.score > :minimum OR l.id = 1', suffix: 'LIMIT 2', expected: [1, 2]},
  {join: 'INNER', where: 'r.score IS NULL', suffix: 'ORDER BY l.id', expected: [5]}
])('joined WHERE applies before pagination for $join JOIN with $where', async ({
  join,
  where,
  suffix,
  expected
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const right = makeSamples([2, 4, 5], [6, 3, null]);
  const parameters = {minimum: 4};
  const from = `FROM samples l ${join} JOIN payloads r ON l.id = r.id WHERE ${where}`;
  const sql = `SELECT l.id AS id ${from} ${suffix}`;
  const reference = queryArrowSQL(
    sql.replace('ORDER BY l.id', 'ORDER BY id'),
    new Map([
      ['samples', samples],
      ['payloads', right]
    ]),
    {parameters}
  );
  const result = await executeGPUQuery(device, samples, sql, parameters, right);
  expect(result.schema.fields.map(field => field.name)).toEqual(['id']);
  expect(Array.from(reference.getChild('id') ?? [])).toEqual(expected);
  expect(Array.from(result.getChild('id') ?? [])).toEqual(expected);
});

test('joined WHERE filters the input to both global and grouped aggregation', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const right = makeSamples([2, 4, 5], [6, 3, null]);
  const from = 'FROM samples l LEFT JOIN payloads r ON l.id = r.id WHERE r.score IS NULL';
  const grouped = await executeGPUQuery(
    device,
    samples,
    `SELECT r.score AS bucket, COUNT(*) AS total ${from} GROUP BY r.score`,
    undefined,
    right
  );
  const global = await executeGPUQuery(
    device,
    samples,
    `SELECT COUNT(*) AS total ${from} HAVING COUNT(*) > 0`,
    undefined,
    right
  );
  expect(Array.from(grouped.getChild('bucket') ?? [])).toEqual([null]);
  expect(Array.from(grouped.getChild('total') ?? [])).toEqual([4]);
  expect(Array.from(global.getChild('total') ?? [])).toEqual([4]);
});

test('global SELECT evaluates scalar expressions over aggregate outputs before HAVING', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const result = await executeGPUQuery(
    device,
    samples,
    'SELECT COALESCE(SUM(score), 0) * :factor AS scaled, COUNT(*) AS total, MAX(score) - MIN(score) AS spread FROM samples HAVING scaled > 0 ORDER BY 1',
    {factor: 2}
  );
  const reductions = queryArrowSQL(
    'SELECT SUM(score) AS total, MIN(score) AS low, MAX(score) AS high FROM samples',
    new Map([['samples', samples]])
  );
  const reference = queryArrowSQL(
    'SELECT COALESCE(total, 0) * 2 AS scaled, high - low AS spread FROM reductions',
    new Map([['reductions', reductions]])
  );
  expect(result.schema.fields.map(field => field.name)).toEqual(['scaled', 'total', 'spread']);
  expect(Array.from(result.getChild('total') ?? [])).toEqual([6]);
  expect(Array.from(result.getChild('scaled') ?? [])).toEqual(
    Array.from(reference.getChild('scaled') ?? [])
  );
  expect(Array.from(result.getChild('spread') ?? [])).toEqual(
    Array.from(reference.getChild('spread') ?? [])
  );
});

test('grouped SELECT combines a hidden computed key and reductions before sorting and paging', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const result = await executeGPUQuery(
    device,
    samples,
    'SELECT SUM(score) + FLOOR(score) AS adjusted, COUNT(*) AS total FROM samples GROUP BY FLOOR(score) HAVING adjusted > 0 ORDER BY adjusted DESC LIMIT 1 OFFSET 1'
  );
  expect(result.schema.fields.map(field => field.name)).toEqual(['adjusted', 'total']);
  expect(Array.from(result.getChild('adjusted') ?? [])).toEqual([4]);
  expect(Array.from(result.getChild('total') ?? [])).toEqual([2]);
});

test('computed SELECT preserves null aggregates on empty inputs', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const result = await executeGPUQuery(
    device,
    new arrow.Table(samples.schema),
    'SELECT SUM(score) + 1 AS adjusted, COALESCE(SUM(score), 0) + 1 AS fallback FROM samples LIMIT 1'
  );
  expect(Array.from(result.getChild('adjusted') ?? [])).toEqual([null]);
  expect(Array.from(result.getChild('fallback') ?? [])).toEqual([1]);
});

test.each([
  {
    type: new arrow.Float32(),
    dividends: [8, 8, null, 8, 3e38, -9],
    divisors: [0, -0, 0, null, 0.5, 2],
    expected: [7, 7, null, null, 7, -4.5]
  },
  {
    type: new arrow.Int32(),
    dividends: [8, -2147483648, null, 8, -9],
    divisors: [0, -1, 0, null, 2],
    expected: [7, 7, null, null, -4]
  },
  {
    type: new arrow.Uint32(),
    dividends: [8, null, 8, 9],
    divisors: [0, 0, null, 2],
    expected: [7, null, null, 4]
  }
])('TRY catches scalar division errors for $type and preserves genuine nulls', async ({
  type,
  dividends,
  divisors,
  expected
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = arrow.tableFromArrays({
    dividend: arrow.vectorFromArray(dividends, type),
    divisor: arrow.vectorFromArray(divisors, type)
  });
  const sql =
    'SELECT TRY(dividend / divisor, 7) AS recovered, TRY(dividend / divisor) AS nullable FROM samples';
  const reference = queryArrowSQL(sql, new Map([['samples', input]]));
  const actual = await executeGPUQuery(device, input, sql);
  expect(Array.from(actual.getChild('recovered') ?? [])).toEqual(expected);
  expect(Array.from(reference.getChild('recovered') ?? [])).toEqual(expected);
  expect(Array.from(actual.getChild('nullable') ?? [])).toEqual(
    Array.from(reference.getChild('nullable') ?? [])
  );
});

test.each([
  {
    type: new arrow.Float32(),
    operator: '+',
    left: [3e38, 5, null],
    right: [3e38, 1, 1],
    expected: [7, 6, null]
  },
  {
    type: new arrow.Float32(),
    operator: '-',
    left: [3e38, 5, null],
    right: [-3e38, 1, 1],
    expected: [7, 4, null]
  },
  {
    type: new arrow.Float32(),
    operator: '*',
    left: [3e38, 5, null],
    right: [2, -1, 1],
    expected: [7, -5, null]
  },
  {
    type: new arrow.Int32(),
    operator: '+',
    left: [2147483647, -2147483648, 5, null],
    right: [1, -1, -1, 1],
    expected: [7, 7, 4, null]
  },
  {
    type: new arrow.Int32(),
    operator: '-',
    left: [2147483647, -2147483648, 5, null],
    right: [-1, 1, -1, 1],
    expected: [7, 7, 6, null]
  },
  {
    type: new arrow.Int32(),
    operator: '*',
    left: [-2147483648, -2147483648, -2147483648, 1073741824, -5, null],
    right: [-1, 0, 1, -2, 2, 1],
    expected: [7, 0, -2147483648, -2147483648, -10, null]
  },
  {
    type: new arrow.Uint32(),
    operator: '+',
    left: [4294967295, 5, null],
    right: [1, 1, 1],
    expected: [7, 6, null]
  },
  {
    type: new arrow.Uint32(),
    operator: '-',
    left: [0, 5, null],
    right: [1, 1, 1],
    expected: [7, 4, null]
  },
  {
    type: new arrow.Uint32(),
    operator: '*',
    left: [4294967295, 4294967295, 5, null],
    right: [2, 0, 3, 1],
    expected: [7, 0, 15, null]
  }
])('TRY catches $operator overflow for $type without replacing an input null', async ({
  type,
  operator,
  left,
  right,
  expected
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const input = arrow.tableFromArrays({
    first: arrow.vectorFromArray(left, type),
    second: arrow.vectorFromArray(right, type)
  });
  const sql = `SELECT TRY(first ${operator} second, 7) AS result FROM samples`;
  const reference = queryArrowSQL(sql, new Map([['samples', input]]));
  const actual = await executeGPUQuery(device, input, sql);
  expect(Array.from(reference.getChild('result') ?? [])).toEqual(expected);
  expect(Array.from(actual.getChild('result') ?? [])).toEqual(expected);
});

test.each([
  {
    type: new arrow.Float32(),
    leftKeys: [0, -2.5, NaN, null, Infinity, 4],
    rightKeys: [-0, -2.5, NaN, Infinity, null],
    expected: [10, 20, null, null, 40, null]
  },
  {
    type: new arrow.Int32(),
    leftKeys: [-1, -2147483648, null, 2147483647, 0, -1],
    rightKeys: [-1, -2147483648, null, 2147483647, 9],
    expected: [10, 20, null, 40, null, 10]
  }
])('joins $type keys across input batches and feeds reductions', async ({
  type,
  leftKeys,
  rightKeys,
  expected
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const left = arrow.tableFromArrays({
    id: Uint32Array.of(1, 2, 3, 4, 5, 6),
    join_key: arrow.vectorFromArray(leftKeys, type)
  });
  const right = arrow.tableFromArrays({
    join_key: arrow.vectorFromArray(rightKeys, type),
    score: Float32Array.of(10, 20, 30, 40, 50)
  });
  const leftBatches = new arrow.Table([...left.slice(0, 3).batches, ...left.slice(3).batches]);
  const rightBatches = new arrow.Table([...right.slice(0, 2).batches, ...right.slice(2).batches]);
  const inputs = new Map([
    ['samples', leftBatches],
    ['payloads', rightBatches]
  ]);
  const from = 'FROM samples l LEFT JOIN payloads r ON l.join_key = r.join_key';
  const sql = `SELECT l.id AS id, r.score AS score ${from} ORDER BY id`;
  const reference = queryArrowSQL(sql, inputs);
  const result = await executeGPUQuery(device, leftBatches, sql, undefined, rightBatches);
  expect(Array.from(reference.getChild('score') ?? [])).toEqual(expected);
  expect(Array.from(result.getChild('score') ?? [])).toEqual(expected);
  for (const kind of ['INNER', 'SEMI', 'ANTI']) {
    const query = `SELECT l.id AS id FROM samples l ${kind} JOIN payloads r ON l.join_key = r.join_key ORDER BY id`;
    const expectedIds = queryArrowSQL(query, inputs).getChild('id');
    const rows = await executeGPUQuery(device, leftBatches, query, undefined, rightBatches);
    expect(Array.from(rows.getChild('id') ?? [])).toEqual(Array.from(expectedIds ?? []));
  }
  const aggregate = await executeGPUQuery(
    device,
    leftBatches,
    `SELECT SUM(r.score) AS total ${from} HAVING COUNT(*) = 6`,
    undefined,
    rightBatches
  );
  expect(Array.from(aggregate.getChild('total') ?? [])).toEqual([
    expected.reduce<number>((sum, score) => sum + (score ?? 0), 0)
  ]);
});

test.each([
  false,
  true
])('mixed signed and unsigned joins only match their common numeric range (reverse=%s)', async reverse => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const signed = Int32Array.of(-1, 0, 2147483647, -2147483648);
  const unsigned = Uint32Array.of(4294967295, 0, 2147483647, 2147483648);
  const left = arrow.tableFromArrays({
    id: Uint32Array.of(1, 2, 3, 4),
    join_key: reverse ? unsigned : signed
  });
  const right = arrow.tableFromArrays({
    score: Float32Array.of(10, 20, 30, 40),
    join_key: reverse ? signed : unsigned
  });
  const sql =
    'SELECT l.id AS id, r.score AS score FROM samples l LEFT JOIN payloads r ON l.join_key = r.join_key ORDER BY id';
  const reference = queryArrowSQL(
    sql,
    new Map([
      ['samples', left],
      ['payloads', right]
    ])
  );
  const result = await executeGPUQuery(device, left, sql, undefined, right);
  expect(Array.from(reference.getChild('score') ?? [])).toEqual([null, 20, 30, null]);
  expect(Array.from(result.getChild('score') ?? [])).toEqual([null, 20, 30, null]);
});

test('duplicate signed escape keys invalidate the unique-right contract across batches', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const left = arrow.tableFromArrays({id: Uint32Array.of(1), join_key: Int32Array.of(-1)});
  const right = arrow.tableFromArrays({join_key: Int32Array.of(-1, -1)});
  const rightBatches = new arrow.Table([...right.slice(0, 1).batches, ...right.slice(1).batches]);
  const result = await executeGPUQuery(
    device,
    left,
    'SELECT l.id AS id FROM samples l LEFT JOIN payloads r ON l.join_key = r.join_key',
    undefined,
    rightBatches
  );
  expect(result.numRows).toBe(0);
});

test.each([
  {
    suffix: 'ORDER BY 2 DESC NULLS LAST, id ASC LIMIT 4 OFFSET 1',
    identifiers: [2, 3, 5, 6],
    scores: [8, 5, 5, null]
  },
  {suffix: 'LIMIT 3 OFFSET 2', identifiers: [4, 5, 6], scores: [9, 5, null]}
])('UNION ALL applies compound $suffix across nullable branches', async ({
  suffix,
  identifiers,
  scores
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const first = arrow.tableFromArrays({
    id: Uint32Array.of(1, 2, 3),
    score: Float32Array.of(0, 8, 5)
  });
  const second = makeSamples([4, 5, 6], [9, 5, null]);
  const sql = `SELECT id, score FROM samples WHERE id >= :minimum UNION ALL SELECT id AS account, score AS payload FROM payloads ${suffix}`;
  const reference = queryArrowSQL(
    sql,
    new Map([
      ['samples', makeSamples([1, 2, 3], [null, 8, 5])],
      ['payloads', second]
    ]),
    {parameters: {minimum: 2}}
  );
  const result = await executeGPUQuery(device, first, sql, {minimum: 2}, second);
  expect(result.schema.fields.map(field => field.name)).toEqual(['id', 'score']);
  expect(Array.from(result.getChild('id') ?? [])).toEqual(identifiers);
  expect(Array.from(result.getChild('score') ?? [])).toEqual(scores);
  expect(Array.from(result.getChild('id') ?? [])).toEqual(
    Array.from(reference.getChild('id') ?? [])
  );
  expect(Array.from(result.getChild('score') ?? [])).toEqual(
    Array.from(reference.getChild('score') ?? [])
  );
});

test('UNION ALL preserves branch order, duplicates, and computed outputs', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const result = await executeGPUQuery(
    device,
    samples,
    'SELECT id, score + 1 AS value FROM samples WHERE id = 2 UNION ALL SELECT id, score + 1 AS other FROM samples WHERE id = 2'
  );
  expect(Array.from(result.getChild('id') ?? [])).toEqual([2, 2]);
  expect(Array.from(result.getChild('value') ?? [])).toEqual([-1.5, -1.5]);
});

test('UNION ALL composes a join with a source branch and retains join selection', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const right = makeSamples([2, 4, 5], [6, 3, null]);
  const sql =
    'SELECT l.id AS id, r.score AS score FROM samples l INNER JOIN payloads r ON l.id = r.id UNION ALL SELECT id, score FROM samples WHERE id = 1 ORDER BY id';
  const result = await executeGPUQuery(device, samples, sql, undefined, right);
  expect(Array.from(result.getChild('id') ?? [])).toEqual([1, 2, 4, 5]);
  expect(Array.from(result.getChild('score') ?? [])).toEqual([null, 6, 3, null]);
});

test('UNION ALL accepts a schema-only branch without discarding remaining batches', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const result = await executeGPUQuery(
    device,
    new arrow.Table(samples.schema),
    'SELECT id FROM samples UNION ALL SELECT id AS other FROM payloads LIMIT 2',
    undefined,
    samples
  );
  expect(Array.from(result.getChild('id') ?? [])).toEqual([1, 2]);
});

test('all-empty UNION ALL retains the first branch schema', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const empty = new arrow.Table(samples.schema);
  const result = await executeGPUQuery(
    device,
    empty,
    'SELECT id AS identifier, score FROM samples UNION ALL SELECT id, score FROM samples ORDER BY identifier LIMIT 2'
  );
  expect(result.numRows).toBe(0);
  expect(result.schema.fields.map(field => field.name)).toEqual(['identifier', 'score']);
});

/** Builds a native Arrow table with stable input types and nullable scores. */
function makeSamples(identifiers: number[], scores: (number | null)[]): arrow.Table {
  return arrow.tableFromArrays({
    id: Uint32Array.from(identifiers),
    score: arrow.vectorFromArray(scores, new arrow.Float32())
  });
}

test.each([
  {signed: true, reverse: false},
  {signed: true, reverse: true},
  {signed: false, reverse: false},
  {signed: false, reverse: true}
])('joins integer and Float32 domains without rounding keys ($signed, $reverse)', async ({
  signed,
  reverse
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const integerValues = signed
    ? [-1, 0, 16777216, 16777217, 2147483647, -2147483648, null]
    : [0, 16777216, 16777217, 2147483648, 4294967040, 4294967295, null];
  const floatValues = signed
    ? [-1, -0, 16777216, 2147483648, -2147483648, 1.5, NaN, Infinity, null]
    : [-1, -0, 16777216, 2147483648, 4294967040, 4294967296, 1.5, NaN, null];
  const integers = arrow.vectorFromArray(
    integerValues,
    signed ? new arrow.Int32() : new arrow.Uint32()
  );
  const floating = arrow.vectorFromArray(floatValues, new arrow.Float32());
  const leftKey = reverse ? floating : integers;
  const rightKey = reverse ? integers : floating;
  const makeBatched = (key: arrow.Vector) =>
    new arrow.Table({
      key: key.slice(0, 3).concat(key.slice(3)),
      marker: arrow.vectorFromArray(
        Array.from({length: key.length}, (_, index) => index + 1),
        new arrow.Uint32()
      )
    });
  const left = makeBatched(leftKey);
  const right = makeBatched(rightKey);
  const sql =
    'SELECT l.marker AS left_id, r.marker AS right_id FROM samples l LEFT JOIN payloads r ON l.key = r.key ORDER BY left_id';
  const reference = queryArrowSQL(
    sql,
    new Map([
      ['samples', left],
      ['payloads', right]
    ])
  );
  const actual = await executeGPUQuery(device, left, sql, undefined, right);
  for (const column of ['left_id', 'right_id']) {
    expect(Array.from(actual.getChild(column) ?? [])).toEqual(
      Array.from(reference.getChild(column) ?? [])
    );
  }
});

/** Runs the GPU plan and reads back rows in the order exposed by that plan. */
async function executeGPUQuery(
  device: NonNullable<Awaited<ReturnType<typeof getWebGPUTestDevice>>>,
  table: arrow.Table,
  sql: string,
  parameters?: Record<string, number>,
  right?: arrow.Table
): Promise<arrow.Table> {
  const frame = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(device, table),
    ownership: 'owned'
  });
  let payloads: GPUDataFrame | undefined;
  try {
    if (right) {
      payloads = new GPUDataFrame({
        ...makeGPUAnalyticsTableFromArrowTable(device, right),
        ownership: 'owned'
      });
    }
    const query = new GPUSQLContext(payloads ? {samples: frame, payloads} : {samples: frame}).query(
      sql,
      {parameters}
    );
    const result = query.compile(new GPUCommandGraph(device, {id: 'sql-conformance'}));
    try {
      const encoder = device.createCommandEncoder();
      result.encode(encoder);
      device.submit(encoder.finish());
      const selection =
        result instanceof CompiledGPUDataFrameGlobalSort ||
        ((result instanceof CompiledGPUDataFrameGroupedAggregation ||
          result instanceof CompiledGPUDataFrameJoin ||
          result instanceof CompiledGPUDataFrameUnionAll) &&
          result.globalRowIndices)
          ? {
              globalRowIndices: result.globalRowIndices,
              globalSelectedCount: result.globalSelectedCount
            }
          : {rowIndices: result.rowIndices, selectedCounts: result.selectedCounts};
      return await makeArrowTableFromGPUAnalyticsTable({
        table: result.table,
        validity: result.validity,
        dictionaries: result.dictionaries,
        ...selection
      });
    } finally {
      result.destroy();
    }
  } finally {
    payloads?.destroy();
    frame.destroy();
  }
}
