import {expect, it} from 'vitest';
// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {
  GPUParquetPlainByteArrayDecoder,
  parseParquetPlainByteArrayPlan
} from '@luma.gl/graph/gpu-parse';
import {GPUCommandGraph} from '../../../src/gpu-core/gpu-command-graph';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';

const ENCODED = Uint8Array.from([
  0, 0, 0, 0, 3, 0, 0, 0, 99, 97, 116, 1, 0, 0, 0, 100, 5, 0, 0, 0, 104, 111, 114, 115, 101
]);

it('GPUParquetPlainByteArrayDecoder gathers variable values contiguously', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }
  const plan = parseParquetPlainByteArrayPlan(ENCODED, 4);
  const padded = new Uint8Array(28);
  padded.set(ENCODED);
  const buffers = [
    device.createBuffer({data: padded, usage: Buffer.STORAGE | Buffer.COPY_DST}),
    device.createBuffer({data: plan.sourceOffsets, usage: Buffer.STORAGE | Buffer.COPY_DST}),
    device.createBuffer({data: plan.valueLengths, usage: Buffer.STORAGE | Buffer.COPY_DST}),
    device.createBuffer({data: plan.valueOffsets, usage: Buffer.STORAGE | Buffer.COPY_DST}),
    device.createBuffer({byteLength: 12, usage: Buffer.STORAGE | Buffer.COPY_SRC})
  ];
  const graph = new GPUCommandGraph(device);
  const view = (index: number, id: string, length: number) => {
    const buffer = buffers[index];
    const handle = graph.importBuffer(
      {id, byteLength: buffer.byteLength, usage: buffer.usage},
      buffer
    );
    return graph.createDataView(handle, {format: 'uint32', length});
  };
  new GPUParquetPlainByteArrayDecoder({
    input: view(0, 'input', 7),
    sourceOffsets: view(1, 'sources', 4),
    valueLengths: view(2, 'lengths', 4),
    valueOffsets: view(3, 'offsets', 4),
    output: view(4, 'output', 3),
    encodedByteLength: ENCODED.length,
    outputByteLength: plan.outputByteLength
  }).addToGraph(graph);
  const compiled = graph.compile();
  try {
    const commandEncoder = device.createCommandEncoder({id: 'gpu-parquet-plain-byte-array-test'});
    compiled.encode(commandEncoder, {parameters: undefined});
    device.submit(commandEncoder.finish());
    const result = await buffers[4].readAsync();
    expect(new TextDecoder().decode(result.subarray(0, plan.outputByteLength))).toBe('catdhorse');
  } finally {
    compiled.destroy();
    for (const buffer of buffers) buffer.destroy();
  }
});
