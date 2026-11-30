// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUGraph, gpuExpression} from '@luma.gl/graph/gpu-core';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {compileProjectionProgram, gpuProjectCoordinates} from '@luma.gl/graph/gpu-project';
import {expect, it, vi} from 'vitest';

it('projects named chunks and feeds an expression in a caller-owned submission', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();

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
  try {
    expect(compiled.supportsCallerOwnedEncoding).toBe(true);
    const execution = compiled.prepare({inputs: {positions: input}});
    try {
      expect(execution.outputs.x.data.map(chunk => chunk.length)).toEqual([2, 1]);
      expect(execution.outputs.validity.data.map(chunk => chunk.length)).toEqual([2, 1]);
      execution.encode(encoder);
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      const x = await Promise.all(
        execution.outputs.x.data.map(async chunk =>
          Array.from(new Float32Array((await chunk.buffer.readAsync()).buffer))
        )
      );
      const validity = await Promise.all(
        execution.outputs.validity.data.map(async chunk =>
          Array.from(new Uint32Array((await chunk.buffer.readAsync()).buffer))
        )
      );
      expect(x).toEqual([[3, 7], [11]]);
      expect(validity).toEqual([[1, 1], [1]]);
    } finally {
      execution.destroy();
      execution.outputs.x.destroy();
      execution.outputs.validity.destroy();
    }
  } finally {
    submit.mockRestore();
    encoder.destroy();
    compiled.destroy();
    input.destroy();
  }
});
