// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core';
import {GPUGraph, GPUExpressionOperation} from '@luma.gl/graph';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';

/** Execute the getting-started computation twice on one WebGPU device. */
export async function runAndEncode(device: Device) {
  const graph = new GPUGraph();
  graph.addInput('values', {type: 'vector', format: 'float32'});
  graph.addInput('scale', {type: 'scalar', format: 'float32'});
  graph.add([
    new GPUExpressionOperation({output: 'scaled', expression: 'values * scale'}),
    new GPUExpressionOperation({output: 'result', expression: 'scaled + 1'})
  ]);
  const compiled = graph.compile(device, {outputs: {result: {type: 'vector', format: 'float32'}}});
  try {
    const values = new GPUVector({
      type: 'data',
      format: 'float32',
      ownsData: true,
      data: [
        new GPUData({
          format: 'float32',
          length: 3,
          ownsBuffer: true,
          buffer: device.createBuffer({
            data: new Float32Array([1, 2, 3]),
            usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
          })
        })
      ]
    });
    try {
      const {result} = await compiled.run({inputs: {values, scale: 2}});
      let first: number[];
      try {
        const chunk = result.data[0];
        const bytes = await chunk.buffer.readAsync(chunk.byteOffset, 12);
        first = Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, 3));
      } finally {
        result.destroy();
      }

      const readback = device.createBuffer({
        byteLength: 12,
        usage: Buffer.MAP_READ | Buffer.COPY_DST
      });
      try {
        const execution = compiled.prepare({inputs: {values, scale: 3}});
        try {
          const encoder = device.createCommandEncoder();
          try {
            execution.encode(encoder);
            const chunk = execution.outputs.result.data[0];
            encoder.copyBufferToBuffer({
              sourceBuffer: chunk.buffer instanceof Buffer ? chunk.buffer : chunk.buffer.buffer,
              sourceOffset: chunk.byteOffset,
              destinationBuffer: readback,
              size: 12
            });
            device.submit(encoder.finish());
          } finally {
            encoder.destroy();
          }
        } finally {
          execution.destroy();
          execution.outputs.result.destroy();
        }
        const bytes = await readback.readAsync();
        return {first, second: Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, 3))};
      } finally {
        readback.destroy();
      }
    } finally {
      values.destroy();
    }
  } finally {
    compiled.destroy();
  }
}
