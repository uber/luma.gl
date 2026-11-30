// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, test, vi} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUGraph, gpuUpload, gpuCompact, gpuExpression} from '@luma.gl/graph/gpu-graph';
import {gpuConnectedComponents, gpuVertexDegree} from '@luma.gl/graph/gpu-graph-algorithms';
import {gpuIf} from '../../src/gpu-core/gpu-control-flow-operation';
import {gpuMultiplyAdd, gpuDotProduct} from '../../src/gpu-core/gpu-semantic-vector-operation';
import {Buffer} from '@luma.gl/core';
import {gpuAdvanceSpheres, gpuStepSphereWorld, GPUSphereWorld} from '@luma.gl/graph/gpu-physics';
import {GPUVector, GPUData} from '@luma.gl/graph/gpu-data';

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
  graph.add([gpuDotProduct.bind({left: 'scaled', right: 'x', output: 'total'})]);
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

test('vertex degree produces one row per vertex including isolated vertices', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const graph = new GPUGraph();
  graph.add(gpuUpload, {output: 'rows', format: 'uint32', data: new Uint32Array([0, 2, 2, 3])});
  graph.add(gpuVertexDegree, {offsets: 'rows', output: 'degrees', vertexCount: 3});
  const compiled = graph.compile<{degrees: GPUVector<'uint32'>}>(device, {outputs: ['degrees']});
  try {
    const {degrees} = await compiled.run({});
    try {
      const chunk = degrees.data[0];
      const bytes = await chunk.buffer.readAsync(chunk.byteOffset, 12);
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 3))).toEqual([2, 0, 1]);
    } finally {
      degrees.destroy();
    }
  } finally {
    compiled.destroy();
  }
});

test('free sphere motion advances borrowed state twice on a caller encoder', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const vector = (rows: number[]) =>
    new GPUVector({
      type: 'data',
      format: 'float32x4',
      ownsData: true,
      data: [
        new GPUData({
          format: 'float32x4',
          length: rows.length / 4,
          ownsBuffer: true,
          buffer: device.createBuffer({
            data: new Float32Array(rows),
            usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
          })
        })
      ]
    });
  const positions = vector([1, 2, 3, 1, 4, 5, 6, 2, 7, 8, 9, -1]);
  const velocities = vector([2, -4, 1, 1, 6, 6, 6, 0, 1, 1, 1, 1]);
  const graph = new GPUGraph();
  graph.addState('centers', {type: 'vector', format: 'float32x4'});
  graph.addInput('motion', {type: 'vector', format: 'float32x4'});
  graph.addInput('seconds', {type: 'scalar', format: 'float32'});
  graph.add(gpuAdvanceSpheres, {positions: 'centers', velocities: 'motion', timeStep: 'seconds'});
  const compiled = graph.compile(device, {outputs: ['centers']});
  const encoder = device.createCommandEncoder();
  try {
    const frame = {
      inputs: {motion: velocities, seconds: 0.5},
      state: {centers: positions}
    };
    const first = compiled.prepare(frame);
    const second = compiled.prepare(frame);
    try {
      first.encode(encoder);
      second.encode(encoder);
      device.submit(encoder.finish());
      const bytes = await positions.data[0].buffer.readAsync();
      expect(Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, 12))).toEqual([
        3, -2, 4, 1, 4, 5, 6, 2, 7, 8, 9, -1
      ]);
    } finally {
      second.destroy();
      first.destroy();
    }
  } finally {
    encoder.destroy();
    compiled.destroy();
    positions.destroy();
    velocities.destroy();
  }
});

test('GPU-predicated sphere-plane collision feeds a height mask and stable ID compaction', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const sphereRows = (rows: number[]) => {
    const buffer = device.createBuffer({
      data: new Float32Array(rows),
      usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
    });
    const vector = new GPUVector({
      type: 'data',
      format: 'float32x4',
      ownsData: true,
      data: [new GPUData({format: 'float32x4', length: rows.length / 4, buffer, ownsBuffer: true})]
    });
    return {buffer, vector};
  };
  const positions = sphereRows([0, 0, 1.02, 1, 5, 0, 2, 1, 10, 0, 1, 1]);
  const velocities = sphereRows([0, 0, -1, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  const world = new GPUSphereWorld({
    positions: positions.buffer,
    velocities: velocities.buffer,
    count: 3,
    gravity: [0, 0, 0],
    plane: {},
    restitution: 1,
    restitutionThreshold: 0,
    timeStep: 1 / 16,
    iterations: 2,
    warmStarting: true
  });
  const graph = new GPUGraph();
  graph.addState('centers', {type: 'vector', format: 'float32x4'});
  graph.addState('motion', {type: 'vector', format: 'float32x4'});
  const enabled = graph.addInput('enabled', {type: 'scalar', format: 'uint32'});
  graph.addInput('height', {type: 'scalar', format: 'float32'});
  graph.addInput('ids', {type: 'vector', format: 'uint32'});
  const ids = new GPUVector({
    type: 'data',
    format: 'uint32',
    ownsData: true,
    data: [[41], [17, 93]].map(
      rows =>
        new GPUData({
          format: 'uint32',
          length: rows.length,
          ownsBuffer: true,
          buffer: device.createBuffer({
            data: new Uint32Array(rows),
            usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
          })
        })
    )
  });
  graph.add(gpuIf, {
    predicate: {id: 'simulate', source: 'gpu', value: enabled},
    body: gpuStepSphereWorld.bind({world, positions: 'centers', velocities: 'motion'})
  });
  graph.add(gpuExpression, {output: 'above', expression: 'centers.z > height'});
  graph.add(gpuCompact, {input: 'ids', flags: 'above', output: 'selected', count: 'count'});
  const program = graph.compile<Record<'selected' | 'count', GPUVector<'uint32'>>>(device, {
    outputs: ['selected', 'count']
  });
  const encoder = device.createCommandEncoder();
  const frames = [];
  const submit = vi.spyOn(device, 'submit');
  try {
    // Swapping same-format world buffers must fail before any solver work is recorded.
    expect(() =>
      program.prepare({
        inputs: {ids, height: 1.01, enabled: 1},
        state: {centers: velocities.vector, motion: positions.vector}
      })
    ).toThrow();
    for (const enabledValue of [0, 1, 1]) {
      const frame = program.prepare({
        inputs: {ids, height: 1.01, enabled: enabledValue},
        state: {centers: positions.vector, motion: velocities.vector}
      });
      frames.push(frame);
      frame.encode(encoder);
    }
    expect(submit).not.toHaveBeenCalled();
    device.submit(encoder.finish());
    expect(submit).toHaveBeenCalledTimes(1);
    for (const [index, {outputs}] of frames.entries()) {
      const read = async (vector: GPUVector<'uint32'>, length: number) => {
        const rows = await Promise.all(
          vector.data.map(async chunk => {
            const bytes = await chunk.buffer.readAsync(chunk.byteOffset, chunk.length * 4);
            return Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, chunk.length));
          })
        );
        return rows.flat().slice(0, length);
      };
      const [count] = await read(outputs.count, 1);
      const expected = index === 1 ? [17] : [41, 17];
      expect(count).toBe(expected.length);
      expect(await read(outputs.selected, count)).toEqual(expected);
    }
  } finally {
    submit.mockRestore();
    for (const frame of frames) {
      frame.destroy();
      frame.outputs.selected.destroy();
      frame.outputs.count.destroy();
    }
    encoder.destroy();
    program.destroy();
    ids.destroy();
    world.destroy();
    positions.vector.destroy();
    velocities.vector.destroy();
  }
});
