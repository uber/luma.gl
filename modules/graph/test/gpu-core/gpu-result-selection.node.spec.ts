// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, expectTypeOf, test} from 'vitest';
import type {Device, Texture, TextureView} from '@luma.gl/core';
import {
  GPUGraph,
  GPUExpressionOperation,
  gpuGraph,
  type GPUGraphOutput,
  type GPUGraphOutputs,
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

/** Exercise default inference through the shared public compile, run and prepare signatures. */
export function checkUncheckedSelectionTypes(
  graph: GPUGraph | GPUSimpleGraph,
  device: Device,
  names: string[],
  possibleNames: readonly ('positions' | 'image')[],
  name: 'positions' | 'image',
  pattern: `tile-${number}`
) {
  const implicit = graph.compile(device);
  expectTypeOf<Awaited<ReturnType<typeof implicit.run>>>().toEqualTypeOf<GPUGraphOutputs>();
  const dynamic = graph.compile(device, {outputs: names});
  expectTypeOf<Awaited<ReturnType<typeof dynamic.run>>>().toEqualTypeOf<GPUGraphOutputs>();
  const subset = graph.compile(device, {outputs: possibleNames});
  expectTypeOf<Awaited<ReturnType<typeof subset.run>>>().toEqualTypeOf<GPUGraphOutputs>();
  const choice = graph.compile(device, {outputs: [name]});
  expectTypeOf<ReturnType<typeof choice.prepare>['outputs']>().toEqualTypeOf<GPUGraphOutputs>();
  const tile = graph.compile(device, {outputs: [pattern]});
  expectTypeOf<Awaited<ReturnType<typeof tile.run>>>().toEqualTypeOf<GPUGraphOutputs>();
  const named = graph.compile(device, {outputs: ['positions', 'image']});
  type Named = Record<'positions' | 'image', GPUGraphOutput>;
  expectTypeOf<Awaited<ReturnType<typeof named.run>>>().toEqualTypeOf<Named>();
  expectTypeOf<ReturnType<typeof named.prepare>['outputs']>().toEqualTypeOf<Named>();
  const empty = graph.compile(device, {outputs: []});
  expectTypeOf<keyof Awaited<ReturnType<typeof empty.run>>>().toBeNever();
  const explicit = graph.compile<{positions: GPUVector<'float32x2'>}>(device, {
    outputs: ['positions']
  });
  expectTypeOf<Awaited<ReturnType<typeof explicit.run>>>().toEqualTypeOf<{
    positions: GPUVector<'float32x2'>;
  }>();
}
