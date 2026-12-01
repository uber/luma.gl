// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUGraphAlgorithmsData} from '@luma.gl/graph/gpu-graph-algorithms';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {expect, it, vi} from 'vitest';

it('GPUGraphAlgorithmsData preserves caller-owned WebGPU graph chunks without executing GPU work', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const buffers: Buffer[] = [];
  const sourceVertices = createGraphVector(device, buffers, 'sources', 'uint32', [
    Uint32Array.from([0, 2]),
    new Uint32Array(0),
    Uint32Array.from([2, 3, 6])
  ]);
  const targetVertices = createGraphVector(device, buffers, 'targets', 'uint32', [
    Uint32Array.from([1, 4]),
    new Uint32Array(0),
    Uint32Array.from([3, 5, 7])
  ]);
  const edgeWeights = createGraphVector(device, buffers, 'weights', 'float32', [
    Float32Array.from([0.5, 2]),
    new Float32Array(0),
    Float32Array.from([1, 4, 8])
  ]);
  const edgeIds = createGraphVector(device, buffers, 'edge-ids', 'uint32', [
    Uint32Array.from([10, 42]),
    new Uint32Array(0),
    Uint32Array.from([99, 101, 102])
  ]);
  const createBufferSpy = vi.spyOn(device, 'createBuffer');
  const submitSpy = vi.spyOn(device, 'submit');
  const readbackSpies = buffers.map(buffer => vi.spyOn(buffer, 'readAsync'));

  try {
    const graph = new GPUGraphAlgorithmsData({
      vertexCount: 9,
      sourceVertices,
      targetVertices,
      edgeWeights,
      edgeIds,
      directed: false
    });

    expect(graph.vertexCount, 'explicit vertex counts retain isolated vertices').toBe(9);
    expect(graph.edgeCount, 'undirected metadata does not symmetrize source edges').toBe(5);
    expect(graph.directed, 'caller-selected directedness remains explicit').toBe(false);
    expect(graph.sourceVertices, 'source vector identity is preserved').toBe(sourceVertices);
    expect(graph.targetVertices, 'target vector identity is preserved').toBe(targetVertices);
    expect(graph.edgeWeights, 'float32 weight vector identity is preserved').toBe(edgeWeights);
    expect(graph.edgeIds, 'stable uint32 edge ID vector identity is preserved').toBe(edgeIds);

    for (const vector of [sourceVertices, targetVertices, edgeWeights, edgeIds]) {
      expect(
        vector.data.map(chunk => chunk.length),
        `${vector.name} retains its empty middle GPUData chunk`
      ).toEqual([2, 0, 3]);
      for (const chunk of vector.data) {
        expect(
          Boolean(buffers.some(buffer => buffer === chunk.buffer)),
          `${vector.name} borrows its original buffer`
        ).toBe(true);
      }
    }

    expect(createBufferSpy.mock.calls.length, 'construction allocates no GPU buffers').toBe(0);
    expect(submitSpy.mock.calls.length, 'construction submits no GPU commands').toBe(0);
    expect(
      Boolean(readbackSpies.every(spy => spy.mock.calls.length === 0)),
      'construction never reads source buffers back to the CPU'
    ).toBe(true);

    for (const vector of [sourceVertices, targetVertices, edgeWeights, edgeIds]) {
      vector.destroy();
    }
    expect(
      Boolean(buffers.every(buffer => !buffer.destroyed)),
      'destroying borrowed vectors leaves every WebGPU buffer under caller ownership'
    ).toBe(true);
  } finally {
    createBufferSpy.mockRestore();
    submitSpy.mockRestore();
    for (const spy of readbackSpies) {
      spy.mockRestore();
    }
    for (const vector of [sourceVertices, targetVertices, edgeWeights, edgeIds]) {
      vector.destroy();
    }
    for (const buffer of buffers) {
      buffer.destroy();
    }
  }
});

/** Creates borrowed scalar GPU vectors without changing empty source chunk boundaries. */
function createGraphVector<Format extends 'uint32' | 'float32'>(
  device: Device,
  buffers: Buffer[],
  name: string,
  format: Format,
  chunks: readonly (Uint32Array | Float32Array)[]
): GPUVector<Format> {
  const data = chunks.map((values, chunkIndex) => {
    const buffer = device.createBuffer({
      id: `${name}-chunk-${chunkIndex}`,
      data: values.length > 0 ? values : new Uint32Array(1),
      usage: Buffer.STORAGE | Buffer.COPY_DST
    });
    buffers.push(buffer);
    return new GPUData<Format>({
      buffer,
      format,
      length: values.length,
      ownsBuffer: false
    });
  });

  return new GPUVector<Format>({type: 'data', name, format, data, ownsData: false});
}
