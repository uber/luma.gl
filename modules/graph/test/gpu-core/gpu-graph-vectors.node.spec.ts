// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {gpuGraphOperationConfiguration} from '../../src/gpu-core/gpu-operation-definition';
import {GPUVectorScalarMADD} from '../../src/gpu-core/gpu-elementwise-scalar';
import {createGPUScalar} from '../../src/gpu-core/gpu-scalar';
import {alignGraphVectorViews} from '../../src/gpu-core/graph-vector-view-utils';
import {expect, test, vi} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {NullDevice} from '@luma.gl/core/test-utils';
import {GPUData, GPUVector, type GPUVectorLike} from '@luma.gl/graph/gpu-data';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {createGPUConjugateGradientGraph} from '../../src/gpu-core/gpu-conjugate-gradient-program';
import {GPUGraphCompiler} from '../../src/gpu-core/gpu-graph-compiler';
import {
  GPUGraphVectorMADD,
  GPUGraphDotProduct,
  gpuDotProduct
} from '../../src/gpu-core/gpu-semantic-vector-operation';
import {gpuScalarLiteral} from '../../src/gpu-core/gpu-semantic-state-operation';
import {GPUConditionalOperation} from '../../src/gpu-core/gpu-control-flow-operation';

function makeDevice() {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  Object.defineProperty(device, 'limits', {
    value: {
      ...device.limits,
      maxComputeWorkgroupsPerDimension: 65535,
      maxStorageBufferBindingSize: 128 * 1024 * 1024
    }
  });
  return device;
}

function makeChunk(
  device: NullDevice,
  length: number,
  byteOffset = 0,
  byteStride = 4,
  buffer: GPUData<'float32'>['buffer'] = device.createBuffer({
    byteLength: 128,
    usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
  })
) {
  return new GPUData({buffer, format: 'float32', length, byteOffset, byteStride});
}

test('program binding preserves zero-copy chunks, empty batches, shared buffers and layouts', () => {
  const device = makeDevice();
  const first = makeChunk(device, 2, 8, 8);
  const empty = makeChunk(device, 0, 24, 8, first.buffer);
  const last = makeChunk(device, 3, 32, 8, first.buffer);
  const data = [first, empty, last] as const;
  const source = new GPUVector({type: 'data', name: 'source', data});
  const allocate = vi.spyOn(device, 'createBuffer');
  const structural: GPUVectorLike<'float32'> = {format: 'float32', length: 5, data};
  for (const binding of [data, source, structural]) {
    const program = new GPUGraph();
    program.compiler.vector('input', 'float32', 5, {external: true, chunkLengths: [2, 0, 3]});
    const compilation = new GPUGraphCompiler(device).compile(program, {
      vectors: {input: binding}
    });
    const vector = compilation.vectors.get('input')!;
    expect(vector.valueLength).toBe(5);
    expect(vector.stride).toBe(first.stride);
    expect(vector.name).toBe(binding === source ? 'source' : 'input');
    expect(vector.chunks.map(chunk => [chunk.offset, chunk.length])).toEqual([
      [0, 2],
      [2, 0],
      [2, 3]
    ]);
    expect(
      vector.data.map(chunk => [chunk.byteOffset, chunk.byteStride, chunk.rowByteLength])
    ).toEqual([
      [8, 8, 4],
      [24, 8, 4],
      [32, 8, 4]
    ]);
    expect(vector.data.every(chunk => chunk.buffer === vector.data[0].buffer)).toBe(true);
    expect(vector.data[0].buffer.defaultBuffer).toBe(first.buffer);
    expect(source.chunks.map(chunk => chunk.offset)).toEqual([0, 2, 2]);
    expect(source.data[0]).toBe(first);
  }
  expect(allocate).not.toHaveBeenCalled();
  device.destroy();
});

test('program transients retain explicit partition lengths and binding shape is checked', () => {
  const device = makeDevice();
  const program = new GPUGraph();
  program.compiler.vector('scratch', 'float32', 5, {chunkLengths: [2, 0, 3]});
  expect(
    new GPUGraphCompiler(device)
      .compile(program)
      .vectors.get('scratch')!
      .data.map(chunk => chunk.length)
  ).toEqual([2, 0, 3]);
  expect(() => program.compiler.vector('invalid', 'float32', 5, {chunkLengths: [2, 2]})).toThrow(
    /chunk lengths/
  );
  const external = new GPUGraph();
  external.compiler.vector('input', 'float32', 5, {external: true, chunkLengths: [2, 3]});
  expect(() =>
    new GPUGraphCompiler(device).compile(external, {vectors: {input: makeChunk(device, 4)}})
  ).toThrow(/length/);
  expect(() =>
    new GPUGraphCompiler(device).compile(external, {vectors: {input: makeChunk(device, 5)}})
  ).toThrow(/topology/);
  const wrongFormat = new GPUData({
    buffer: makeChunk(device, 5).buffer,
    format: 'uint32',
    length: 5
  });
  expect(() =>
    new GPUGraphCompiler(device).compile(external, {vectors: {input: wrongFormat}})
  ).toThrow(/format/i);
  device.destroy();
});

