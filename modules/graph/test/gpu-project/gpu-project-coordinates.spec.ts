// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {gpuExpression} from '../../src/gpu-core/gpu-expression-operation';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {compileProjectionProgram, gpuProjectCoordinates} from '@luma.gl/graph/gpu-project';
import {expect, it, vi} from 'vitest';

it.for([
  'float32',
  'double-single'
] as const)('projects named chunks and feeds an expression in a caller-owned submission (%s)', async (arithmetic, {
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  // Qualify double-single on hardware. Software CI still exercises this composition in float32.
  if (
    arithmetic === 'double-single' &&
    (device.info.gpu === 'software' || device.info.gpuType === 'cpu' || device.info.fallback)
  )
    return skip('Double-single shaders exceed the software adapter stack limit');

  const input = new GPUVector({
    type: 'data',
    format: 'float32x2',
    ownsData: true,
    data: [
      [1, 2, 3, 4],
      [5, 6]
    ].map(
      values =>
        new GPUData({
          format: 'float32x2',
          length: values.length / 2,
          ownsBuffer: true,
          buffer: device.createBuffer({data: new Float32Array(values), usage: Buffer.STORAGE})
        })
    )
  });
  const program = compileProjectionProgram({
    arithmetic,
    precision: 'local-f32',
    operations: [{type: 'affine', scale: [2, 3], offset: [1, -1]}]
  });
  const graph = new GPUGraph();
  graph.addInput('positions', {type: 'vector', format: 'float32x2'});
  graph.add(gpuProjectCoordinates, {
    input: 'positions',
    output: 'projected',
    validity: 'validity',
    program
  });
  graph.add(gpuExpression, {output: 'x', expression: 'projected.x'});
  const compiled = graph.compile(device, {
    outputs: {
      x: {type: 'vector', format: 'float32'},
      validity: {type: 'vector', format: 'uint32'}
    }
  });
  const submit = vi.spyOn(device, 'submit');
  const encoder = device.createCommandEncoder();
  const readback = device.createBuffer({byteLength: 24, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  try {
    expect(compiled.supportsCallerOwnedEncoding).toBe(true);
    const execution = compiled.prepare({inputs: {positions: input}});
    try {
      expect(execution.outputs.x.data.map(chunk => chunk.length)).toEqual([2, 1]);
      expect(execution.outputs.validity.data.map(chunk => chunk.length)).toEqual([2, 1]);
      execution.encode(encoder);
      let destinationOffset = 0;
      for (const vector of [execution.outputs.x, execution.outputs.validity]) {
        for (const chunk of vector.data) {
          const source = chunk.buffer instanceof Buffer ? chunk.buffer : chunk.buffer.buffer;
          const size = chunk.length * 4;
          encoder.copyBufferToBuffer({
            sourceBuffer: source,
            sourceOffset: chunk.byteOffset,
            destinationBuffer: readback,
            destinationOffset,
            size
          });
          destinationOffset += size;
        }
      }
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      const bytes = await readback.readAsync();
      expect(Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, 3))).toEqual([3, 7, 11]);
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset + 12, 3))).toEqual([
        1, 1, 1
      ]);
    } finally {
      execution.destroy();
      execution.outputs.x.destroy();
      execution.outputs.validity.destroy();
    }
  } finally {
    submit.mockRestore();
    encoder.destroy();
    readback.destroy();
    compiled.destroy();
    input.destroy();
  }
});
