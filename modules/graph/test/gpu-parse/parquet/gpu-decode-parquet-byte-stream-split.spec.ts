// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '../../../src/gpu-core/gpu-command-graph';
import {GPUFlagOffsets} from '../../../src/gpu-core/gpu-flag-offsets';
import {
  GPUDataFrame,
  type GPUDataFrameQueryParameters,
  type GPUDataFrameTableContribution
} from '@luma.gl/graph/gpu-dataframe';
import {
  gpuDecodeParquetByteStreamSplit,
  type GPUDecodeParquetByteStreamSplitResult
} from '@luma.gl/graph/gpu-parse';
import {GPUSQLContext} from '@luma.gl/graph/gpu-sql';
import {expect, it} from 'vitest';

it.for([
  {format: 'float32', values: new Float32Array([2.5, -1, 0, 4.5]), total: 6},
  {format: 'sint32', values: new Int32Array([7, -9, 0, 6]), total: 4},
  {format: 'uint32', values: new Uint32Array([7, 9, 0, 6]), total: 22}
] as const)('aggregates resident nullable Parquet $format pages with SQL', async ({
  format,
  values,
  total
}, {skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();

  using graph = new GPUCommandGraph<GPUDataFrameQueryParameters>(device);
  // Each page contains two physical values. The second page also has two null rows.
  const bytes = new Uint8Array(values.buffer);
  const payload = new Uint8Array(bytes.length);
  for (const pageOffset of [0, 8]) {
    for (let byteIndex = 0; byteIndex < 4; byteIndex++) {
      payload[pageOffset + byteIndex * 2] = bytes[pageOffset + byteIndex];
      payload[pageOffset + byteIndex * 2 + 1] = bytes[pageOffset + 4 + byteIndex];
    }
  }
  const input = device.createBuffer({data: payload, usage: Buffer.STORAGE});
  const flags = device.createBuffer({
    data: new Uint32Array([0, 1, 0, 1, 0, 0]),
    usage: Buffer.STORAGE
  });
  const readback = device.createBuffer({byteLength: 12, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  try {
    const payloadHandle = graph.importBuffer(
      {id: 'payload', byteLength: input.byteLength, usage: input.usage},
      input
    );
    const flagsHandle = graph.importBuffer(
      {id: 'flags', byteLength: flags.byteLength, usage: flags.usage},
      flags
    );
    const validity = graph.createDataView(flagsHandle, {format: 'uint32', length: 4});
    const offsets = graph.createTransientBuffer({
      id: 'offsets',
      byteLength: 16,
      usage: Buffer.STORAGE
    });
    const count = graph.createTransientBuffer({id: 'count', byteLength: 4, usage: Buffer.STORAGE});
    const valueOffsets = graph.createDataView(offsets, {format: 'uint32', length: 4});
    graph.add(
      new GPUFlagOffsets({
        flags: validity,
        offsets: valueOffsets,
        count: graph.createDataView(count, {format: 'uint32', length: 1})
      })
    );
    const empty = graph.createDataView(payloadHandle, {format: 'uint32', length: 0});
    const sourceInfo = {sourceBatchIndex: 4, sourceRowIndexOffset: 2, sourceRowCount: 4};
    graph.add(gpuDecodeParquetByteStreamSplit, {
      id: 'decode',
      column: 'fare',
      format,
      pages: [
        {input: graph.createDataView(payloadHandle, {format: 'uint32', length: 2}), valueCount: 2},
        {
          input: graph.createDataView(payloadHandle, {format: 'uint32', length: 2, byteOffset: 8}),
          valueCount: 2,
          layout: {validity, valueOffsets},
          sourceInfo
        },
        {input: empty, valueCount: 0},
        {
          input: empty,
          valueCount: 0,
          layout: {
            validity: graph.createDataView(flagsHandle, {
              format: 'uint32',
              length: 2,
              byteOffset: 16
            }),
            valueOffsets: graph.createDataView(offsets, {format: 'uint32', length: 2})
          }
        }
      ]
    });
    const decoded =
      graph.getContribution<GPUDecodeParquetByteStreamSplitResult<'fare', typeof format>>('decode');
    expect(decoded.table.batches.map(batch => batch.numRows)).toEqual([2, 4, 0, 2]);
    expect(decoded.table.batches[1].sourceInfo).toEqual(sourceInfo);
    expect(decoded.validity.fare!.data.map(chunk => chunk.length)).toEqual([2, 4, 0, 2]);
    using frame = new GPUDataFrame(decoded);
    const query = new GPUSQLContext({fares: frame}).query(
      'SELECT COUNT(*) AS row_count, SUM(fare) AS total, AVG(fare) AS average FROM fares'
    );
    expect(query.graphContribution).toEqual({supported: true});
    graph.add(query, {id: 'aggregate'});
    const aggregate =
      graph.getContribution<
        GPUDataFrameTableContribution<{
          row_count: 'uint32';
          total: typeof format;
          average: 'float32';
        }>
      >('aggregate');
    const views = [
      aggregate.getColumn('row_count').values.data[0],
      aggregate.getColumn('total').values.data[0],
      aggregate.getColumn('average').values.data[0]
    ];
    const destination = graph.importBuffer(
      {id: 'readback', byteLength: readback.byteLength, usage: readback.usage},
      readback
    );
    graph.addCopyPass({
      id: 'read-aggregate',
      resources: [
        ...views.map(view => ({buffer: view, usage: 'copy-source' as const})),
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) => {
          for (const [index, view] of views.entries()) {
            commandEncoder.copyBufferToBuffer({
              sourceBuffer: getBuffer(view),
              sourceOffset: view.byteOffset,
              destinationBuffer: getBuffer(destination),
              destinationOffset: index * 4,
              size: 4
            });
          }
        }
      })
    });
    using compiled = graph.compile();
    const encoder = device.createCommandEncoder();
    try {
      compiled.encode(encoder, {parameters: {}});
      device.submit(encoder.finish());
    } finally {
      encoder.destroy();
    }
    const output = await readback.readAsync();
    const result = new DataView(output.buffer, output.byteOffset, output.byteLength);
    expect(result.getUint32(0, true)).toBe(8);
    const getTotal = {float32: 'getFloat32', sint32: 'getInt32', uint32: 'getUint32'} as const;
    expect(result[getTotal[format]](4, true)).toBe(total);
    expect(result.getFloat32(8, true)).toBe(total / 4);

    const owned = [
      ...decoded.table.batches.map(batch => batch.gpuData.fare.buffer as Buffer),
      ...decoded.validity.fare!.data.map(chunk => chunk.buffer as Buffer)
    ];
    compiled.destroy();
    expect(owned.every(buffer => buffer.destroyed)).toBe(true);
    expect(input.destroyed).toBe(false);
    expect(flags.destroyed).toBe(false);
  } finally {
    readback.destroy();
    flags.destroy();
    input.destroy();
  }
});
