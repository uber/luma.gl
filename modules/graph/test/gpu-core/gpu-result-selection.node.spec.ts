// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, expectTypeOf, test, vi} from 'vitest';
import {NullDevice} from '@luma.gl/core/test-utils';
import type {Device, Texture, TextureView} from '@luma.gl/core/api';
import {
  GPUGraph,
  defineGPUGraphOperation,
  gpuGraphOperationConfiguration,
  gpuCompact,
  gpuExpression,
  gpuUpload,
  type GPUGraphOutput,
  type GPUGraphOutputs,
  type GPUGraphResultSelection
} from '@luma.gl/graph/gpu-graph';
import type {CPUVector, GPUVector} from '@luma.gl/graph/gpu-data';
import {GPUSimpleGraph} from '@luma.gl/graph/gpu-simple-graph';
import {GPUExpressionProgram} from '../../src/gpu-core/gpu-expression-plan';

test('checked output selection validates resolved results', () => {
  const graph = new GPUGraph();
  graph.addInput('source', {type: 'vector', format: 'float32x2'});
  graph.addInput('image', {type: 'texture', format: 'rgba8unorm'});
  graph.add(gpuExpression, {output: 'lengths', expression: 'length(source)'});
  const lengths = {type: 'vector', format: 'float32'} as const;
  const image = {type: 'texture', format: 'rgba8unorm'} as const;
  expect(new GPUExpressionProgram(graph, {outputs: {lengths, image}}).outputs).toEqual([
    'lengths',
    'image'
  ]);
  expect(new GPUExpressionProgram(graph, {outputs: {}}).outputs).toEqual([]);
  const mismatches: GPUGraphResultSelection[] = [
    {missing: lengths},
    {lengths: {type: 'scalar', format: 'float32'} as const},
    {lengths: {type: 'vector', format: 'uint32'} as const},
    // @ts-expect-error Selected outputs accept kind and format only.
    {lengths: {type: 'vector', format: 'float32', length: 2} as const}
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

test('graph.add configures definitions with no required arguments and preserves configured steps', () => {
  const graph = new GPUGraph();
  const parameterless = defineGPUGraphOperation('fixed', () =>
    gpuExpression[gpuGraphOperationConfiguration]({output: 'fixed', expression: 'input + 1'})
  );
  const defaulted = defineGPUGraphOperation('defaulted', (expression = 'input + 2') =>
    gpuExpression[gpuGraphOperationConfiguration]({output: 'defaulted', expression})
  );
  const bound = gpuExpression[gpuGraphOperationConfiguration]({
    output: 'explicit',
    expression: 'input + 3'
  });
  graph.add(parameterless).add(defaulted).add(bound);
  expect(graph.operations.map(operation => 'id' in operation && operation.id)).toEqual([
    parameterless[gpuGraphOperationConfiguration]().id,
    defaulted[gpuGraphOperationConfiguration]().id,
    bound.id
  ]);
  expect(graph.operations[2]).toBe(bound);
});

// Type-checked by tsconfig.type-tests.json. No device is required to test inference.
export function checkSelectionTypes(graph: GPUGraph | GPUSimpleGraph, device: Device) {
  const compiled = graph.compile(device, {
    outputs: {
      positions: {type: 'vector', format: 'float32x2'},
      count: {type: 'scalar', format: 'uint32'},
      image: {type: 'texture', format: 'rgba8unorm'}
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

test('each compilation captures one operation contract and supports retrying a selection', () => {
  const device = new NullDevice({});
  const graph = new GPUSimpleGraph();
  graph.addInput('value', {type: 'scalar', format: 'float32'});
  const operation = gpuExpression[gpuGraphOperationConfiguration]({
    output: 'scaled',
    expression: 'value * 2'
  });
  const contract = vi.spyOn(operation, 'contract', 'get');
  graph.add(operation);
  try {
    expect(() => graph.compile(device, {outputs: ['typo']})).toThrow(/typo/);
    const first = graph.compile(device, {outputs: []});
    try {
      const second = graph.compile(device, {outputs: ['scaled']});
      second.destroy();
      expect(contract).toHaveBeenCalledTimes(3);
    } finally {
      first.destroy();
    }
  } finally {
    contract.mockRestore();
    device.destroy();
  }
});

export function checkTargetTypes(
  graph: GPUGraph | GPUSimpleGraph,
  device: Device,
  vector: GPUVector<'float32'>,
  host: CPUVector<'float32'>,
  texture: Texture
) {
  const compiled = graph.compile(device, {
    outputs: {
      numbers: {type: 'vector', format: 'float32'},
      image: {type: 'texture', format: 'rgba8unorm'}
    }
  });
  compiled.prepare({outputTargets: {numbers: vector, image: texture}});
  // @ts-expect-error Output targets use selected names.
  compiled.run({outputTargets: {missing: vector}});
  // @ts-expect-error Textures cannot back numeric results.
  compiled.prepare({}, {outputTargets: {numbers: texture}});
  // @ts-expect-error Host storage cannot back a GPU output.
  compiled.run({outputTargets: {numbers: host}});
  const readback = graph.compile(device, {
    outputs: {
      a: {type: 'vector', format: 'float32'},
      b: {type: 'vector', format: 'float32'}
    },
    outputLocations: {b: 'cpu'}
  });
  // @ts-expect-error CPU execution owns all results, including GPU-resident siblings.
  readback.run({outputTargets: {a: vector}});
  graph.compile(device, {
    // @ts-expect-error Texture extents belong to declarations.
    outputs: {
      image: {type: 'texture', format: 'rgba8unorm', extent: {width: 2, height: 2}}
    }
  });
  graph.compile(device, {
    outputs: {image: {type: 'texture', format: 'rgba8unorm'}},
    // @ts-expect-error Texture readback is unsupported.
    outputLocations: {image: 'cpu'}
  });
}

/** Compile-only assertions for the two-argument authoring form. */
export function checkCompactionBindingTypes(graph: GPUGraph) {
  graph.add(gpuCompact, {input: 'rows', flags: 'mask', output: 'selected', count: 'length'});
  const scope = graph.createScope();
  scope.add(gpuCompact, {input: 'rows', flags: 'mask', output: 'rowsOut', count: 'length'});
  // @ts-expect-error A nested step requires every output port.
  scope.add(gpuCompact, {input: 'rows', flags: 'mask', output: 'rowsOut'});
  // @ts-expect-error Configured definitions require their declared props.
  scope.add(gpuExpression, {});
  // @ts-expect-error count is a required output port
  graph.add(gpuCompact, {input: 'rows', flags: 'mask', output: 'selected'});
  // @ts-expect-error mask is a value name, while flags is the port name
  graph.add(gpuCompact, {input: 'rows', mask: 'mask', output: 'selected', count: 'length'});
  // @ts-expect-error a definition requires bindings
  graph.add(gpuCompact);
}

export function checkConfiguredOperationTypes(graph: GPUGraph) {
  graph.add(gpuExpression, {expression: 'x + 1', output: 'y'});
  graph.add(
    graph.createScope({id: 'double'}).add(gpuExpression, {expression: 'y * 2', output: 'z'})
  );
  // @ts-expect-error Operation exports are definition objects.
  gpuExpression({expression: 'x', output: 'y'});
  // @ts-expect-error Plain factories are not graph definitions.
  graph.add((output: string) => output, 'y');
  // @ts-expect-error Upload requires data.
  graph.add(gpuUpload, {output: 'x', format: 'float32'});
  // @ts-expect-error The definition requires its configuration.
  graph.add(gpuExpression);
  // @ts-expect-error Expression props do not take an extra argument.
  graph.add(gpuExpression, {expression: 'x + 1', output: 'y'}, {});
}
