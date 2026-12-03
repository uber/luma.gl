// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {gpuGraphOperationConfiguration} from '../../src/gpu-core/gpu-operation-definition';
import {expect, test} from 'vitest';
import {GPUGraph, gpuGroupAggregate, gpuReduce} from '@luma.gl/graph/gpu-graph';
import {resolveGPUGraphDeclarations} from '../../src/gpu-core/gpu-graph-declarations';

function createProgram() {
  const program = new GPUGraph();
  program.addInput('keys', {type: 'vector', format: 'uint32', length: 4});
  program.addInput('weights', {type: 'vector', format: 'float32', length: 4});
  program.addInput('mask', {type: 'vector', format: 'uint32', length: 4});
  return program;
}

test('aggregation contracts infer group cardinality and reduction format without mutating the graph', () => {
  const program = createProgram();
  program.add(gpuGroupAggregate, {
    keys: 'keys',
    values: 'weights',
    mask: 'mask',
    output: 'groups',
    groupCount: 3,
    operation: 'mean'
  });
  program.add(gpuReduce, {input: 'groups', output: 'extent', operation: 'extent'});
  const resolved = resolveGPUGraphDeclarations(program);
  expect(program.vectors.map(vector => vector.id)).toEqual(['keys', 'weights', 'mask']);
  expect(
    resolved.vectors.slice(3).map(vector => [vector.id, vector.format, vector.length])
  ).toEqual([
    ['groups', 'float32', 3],
    ['extent', 'float32', 2]
  ]);
});

test('count aggregation preserves declared destination shape and accepts typed logical references', () => {
  const program = createProgram();
  const output = program.compiler.vector('counts', 'uint32', 2);
  program.add(gpuGroupAggregate, {
    keys: program.addInput('typedKeys', {type: 'vector', format: 'uint32', length: 4}),
    output,
    operation: 'count'
  });
  const resolved = resolveGPUGraphDeclarations(program);
  expect(resolved.vectors.find(vector => vector.id === 'counts')?.length).toBe(2);
});

for (const format of ['uint32', 'sint32', 'float32'] as const) {
  test(`scalar reduction infers ${format} output`, () => {
    const program = new GPUGraph();
    const input = program.addInput('input', {type: 'vector', format, length: 4});
    program.add(gpuReduce, {input, output: 'sum', operation: 'sum'});
    const resolved = resolveGPUGraphDeclarations(program);
    expect(resolved.vectors[1].format).toBe(format);
    expect(resolved.vectors[1].length).toBe(1);
  });
}

test('semantic operations reject incompatible formats and group counts', () => {
  for (const groupCount of [0, -1, 1.5, Infinity]) {
    expect(() =>
      gpuGroupAggregate[gpuGraphOperationConfiguration]({
        keys: 'keys',
        output: 'counts',
        operation: 'count',
        groupCount
      })
    ).toThrow();
  }
  for (const operation of [
    gpuGroupAggregate[gpuGraphOperationConfiguration]({
      keys: 'weights',
      output: 'counts',
      operation: 'count',
      groupCount: 2
    }),
    gpuGroupAggregate[gpuGraphOperationConfiguration]({
      keys: 'keys',
      values: 'mask',
      output: 'groups',
      operation: 'sum',
      groupCount: 2
    }),
    gpuGroupAggregate[gpuGraphOperationConfiguration]({
      keys: 'keys',
      mask: 'weights',
      output: 'counts',
      operation: 'count',
      groupCount: 2
    }),
    gpuReduce[gpuGraphOperationConfiguration]({
      input: 'weights',
      mask: 'weights',
      output: 'extent',
      operation: 'extent'
    })
  ]) {
    const program = createProgram();
    program.add(operation);
    expect(() => resolveGPUGraphDeclarations(program)).toThrow();
  }
});
