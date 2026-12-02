// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {Buffer} from '@luma.gl/core/api';
import {makeGPUAnalyticsTableFromArrowTable} from '@luma.gl/graph/arrow';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {GPUDataFrame, type GPUDataFrameJoinPairsContribution} from '@luma.gl/graph/gpu-dataframe';
import type {GPUVector} from '@luma.gl/graph/gpu-data';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

/** Reads the dense prefix published by a join or its three diagnostic words. */
async function readWords(vector: GPUVector<'uint32'>, length = vector.length): Promise<number[]> {
  if (!length) return [];
  const {buffer} = vector.data[0];
  const bytes = await (buffer instanceof Buffer ? buffer : buffer.buffer).readAsync(0, length * 4);
  return Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, length));
}

test('contributes two composite joins with repeated keys and GPU-visible capacity diagnostics', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const left = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(
      device,
      arrow.tableFromArrays({
        unit: Uint32Array.of(2, 2),
        slot: Uint32Array.of(0, 1)
      })
    ),
    ownership: 'owned'
  });
  const right = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(
      device,
      arrow.tableFromArrays({
        unit: Uint32Array.of(2, 2, 2),
        slot: Uint32Array.of(0, 0, 1)
      })
    ),
    ownership: 'owned'
  });
  const graph = new GPUCommandGraph(device);
  const readback = device.createBuffer({byteLength: 24, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  try {
    const keys = [
      {left: 'unit', right: 'unit'},
      {left: 'slot', right: 'slot'}
    ] as const;
    graph.add(left.joinPairs(right, {keys, capacity: 2}), {id: 'bounded'});
    graph.add(left.joinPairs(right, {keys, capacity: 3, strategy: 'indexed'}), {id: 'complete'});
    const bounded = graph.getContribution<GPUDataFrameJoinPairsContribution>('bounded');
    const complete = graph.getContribution<GPUDataFrameJoinPairsContribution>('complete');
    expect([bounded.rowCounts.capacity, complete.rowCounts.capacity]).toEqual([2, 3]);
    expect(bounded.rowCounts.requiredHigh).toBeUndefined();
    const countViews = [bounded, complete].flatMap(({rowCounts}) => [
      rowCounts.requiredLow,
      rowCounts.published,
      rowCounts.overflow
    ]);
    const destination = graph.importBuffer(
      {
        id: 'readback',
        byteLength: readback.byteLength,
        usage: readback.usage
      },
      readback
    );
    graph.addCopyPass({
      id: 'consume-pair-counts',
      resources: [
        ...countViews.map(buffer => ({buffer, usage: 'copy-source' as const})),
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) => {
          for (const [index, source] of countViews.entries()) {
            commandEncoder.copyBufferToBuffer({
              sourceBuffer: getBuffer(source),
              sourceOffset: source.byteOffset,
              destinationBuffer: getBuffer(destination),
              destinationOffset: index * 4,
              size: 4
            });
          }
        }
      })
    });
    left.destroy();
    right.destroy();
    const compiled = graph.compile();
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {parameters: {}});
      device.submit(encoder.finish());
      const bytes = await readback.readAsync();
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 6))).toEqual([
        3, 2, 1, 3, 3, 0
      ]);
      expect(await readWords(bounded.leftRowIndices)).toEqual([0, 0]);
      expect(await readWords(complete.rightRowIndices)).toEqual([0, 1, 2]);
      expect(complete.strategy).toBe('indexed');
    } finally {
      compiled.destroy();
    }
    expect(complete.leftRowIndices.data[0].buffer.destroyed).toBe(true);
  } finally {
    graph.destroy();
    readback.destroy();
    left.destroy();
    right.destroy();
  }
});

