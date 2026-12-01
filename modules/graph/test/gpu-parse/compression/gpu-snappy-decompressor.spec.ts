import {expect, it} from 'vitest';
// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {GPUSnappyDecompressor, parseSnappyDecompressionPlan} from '@luma.gl/graph/gpu-parse';
import {GPUCommandGraph} from '../../../src/gpu-core/gpu-command-graph';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';

it('GPUSnappyDecompressor resolves raw Snappy backreferences', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }
  const compressed = Uint8Array.from([10, 8, 97, 98, 99, 22, 3, 0, 0, 33, 0, 0]);
  const plan = parseSnappyDecompressionPlan(compressed.subarray(0, 10));
  const inputBuffer = device.createBuffer({
    data: compressed,
    usage: Buffer.STORAGE | Buffer.COPY_DST
  });
  const descriptorBuffer = device.createBuffer({
    data: plan.descriptors,
    usage: Buffer.STORAGE | Buffer.COPY_DST
  });
  const outputBuffer = device.createBuffer({
    byteLength: 12,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const graph = new GPUCommandGraph(device);
  const inputHandle = graph.importBuffer(
    {id: 'input', byteLength: inputBuffer.byteLength, usage: inputBuffer.usage},
    inputBuffer
  );
  const descriptorHandle = graph.importBuffer(
    {id: 'descriptors', byteLength: descriptorBuffer.byteLength, usage: descriptorBuffer.usage},
    descriptorBuffer
  );
  const outputHandle = graph.importBuffer(
    {id: 'output', byteLength: outputBuffer.byteLength, usage: outputBuffer.usage},
    outputBuffer
  );
  new GPUSnappyDecompressor({
    input: graph.createDataView(inputHandle, {format: 'uint32', length: 3}),
    descriptors: graph.createDataView(descriptorHandle, {
      format: 'uint32',
      length: plan.descriptors.length
    }),
    output: graph.createDataView(outputHandle, {format: 'uint32', length: 3}),
    compressedByteLength: plan.compressedByteLength,
    outputByteLength: plan.outputByteLength,
    descriptorCount: plan.descriptorCount
  }).addToGraph(graph);
  const compiled = graph.compile();
  try {
    const commandEncoder = device.createCommandEncoder({id: 'gpu-snappy-test'});
    compiled.encode(commandEncoder, {parameters: undefined});
    device.submit(commandEncoder.finish());
    const result = await outputBuffer.readAsync();
    expect(new TextDecoder().decode(new Uint8Array(result.buffer, result.byteOffset, 10))).toBe(
      'abcabcabc!'
    );
  } finally {
    compiled.destroy();
    inputBuffer.destroy();
    descriptorBuffer.destroy();
    outputBuffer.destroy();
  }
});
