// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import type {Buffer} from '@luma.gl/core';
import {Model, ShaderInputs} from '@luma.gl/engine';
import type {ShaderModule} from '@luma.gl/shaders';
import {NullDevice} from '@luma.gl/core/test-utils';

const VERTEX_SOURCE = /* glsl */ `\
#version 300 es
void main() {
  gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
}
`;

const FRAGMENT_SOURCE = /* glsl */ `\
#version 300 es
precision highp float;
out vec4 fragmentColor;
void main() {
  fragmentColor = vec4(1.0);
}
`;

/** Uniform props of the test modules. */
type TransformProps = {scale: number; offset: [number, number]};

/** Shader props of the test models. */
type TestShaderProps = {appTransform: TransformProps; appColor: {tint: number}};

/** A module with a scalar and a vector uniform. */
const APP_TRANSFORM = {
  name: 'appTransform',
  uniformTypes: {scale: 'f32', offset: 'vec2<f32>'},
  defaultUniforms: {scale: 1, offset: [0, 0]},
  dependencies: []
} as unknown as ShaderModule<TransformProps>;

/** A second module, used to check that only changed modules are written. */
const APP_COLOR = {
  name: 'appColor',
  uniformTypes: {tint: 'f32'},
  defaultUniforms: {tint: 0},
  dependencies: []
} as unknown as ShaderModule<{tint: number}>;

/** Records the first four floats of each write to a uniform buffer. */
function recordWrites(buffer: Buffer): number[][] {
  const writes: number[][] = [];
  const write = buffer.write.bind(buffer);
  buffer.write = (data, byteOffset) => {
    const bytes = data as Uint8Array;
    writes.push(Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, 4)));
    write(data, byteOffset);
  };
  return writes;
}

/** Creates a GLSL model on a null device that shares or creates its shader inputs. */
function makeModel(
  device: NullDevice,
  props: {shaderInputs?: ShaderInputs<TestShaderProps>; trackUniformChanges?: boolean}
): Model {
  return new Model(device, {
    id: 'uniform-change-tracking-test',
    vs: VERTEX_SOURCE,
    fs: FRAGMENT_SOURCE,
    modules: props.shaderInputs ? [] : [APP_TRANSFORM, APP_COLOR],
    vertexCount: 1,
    ...props
  });
}

it('Model#updateShaderInputs default path writes uniform values changed in place', () => {
  const device = new NullDevice({});
  const model = makeModel(device, {});
  const writes = recordWrites(model._uniformStore.getManagedUniformBuffer('appTransform'));

  model.updateShaderInputs();
  expect(writes.pop(), 'initial values are written').toEqual([1, 0, 0, 0]);

  const uniforms = model.shaderInputs.getUniformValues()['appTransform'] as {
    scale: number;
    offset: number[];
  };
  uniforms.scale = 2;
  model.updateShaderInputs();
  expect(writes.pop(), 'scalar changed in place is written').toEqual([2, 0, 0, 0]);

  uniforms.offset[1] = 3;
  model.updateShaderInputs();
  expect(writes.pop(), 'array element changed in place is written').toEqual([2, 0, 0, 3]);

  model.updateShaderInputs();
  expect(writes.length, 'unchanged values are not written again').toBe(0);

  model.destroy();
  device.destroy();
});

it('Model#updateShaderInputs with trackUniformChanges writes only changed modules', () => {
  const device = new NullDevice({});
  const model = makeModel(device, {trackUniformChanges: true});
  expect(model.shaderInputs.options.trackUniformChanges, 'option reaches ShaderInputs').toBe(true);

  const transformWrites = recordWrites(model._uniformStore.getManagedUniformBuffer('appTransform'));
  const colorWrites = recordWrites(model._uniformStore.getManagedUniformBuffer('appColor'));
  const passedModules: string[][] = [];
  const setUniforms = model._uniformStore.setUniforms.bind(model._uniformStore);
  model._uniformStore.setUniforms = (uniforms, commandEncoder) => {
    passedModules.push(Object.keys(uniforms));
    setUniforms(uniforms, commandEncoder);
  };

  model.updateShaderInputs();
  expect(passedModules.pop(), 'first update passes all modules').toEqual([
    'appTransform',
    'appColor'
  ]);
  expect(transformWrites.pop(), 'initial transform is written').toEqual([1, 0, 0, 0]);
  expect(colorWrites.pop(), 'initial color is written').toEqual([0, 0, 0, 0]);

  model.updateShaderInputs();
  expect(passedModules.pop(), 'no setProps: no module reaches the store').toEqual([]);

  model.shaderInputs.setProps({appTransform: {scale: 1, offset: [0, 0]}, appColor: {tint: 0}});
  model.updateShaderInputs();
  expect(passedModules.pop(), 'equal values: no module reaches the store').toEqual([]);
  expect(transformWrites.length + colorWrites.length, 'equal values: no upload').toBe(0);

  model.shaderInputs.setProps({appTransform: {offset: [5, 6]}, appColor: {tint: 0}});
  model.updateShaderInputs();
  expect(passedModules.pop(), 'only the changed module reaches the store').toEqual([
    'appTransform'
  ]);
  expect(transformWrites.pop(), 'changed value is written').toEqual([1, 0, 5, 6]);
  expect(colorWrites.length, 'unchanged module is not written').toBe(0);

  const uniforms = model.shaderInputs.getUniformValues()['appTransform'] as {offset: number[]};
  uniforms.offset[0] = 7;
  model.updateShaderInputs();
  expect(transformWrites.length, 'in-place change without setProps is not written').toBe(0);

  model.shaderInputs.setProps({appTransform: {offset: uniforms.offset as [number, number]}});
  model.updateShaderInputs();
  expect(transformWrites.pop(), 'stored array passed to setProps counts as changed').toEqual([
    1, 0, 7, 6
  ]);

  model.destroy();
  device.destroy();
});