test.each([
  {
    type: 'inner',
    capacity: 3,
    counts: [4, 3, 1],
    left: [0, 0, 1],
    right: [0, 3, 0],
    validity: [1, 1, 1]
  },
  {
    type: 'left',
    capacity: 8,
    counts: [7, 7, 0],
    left: [0, 0, 1, 1, 2, 3, 4],
    right: [0, 3, 0, 3, 0xffffffff, 0xffffffff, 0xffffffff],
    validity: [1, 1, 1, 1, 0, 0, 0]
  },
  {
    type: 'semi',
    capacity: 8,
    counts: [2, 2, 0],
    left: [0, 1],
    right: [0xffffffff, 0xffffffff],
    validity: [0, 0]
  },
  {
    type: 'anti',
    capacity: 8,
    counts: [3, 3, 0],
    left: [2, 3, 4],
    right: [0xffffffff, 0xffffffff, 0xffffffff],
    validity: [0, 0, 0]
  },
  {type: 'inner', capacity: 0, counts: [4, 0, 1], left: [], right: [], validity: []}
] as const)('joins composite numeric keys across batches for $type at capacity $capacity', async expected => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const leftTable = arrow.tableFromArrays({
    department: arrow.vectorFromArray([2, 2, 3, null, 2], new arrow.Int32()),
    shift: arrow.vectorFromArray([-0, 0, 1, 0, NaN], new arrow.Float32())
  });
  const rightTable = arrow.tableFromArrays({
    unit: Uint32Array.of(2, 2, 7, 2, 2),
    slot: Float32Array.of(0, 1, 1, -0, NaN)
  });
  const left = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(
      device,
      new arrow.Table([...leftTable.slice(0, 1).batches, ...leftTable.slice(1).batches])
    ),
    ownership: 'owned'
  });
  const right = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(
      device,
      new arrow.Table([...rightTable.slice(0, 2).batches, ...rightTable.slice(2).batches])
    ),
    ownership: 'owned'
  });
  try {
    const compiled = left.joinPairs(
      right,
      {
        keys: [
          {left: 'department', right: 'unit'},
          {left: 'shift', right: 'slot'}
        ],
        type: expected.type,
        capacity: expected.capacity
      },
      new GPUCommandGraph(device)
    );
    try {
      left.destroy();
      right.destroy();
      for (let execution = 0; execution < 2; execution++) {
        const encoder = device.createCommandEncoder();
        compiled.encode(encoder);
        device.submit(encoder.finish());
        expect(await readWords(compiled.counts)).toEqual(expected.counts);
        expect(await readWords(compiled.leftRowIndices, expected.left.length)).toEqual(
          expected.left
        );
        expect(await readWords(compiled.rightRowIndices, expected.right.length)).toEqual(
          expected.right
        );
        expect(await readWords(compiled.rightValidity, expected.validity.length)).toEqual(
          expected.validity
        );
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    left.destroy();
    right.destroy();
  }
});

test.each([
  'tiled',
  'indexed'
] as const)('counts repeated keys and preserves bounded output across %s segments', async strategy => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const left = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(
      device,
      arrow.tableFromArrays({key: Int32Array.of(-1, -1)})
    ),
    ownership: 'owned'
  });
  const right = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(
      device,
      arrow.tableFromArrays({key: new Int32Array(300).fill(-1)})
    ),
    ownership: 'owned'
  });
  try {
    const compiled = left.joinPairs(
      right,
      {keys: [{left: 'key', right: 'key'}], capacity: 258, strategy, maxIndexRows: 128},
      new GPUCommandGraph(device)
    );
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      expect(await readWords(compiled.counts)).toEqual([600, 258, 1]);
      expect(await readWords(compiled.rightRowIndices)).toEqual(
        Array.from({length: 258}, (_, index) => index)
      );
      expect(await readWords(compiled.leftRowIndices)).toEqual(new Array(258).fill(0));
    } finally {
      compiled.destroy();
    }
  } finally {
    left.destroy();
    right.destroy();
  }
});

test('left joins publish unmatched rows for a schema-only right input', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const left = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(
      device,
      arrow.tableFromArrays({key: Uint32Array.of(0xffffffff, 7)})
    ),
    ownership: 'owned'
  });
  const right = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(
      device,
      new arrow.Table(new arrow.Schema([new arrow.Field('key', new arrow.Uint32())]))
    ),
    ownership: 'owned'
  });
  try {
    const compiled = left.joinPairs(
      right,
      {keys: [{left: 'key', right: 'key'}], capacity: 1, type: 'left'},
      new GPUCommandGraph(device)
    );
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder);
      device.submit(encoder.finish());
      expect(await readWords(compiled.counts)).toEqual([2, 1, 1]);
      expect(await readWords(compiled.leftRowIndices)).toEqual([0]);
      expect(await readWords(compiled.rightValidity)).toEqual([0]);
    } finally {
      compiled.destroy();
    }
  } finally {
    left.destroy();
    right.destroy();
  }
});

test('publishes a stable prefix when the potential pair count exceeds uint32', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const rows = 65_537;
  const key = Uint32Array.from({length: rows}, (_, index) => index);
  const left = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(device, arrow.tableFromArrays({key})),
    ownership: 'owned'
  });
  const right = new GPUDataFrame({
    ...makeGPUAnalyticsTableFromArrowTable(device, arrow.tableFromArrays({key})),
    ownership: 'owned'
  });
  try {
    using graph = new GPUCommandGraph(device);
    const pairs = left.joinPairs(right, {
      keys: [{left: 'key', right: 'key'}],
      capacity: 3,
      maxIndexRows: 32_768
    });
    graph.add(pairs, {id: 'wide'});
    const result = graph.getContribution('wide', pairs);
    expect(result.strategy).toBe('indexed');
    expect(result.rowCounts.requiredHigh?.buffer).toBe(result.rowCounts.requiredLow.buffer);
    expect(result.rowCounts.requiredHigh?.byteOffset).toBe(
      result.rowCounts.requiredLow.byteOffset + 3 * Uint32Array.BYTES_PER_ELEMENT
    );

    using compiled = graph.compile();
    for (let execution = 0; execution < 2; execution++) {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {parameters: {}});
      device.submit(encoder.finish());
      expect(await readWords(result.counts)).toEqual([rows, 3, 1, 0]);
      expect(await readWords(result.leftRowIndices)).toEqual([0, 1, 2]);
      expect(await readWords(result.rightRowIndices)).toEqual([0, 1, 2]);
    }
  } finally {
    left.destroy();
    right.destroy();
  }
});
