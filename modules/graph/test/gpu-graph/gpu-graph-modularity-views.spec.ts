// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, test} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {addGPUGraphAlgorithmsModularity} from '@luma.gl/graph/gpu-graph-algorithms';

test.each([true, false])('CSR modularity matches a CPU reference (directed=%s)', async directed => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const graph = new GPUCommandGraph(device);
  const buffers: Buffer[] = [];
  function unsigned(id: string, values: number[]) {
    const buffer = device!.createBuffer({
      data: new Uint32Array([99, ...values, 99]),
      usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
    });
    buffers.push(buffer);
    return graph.createDataView(
      graph.importBuffer({id, byteLength: buffer.byteLength, usage: buffer.usage}, buffer),
      {format: 'uint32', length: values.length, byteOffset: 4}
    );
  }
  function floating(id: string, values: number[]) {
    const buffer = device!.createBuffer({
      data: new Float32Array([99, ...values, 99]),
      usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
    });
    buffers.push(buffer);
    return graph.createDataView(
      graph.importBuffer({id, byteLength: buffer.byteLength, usage: buffer.usage}, buffer),
      {format: 'float32', length: values.length, byteOffset: 4}
    );
  }
  const offsets = unsigned('offsets', [1, 4, 5, 6, 8]);
  const neighbors = unsigned('neighbors', [99, 0, 1, 1, 0, 3, 2, 99, 0]);
  const communityBufferIndex = buffers.length;
  const communities = unsigned('communities', [0, 0, 2, 2]);
  const weights = floating('weights', [99, 2, 1, 3, 1, 4, 5, -1, 99]);
  const maskBufferIndex = buffers.length;
  const vertexMask = unsigned('vertices', [1, 1, 1, 1]);
  const slotMaskBufferIndex = buffers.length;
  const adjacencyMask = unsigned('slots', [1, 1, 1, 1, 1, 1, 1, 1, 1]);
  const outputBufferIndex = buffers.length;
  const output = floating('output', [0]);
  const validBufferIndex = buffers.length;
  const valid = unsigned('valid', [0]);
  addGPUGraphAlgorithmsModularity(graph, {
    offsets,
    neighbors,
    communities,
    weights,
    vertexMask,
    adjacencyMask,
    output,
    valid,
    directed
  });
  const compiled = graph.compile();
  try {
    for (const includeSecondComponent of [true, false]) {
      buffers[maskBufferIndex].write(new Uint32Array([1, 1, 1, includeSecondComponent ? 1 : 0]), 4);
      buffers[slotMaskBufferIndex].write(
        new Uint32Array([1, 1, includeSecondComponent ? 0 : 1, 1, 1, 1, 1, 1, 1]),
        4
      );
      buffers[communityBufferIndex].write(
        new Uint32Array([0, 0, 2, includeSecondComponent ? 2 : 0xffffffff]),
        4
      );
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {parameters: undefined});
      device.submit(encoder.finish());
      const bytes = await buffers[outputBufferIndex].readAsync();
      const values = new Float32Array(bytes.buffer, bytes.byteOffset, 3);
      const edges = [
        [0, 0, 2],
        ...(includeSecondComponent ? [] : [[0, 1, 1]]),
        [0, 1, 3],
        [1, 0, 1],
        ...(includeSecondComponent
          ? [
              [2, 3, 4],
              [3, 2, 5]
            ]
          : [])
      ];
      const total = edges.reduce((sum, edge) => sum + edge[2], 0);
      const expected = [0, 2].reduce((score, community) => {
        let outgoing = 0,
          incoming = 0,
          internal = 0;
        for (const [source, target, weight] of edges) {
          const sourceCommunity = source < 2 ? 0 : 2;
          const targetCommunity = target < 2 ? 0 : 2;
          if (sourceCommunity === community) outgoing += weight;
          if (targetCommunity === community) incoming += weight;
          if (sourceCommunity === community && targetCommunity === community) internal += weight;
        }
        return (
          score +
          internal / total -
          (directed
            ? (outgoing * incoming) / (total * total)
            : ((outgoing + incoming) / (2 * total)) ** 2)
        );
      }, 0);
      expect(values[1]).toBeCloseTo(expected, 5);
      expect([values[0], values[2]]).toEqual([99, 99]);
      const validity = await buffers[validBufferIndex].readAsync();
      expect(new Uint32Array(validity.buffer, validity.byteOffset, 3)[1]).toBe(1);
    }
  } finally {
    compiled.destroy();
    for (const buffer of buffers) buffer.destroy();
  }
});
