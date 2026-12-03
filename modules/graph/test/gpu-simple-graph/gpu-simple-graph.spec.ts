// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUCompositeOperation} from '../../src/gpu-core/gpu-operation';
import {Buffer} from '@luma.gl/core/api';
import {GPUData} from '@luma.gl/graph/gpu-data';
import {expect, it} from 'vitest';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUDataEvaluator, add, multiply} from '@luma.gl/graph/gpu-simple-graph';
import {GPUSimpleGraph, GPUSimpleGraphOperation} from '@luma.gl/graph/gpu-simple-graph';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {GPUGraphScalarLiteral} from '../../src/gpu-core/gpu-semantic-state-operation';
import {GPUGraphScalarOperation} from '../../src/gpu-core/gpu-semantic-scalar-operation';
import {GPUGraphVectorMADD} from '../../src/gpu-core/gpu-semantic-vector-operation';
import {GPUGraphCompiler} from '../../src/gpu-core/gpu-graph-compiler';

for (const [backend, getDevice] of [
  ['webgl', getWebGLTestDevice],
  ['webgpu', getWebGPUTestDevice]
] as const) {
  it(`GPUSimpleGraph executes a row map on ${backend} without graph-managed readback`, async () => {
    const device = await getDevice();
    const graph = new GPUSimpleGraph(device);
    const source = graph.addEvaluator(
      'source',
      GPUDataEvaluator.fromArray(new Float32Array([1, 2, 3]), {size: 1})
    );
    const output = add(multiply(source, 2), 1);
    graph.add([
      new GPUCompositeOperation({
        operations: [new GPUSimpleGraphOperation({id: 'output', evaluator: output})],
        ...{id: 'map'}
      })
    ]);
    const compiled = graph.compile();
    expect(compiled.supportsCallerOwnedEncoding).toBe(false);
    try {
      const result = await compiled.run();
      expect(result.output.length).toBe(3);
      expect(output.value).toBeUndefined();
      expect(Array.from(await output.readValue())).toEqual([3, 5, 7]);
    } finally {
      output.destroy();
      source.destroy();
    }
  });
}

for (const [backend, getDevice] of [
  ['webgl', getWebGLTestDevice],
  ['webgpu', getWebGPUTestDevice]
] as const) {
  it(`executes semantic chains and branches with default operation IDs and chunked bindings on ${backend}`, async () => {
    const device = await getDevice();
    const buffers: Buffer[] = [];
    const makeChunk = (values: number[]) => {
      const buffer = device.createBuffer({
        data: new Float32Array(values),
        usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
      });
      buffers.push(buffer);
      return new GPUData({buffer, format: 'float32', length: values.length});
    };
    const bindings = {vectors: {input: [makeChunk([1, 2]), makeChunk([3, 4])]}};
    const program = new GPUGraph();
    const input = program.compiler.vector('input', 'float32', 4, {
      external: true,
      chunkLengths: [2, 2]
    });
    const middle = program.compiler.vector('middle', 'float32', 4, {chunkLengths: [2, 2]});
    const output = program.compiler.vector('output', 'float32', 4, {chunkLengths: [2, 2]});
    const branch = program.compiler.vector('branch', 'float32', 4, {chunkLengths: [2, 2]});
    const initialScale = program.compiler.scalar('initial-scale', 'float32');
    const scale = program.compiler.scalar('scale', 'float32');
    program.add(
      new GPUCompositeOperation({
        operations: [
          new GPUGraphScalarLiteral({output: initialScale, value: 4}),
          new GPUGraphScalarOperation({operation: 'sqrt', left: initialScale, output: scale}),
          new GPUGraphVectorMADD({input, addend: input, output: middle, scale}),
          new GPUCompositeOperation({
            operations: [
              new GPUGraphVectorMADD({input: middle, addend: input, output, scale}),
              new GPUGraphVectorMADD({input: middle, addend: middle, output: branch, scale})
            ]
          })
        ]
      })
    );
    const compiled = new GPUSimpleGraph(device)
      .add(program.operations)
      .compile({bindings, outputs: ['middle', 'output', 'branch']});
    try {
      expect(compiled.operationTree).toEqual(program.operationTree);
      const result = await compiled.run();
      expect(result.output.data.map(chunk => chunk.length)).toEqual([2, 2]);
      const values: number[] = [];
      for (const chunk of result.output.data) {
        const reader = GPUDataEvaluator.fromGPUData(chunk);
        values.push(...(await reader.readValue()));
        reader.destroy();
      }
      expect(values).toEqual([7, 14, 21, 28]);
      for (const [name, expected] of [
        ['middle', [3, 6, 9, 12]],
        ['branch', [9, 18, 27, 36]]
      ] as const) {
        const actual: number[] = [];
        for (const chunk of result[name].data) {
          const reader = GPUDataEvaluator.fromGPUData(chunk);
          actual.push(...(await reader.readValue()));
          reader.destroy();
        }
        expect(actual).toEqual(expected);
      }
      expect((await compiled.run()).output).toBe(result.output);
      if (backend === 'webgpu') {
        // The identical program and bindings are accepted by the unchanged full compiler.
        const fullCompilation = new GPUGraphCompiler(device).compile(program, bindings);
        const fullGraph = fullCompilation.graph.compile();
        try {
          const encoder = device.createCommandEncoder();
          fullGraph.encode(encoder, {parameters: undefined});
          device.submit(encoder.finish());
        } finally {
          fullGraph.destroy();
        }
      }
    } finally {
      compiled.destroy();
      await expect(compiled.outputs.output.evaluate(device)).rejects.toThrow('destroyed');
      for (const buffer of buffers) buffer.destroy();
    }
  });
}
