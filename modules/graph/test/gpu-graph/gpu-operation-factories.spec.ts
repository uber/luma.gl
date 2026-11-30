// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, test} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUGraph, gpuUpload, gpuCompact} from '@luma.gl/graph';
import {gpuConnectedComponents} from '@luma.gl/graph/gpu-graph-algorithms';
import {gpuMultiplyAdd, gpuDotProduct} from '@luma.gl/graph/gpu-core';
import type {GPUVector} from '@luma.gl/graph/gpu-data';

test('connected component labels feed compaction through logical ports', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const graph = new GPUGraph();
  // Forward edges 0 -> 1 and 2 -> 3 form two weak components.
  for (const [output, rows] of Object.entries({
    offsets: [0, 1, 1, 2, 2],
    neighbors: [1, 3],
    keep: [0, 1, 0, 1]
  })) {
    graph.add(gpuUpload, {output, format: 'uint32', data: new Uint32Array(rows)});
  }
  graph.add(
    gpuConnectedComponents.bind({
      offsets: 'offsets',
      neighbors: 'neighbors',
      output: 'labels',
      vertexCount: 4,
      iterations: 4
    })
  );
  graph.add(gpuCompact, {input: 'labels', flags: 'keep', output: 'selected', count: 'count'});
  const compiled = graph.compile<Record<'selected' | 'count', GPUVector<'uint32'>>>(device, {
    outputs: ['selected', 'count']
  });
  try {
    const {selected, count} = await compiled.run({});
    try {
      for (const [vector, expected] of [
        [count, [2]],
        [selected, [0, 2]]
      ] as const) {
        const chunk = vector.data[0];
        const bytes = await chunk.buffer.readAsync(chunk.byteOffset, expected.length * 4);
        expect(
          Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, expected.length))
        ).toEqual(expected);
      }
    } finally {
      selected.destroy();
      count.destroy();
    }
  } finally {
    compiled.destroy();
  }
});

test('gpu-core named math operations compose with configured uploads', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const graph = new GPUGraph();
  graph.add(gpuUpload, {output: 'x', format: 'float32', data: new Float32Array([1, 2, 3])});
  graph.add(gpuUpload, {output: 'offset', format: 'float32', data: new Float32Array([2, 1, 0])});
  graph.addInput('scale', {type: 'scalar', format: 'float32'});
  graph.add(gpuMultiplyAdd, {input: 'x', scale: 'scale', addend: 'offset', output: 'scaled'});
  graph.add(gpuDotProduct, {left: 'scaled', right: 'x', output: 'total'});
  const compiled = graph.compile<Record<'total', GPUVector<'float32'>>>(device, {
    outputs: ['total']
  });
  try {
    const {total} = await compiled.run({inputs: {scale: 2}});
    try {
      const chunk = total.data[0];
      const bytes = await chunk.buffer.readAsync(chunk.byteOffset, 4);
      expect(new Float32Array(bytes.buffer, bytes.byteOffset, 1)[0]).toBe(32);
    } finally {
      total.destroy();
    }
  } finally {
    compiled.destroy();
  }
});