it('Model#updateShaderInputs with trackUniformChanges and shared ShaderInputs', () => {
  const device = new NullDevice({});
  const shaderInputs = new ShaderInputs<TestShaderProps>(
    {appTransform: APP_TRANSFORM, appColor: APP_COLOR},
    {trackUniformChanges: true}
  );
  const firstModel = makeModel(device, {shaderInputs});
  const secondModel = makeModel(device, {shaderInputs});
  const firstWrites = recordWrites(firstModel._uniformStore.getManagedUniformBuffer('appColor'));
  const secondWrites = recordWrites(secondModel._uniformStore.getManagedUniformBuffer('appColor'));

  firstModel.updateShaderInputs();
  secondModel.updateShaderInputs();
  expect([firstWrites.pop(), secondWrites.pop()], 'both models write initial values').toEqual([
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);

  shaderInputs.setProps({appColor: {tint: 0.5}});
  firstModel.updateShaderInputs();
  secondModel.updateShaderInputs();
  expect([firstWrites.pop(), secondWrites.pop()], 'both models see one change').toEqual([
    [0.5, 0, 0, 0],
    [0.5, 0, 0, 0]
  ]);

  firstModel.updateShaderInputs();
  secondModel.updateShaderInputs();
  expect(firstWrites.length + secondWrites.length, 'no second upload').toBe(0);

  const replacement = new ShaderInputs<TestShaderProps>(
    {appTransform: APP_TRANSFORM, appColor: APP_COLOR},
    {trackUniformChanges: true}
  );
  replacement.setProps({appColor: {tint: 0.25}});
  firstModel.setShaderInputs(replacement);
  const replacementWrites = recordWrites(
    firstModel._uniformStore.getManagedUniformBuffer('appColor')
  );
  firstModel.updateShaderInputs();
  expect(replacementWrites.pop(), 'new ShaderInputs is written in full').toEqual([0.25, 0, 0, 0]);

  firstModel.destroy();
  secondModel.destroy();
  device.destroy();
});

it('ShaderInputs#trackUniformChanges keeps unchanged module uniforms', () => {
  const tracked = new ShaderInputs<TestShaderProps>(
    {appTransform: APP_TRANSFORM},
    {trackUniformChanges: true}
  );
  const initialUniforms = tracked.moduleUniforms.appTransform;
  const initialRevision = tracked.moduleUniformRevisions.appTransform;

  tracked.setProps({appTransform: {scale: 1, offset: [0, 0]}});
  expect(tracked.moduleUniforms.appTransform, 'equal values keep the object').toBe(initialUniforms);
  expect(tracked.moduleUniformRevisions.appTransform, 'equal values keep the revision').toBe(
    initialRevision
  );

  tracked.setProps({appTransform: {offset: [0, 2]}});
  expect(tracked.moduleUniforms.appTransform, 'changed values are merged').toEqual({
    scale: 1,
    offset: [0, 2]
  });
  expect(tracked.moduleUniformRevisions.appTransform, 'a change increments the revision').toBe(
    initialRevision + 1
  );

  const consumed: Record<string, number> = {};
  expect(Object.keys(tracked.getChangedUniformValues(consumed)), 'first read').toEqual([
    'appTransform'
  ]);
  expect(Object.keys(tracked.getChangedUniformValues(consumed)), 'second read').toEqual([]);

  const untracked = new ShaderInputs<TestShaderProps>({appTransform: APP_TRANSFORM});
  const untrackedUniforms = untracked.moduleUniforms.appTransform;
  untracked.setProps({appTransform: {scale: 1}});
  expect(untracked.moduleUniforms.appTransform, 'default path still copies').not.toBe(
    untrackedUniforms
  );
});

it('ShaderInputs#trackUniformChanges sees fields that getUniforms sets on previous uniforms', () => {
  const module = {
    name: 'appTransform',
    uniformTypes: {scale: 'f32', offset: 'vec2<f32>'},
    defaultUniforms: {scale: 1, offset: [0, 0]},
    dependencies: [],
    getUniforms: (props: {zoom?: number} = {}, previousUniforms: Record<string, unknown> = {}) => {
      // A module that writes into the previous uniforms object and returns it
      previousUniforms['scale'] = props.zoom ?? previousUniforms['scale'];
      return previousUniforms;
    }
  } as unknown as ShaderModule<TransformProps>;
  const shaderInputs = new ShaderInputs<{appTransform: {zoom: number}}>(
    {appTransform: module},
    {trackUniformChanges: true}
  );
  const consumed: Record<string, number> = {};
  shaderInputs.getChangedUniformValues(consumed);

  shaderInputs.setProps({appTransform: {zoom: 4}});
  expect(shaderInputs.getChangedUniformValues(consumed), 'change is reported').toEqual({
    appTransform: {scale: 4, offset: [0, 0]}
  });
});
