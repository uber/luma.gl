// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, expectTypeOf, test} from 'vitest';
import type {Device, Texture, TextureView} from '@luma.gl/core';
import {
  GPUGraph,
  GPUExpressionOperation,
  gpuGraph,
  type GPUGraphResultSelection
} from '@luma.gl/graph';
import type {CPUVector, GPUVector} from '@luma.gl/graph/gpu-data';
import {GPUSimpleGraph} from '@luma.gl/graph/gpu-simple-graph';
import {GPUExpressionProgram} from '../../src/gpu-core/gpu-expression-plan';

test('checked output selection validates resolved results', () => {
  const graph = new GPUGraph();
  graph.addInput('source', gpuGraph.vector('float32x2'));
  graph.addInput('image', gpuGraph.texture({format: 'rgba8unorm'}));
  graph.add(new GPUExpressionOperation({output: 'lengths', expression: 'length(source)'}));
  const lengths = gpuGraph.vector('float32');
  const image = gpuGraph.texture({format: 'rgba8unorm'});
  expect(new GPUExpressionProgram(graph, {outputs: {lengths, image}}).outputs).toEqual([
    'lengths',
    'image'
  ]);
  expect(new GPUExpressionProgram(graph, {outputs: {}}).outputs).toEqual([]);
  const mismatches: GPUGraphResultSelection[] = [
    {missing: lengths},
    {lengths: gpuGraph.scalar('float32')},
    {lengths: gpuGraph.vector('uint32')},
    {lengths: gpuGraph.vector('float32', {length: 2})}
  ];
  for (const outputs of mismatches) {
    expect(() => new GPUExpressionProgram(graph, {outputs})).toThrow();
  }
  expect(
    () => new GPUExpressionProgram(graph, {outputs: {lengths}, outputLocations: {missing: 'gpu'}})
  ).toThrow(/missing/);
  expect(
    () => new GPUExpressionProgram(graph, {outputs: {image}, outputLocations: {image: 'cpu'}})
  ).toThrow(/image/);
});

// Type-checked by tsconfig.type-tests.json. No device is required to test inference.
export function checkSelectionTypes(graph: GPUGraph | GPUSimpleGraph, device: Device) {
  const compiled = graph.compile(device, {
    outputs: {
      positions: gpuGraph.vector('float32x2'),
      count: gpuGraph.scalar('uint32'),
      image: gpuGraph.texture({format: 'rgba8unorm'})
    },
    outputLocations: {count: 'cpu'}
  });
  type Results = Awaited<ReturnType<typeof compiled.run>>;
  expectTypeOf<Results>().toEqualTypeOf<{
    positions: GPUVector<'float32x2'>;
    count: CPUVector<'uint32'>;
    image: Texture | TextureView;
  }>();
}
