import {expect, it} from 'vitest';
// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {
  gpuDecodeParquetPlainBoolean,
  GPUParquetPlainBooleanDecoder,
  type GPUDecodeParquetPlainBooleanResult
} from '@luma.gl/graph/gpu-parse';
import {
  column,
  GPUDataFrame,
  literal,
  type GPUDataFrameQueryContribution,
  type GPUDataFrameQueryParameters
} from '@luma.gl/graph/gpu-dataframe';
import {GPUCommandGraph} from '../../../src/gpu-core/gpu-command-graph';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';

it('GPUParquetPlainBooleanDecoder expands booleans across word boundaries', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }
  const expected = Array.from({length: 40}, (_, valueIndex) =>
    valueIndex % 3 === 0 || valueIndex === 31 || valueIndex === 32 ? 1 : 0
  );
  const packed = new Uint32Array(2);
  for (let valueIndex = 0; valueIndex < expected.length; valueIndex++) {
    packed[Math.floor(valueIndex / 32)] |= expected[valueIndex] << (valueIndex % 32);
  }
  const inputBuffer = device.createBuffer({data: packed, usage: Buffer.STORAGE | Buffer.COPY_DST});
  const outputBuffer = device.createBuffer({
    byteLength: expected.length * Uint32Array.BYTES_PER_ELEMENT,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const graph = new GPUCommandGraph(device);
  const inputHandle = graph.importBuffer(
    {id: 'input', byteLength: inputBuffer.byteLength, usage: inputBuffer.usage},
    inputBuffer
  );
  const outputHandle = graph.importBuffer(
    {id: 'output', byteLength: outputBuffer.byteLength, usage: outputBuffer.usage},
    outputBuffer
  );
  new GPUParquetPlainBooleanDecoder({
    input: graph.createDataView(inputHandle, {format: 'uint32', length: 2}),
    output: graph.createDataView(outputHandle, {format: 'uint32', length: expected.length}),
    valueCount: expected.length
  }).addToGraph(graph);
  const compiled = graph.compile();
  try {
    const commandEncoder = device.createCommandEncoder({id: 'gpu-parquet-plain-boolean-test'});
    compiled.encode(commandEncoder, {parameters: undefined});
    device.submit(commandEncoder.finish());
    const result = await outputBuffer.readAsync();
    expect(Array.from(new Uint32Array(result.buffer, result.byteOffset, expected.length))).toEqual(
      expected
    );
  } finally {
    compiled.destroy();
    inputBuffer.destroy();
    outputBuffer.destroy();
  }
});

it('filters a resident Parquet boolean column in the same submission', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();

  const graph = new GPUCommandGraph<GPUDataFrameQueryParameters>(device);
  const input = device.createBuffer({data: new Uint32Array([0b101, 0b10]), usage: Buffer.STORAGE});
  const readback = device.createBuffer({
    byteLength: 5 * Uint32Array.BYTES_PER_ELEMENT,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  try {
    const packed = graph.importBuffer(
      {id: 'packed-pages', byteLength: input.byteLength, usage: input.usage},
      input
    );
    const sourceInfo = {sourceBatchIndex: 8, sourceRowIndexOffset: 20, sourceRowCount: 2};
    graph.add(gpuDecodeParquetPlainBoolean, {
      id: 'parquet',
      column: 'visible',
      pages: [
        {input: graph.createDataView(packed, {format: 'uint32', length: 1}), valueCount: 3},
        {
          input: graph.createDataView(packed, {format: 'uint32', length: 1, byteOffset: 4}),
          valueCount: 2,
          sourceInfo
        }
      ]
    });
    const {table} = graph.getContribution<GPUDecodeParquetPlainBooleanResult<'visible'>>('parquet');
    const frame = new GPUDataFrame({table});
    try {
      graph.add(frame.filter(column('visible').greaterThan(literal(0))), {id: 'filtered'});
    } finally {
      frame.destroy();
    }

    expect(table.batches.map(batch => batch.numRows)).toEqual([3, 2]);
    expect(table.batches[1].sourceInfo).toEqual(sourceInfo);
    const decodedBuffers = table.batches.map(batch => batch.gpuData.visible.buffer as Buffer);
    const {selectionMask} = graph.getContribution<GPUDataFrameQueryContribution>('filtered');
    expect(selectionMask.data.map(view => view.length)).toEqual([3, 2]);
    const destination = graph.importBuffer(
      {id: 'selection-readback', byteLength: readback.byteLength, usage: readback.usage},
      readback
    );
    graph.addCopyPass({
      id: 'copy-selection',
      resources: [
        ...selectionMask.data.map(view => ({buffer: view, usage: 'copy-source' as const})),
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) => {
          let destinationOffset = 0;
          for (const view of selectionMask.data) {
            const size = view.length * Uint32Array.BYTES_PER_ELEMENT;
            commandEncoder.copyBufferToBuffer({
              sourceBuffer: getBuffer(view),
              sourceOffset: view.byteOffset,
              destinationBuffer: getBuffer(destination),
              destinationOffset,
              size
            });
            destinationOffset += size;
          }
        }
      })
    });

    const compiled = graph.compile();
    const encoder = device.createCommandEncoder();
    try {
      compiled.encode(encoder, {parameters: {}});
      device.submit(encoder.finish());
      const bytes = await readback.readAsync();
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 5))).toEqual([
        1, 0, 1, 0, 1
      ]);
    } finally {
      encoder.destroy();
      compiled.destroy();
    }
    expect(decodedBuffers.every(buffer => buffer.destroyed)).toBe(true);
    expect(input.destroyed).toBe(false);
  } finally {
    graph.destroy();
    readback.destroy();
    input.destroy();
  }
});