test('MADD and dot product lower differing chunk boundaries, including GPU predicates', () => {
  const device = makeDevice();
  const program = new GPUGraph();
  const input = program.compiler.vector('input', 'float32', 5, {external: true});
  const addend = program.compiler.vector('addend', 'float32', 5, {external: true});
  const output = program.compiler.vector('output', 'float32', 5, {chunkLengths: [3, 2]});
  const scale = program.compiler.scalar('scale', 'float32');
  const total = program.compiler.scalar('total', 'float32');
  const active = program.compiler.scalar('active', 'uint32');
  program.add([
    gpuScalarLiteral[gpuGraphOperationConfiguration]({output: active, value: 1}),
    gpuScalarLiteral[gpuGraphOperationConfiguration]({output: scale, value: 2}),
    new GPUConditionalOperation({
      predicate: {id: 'enabled', source: 'gpu', value: active},
      body: [
        new GPUGraphVectorMADD({id: 'madd', input, addend, output, scale}),
        new GPUGraphDotProduct({id: 'dot', left: input, right: addend, output: total})
      ]
    })
  ]);
  const compilation = new GPUGraphCompiler(device).compile(program, {
    vectors: {
      input: [makeChunk(device, 2), makeChunk(device, 0), makeChunk(device, 3)],
      addend: [makeChunk(device, 1), makeChunk(device, 4)]
    }
  });
  const ids = compilation.lowering.nodes.map(node => node.nodeId);
  expect(ids.filter(id => /^madd-chunk-\d+$/.test(id))).toHaveLength(4);
  expect(ids.filter(id => /^dot-chunk-\d+-level-0$/.test(id))).toHaveLength(3);
  expect(compilation.vectors.get('input')!.data.map(chunk => chunk.length)).toEqual([2, 0, 3]);
  device.destroy();
});

test('an empty chunk array remains an empty logical vector and dot writes zero', () => {
  const device = makeDevice();
  const program = new GPUGraph();
  const input = program.compiler.vector('empty', 'float32', 0, {external: true});
  const output = program.compiler.scalar('total', 'float32');
  program.add(gpuDotProduct, {left: input.id, right: input.id, output: output.id});
  const compilation = new GPUGraphCompiler(device).compile(program, {vectors: {empty: []}});
  expect(compilation.vectors.get('empty')!.data).toHaveLength(0);
  expect(compilation.lowering.nodes).toHaveLength(1);
  device.destroy();
});

test('implicit transient topology respects storage binding capacity', () => {
  const device = makeDevice();
  Object.defineProperty(device, 'limits', {
    value: {...device.limits, maxStorageBufferBindingSize: 16}
  });
  const program = new GPUGraph();
  program.compiler.vector('large', 'float32', 11);
  const compilation = new GPUGraphCompiler(device).compile(program);
  expect(
    compilation.vectors.get('large')!.chunks.map(chunk => [chunk.offset, chunk.length])
  ).toEqual([
    [0, 4],
    [4, 4],
    [8, 3]
  ]);
  device.destroy();
});

test('alignment preserves identical views and distinguishes different subranges', () => {
  const device = makeDevice();
  const graph = new GPUCommandGraph(device);
  const data = graph.importGPUVector(
    'data',
    new GPUVector({
      type: 'data',
      name: 'data',
      data: [makeChunk(device, 5)]
    })
  );
  const split = graph.importGPUVector(
    'split',
    new GPUVector({
      type: 'data',
      name: 'split',
      data: [makeChunk(device, 2), makeChunk(device, 3)]
    })
  );
  const original = data.data[0];
  const whole = alignGraphVectorViews(graph, [data, data]);
  expect(whole[0][0]).toBe(original);
  expect(whole[0][1]).toBe(original);
  const spans = alignGraphVectorViews(graph, [data, split, data]);
  expect(spans.map(span => span[0].length)).toEqual([2, 3]);
  for (const span of spans) expect(span[0]).toBe(span[2]);
  expect(spans[0][0]).not.toBe(spans[1][0]);
  expect(spans[0][0].byteOffset).toBe(0);
  expect(spans[1][0].byteOffset).toBe(8);
  // Distinct source views retain distinct identities; partial writable overlap remains invalid.
  const other = graph.createDataView(original.buffer, {
    format: 'float32',
    length: 5,
    byteOffset: 4
  });
  const separate = alignGraphVectorViews(graph, [original, other]);
  expect(separate[0][0]).not.toBe(separate[0][1]);
  const scale = createGPUScalar(graph, 'scale', 'float32');
  expect(() =>
    graph.add(
      new GPUVectorScalarMADD({
        input: original,
        addend: other,
        output: original,
        scale
      })
    )
  ).toThrow(/overlapping writable storage bindings/);
  device.destroy();
});

test('conjugate-gradient program lowers its in-place vector updates', () => {
  const device = makeDevice();
  const {program, rowOffsets, columnIndices, values, rhs, solution} =
    createGPUConjugateGradientGraph({
      size: 2,
      nonZeros: 2,
      maxIterations: 2,
      toleranceSquared: 1e-8
    });
  const makeData = (format: 'float32' | 'uint32', length: number) =>
    new GPUData({
      buffer: device.createBuffer({byteLength: 16, usage: Buffer.STORAGE}),
      format,
      length
    });
  const result = new GPUGraphCompiler(device).compile(program, {
    vectors: {
      [rowOffsets.id]: makeData('uint32', 3),
      [columnIndices.id]: makeData('uint32', 2),
      [values.id]: makeData('float32', 2),
      [rhs.id]: makeData('float32', 2),
      [solution.id]: makeData('float32', 2)
    }
  });
  for (const operation of ['x-update', 'r-update', 'p-update']) {
    expect(result.lowering.nodes.some(node => node.nodeId.includes(operation))).toBe(true);
  }
  device.destroy();
});
