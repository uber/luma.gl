// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Texture} from '@luma.gl/core/api';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {GPUGraphCompiler} from '../../src/gpu-core/gpu-graph-compiler';
import {GPUGraphTexture} from '../../src/gpu-core/gpu-graph-value';
import {GPUConditionalOperation} from '../../src/gpu-core/gpu-control-flow-operation';
import {type GPUGraphOperationLowering} from '../../src/gpu-core/gpu-graph-lowering';
import {type GPUGraphTextureView} from '../../src/gpu-core/gpu-command-graph';
import {NullDevice} from '@luma.gl/core/test-utils';
import {expect, test} from 'vitest';

function createDevice() {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  return device;
}

test('program textures preserve full graph descriptors and concrete format typing', () => {
  const device = createDevice();
  const program = new GPUGraph();
  const array = program.compiler.texture('array', {
    format: 'rgba16float',
    width: 16,
    height: 8,
    dimension: '2d-array',
    depth: 4,
    mipLevels: 3,
    usage: Texture.SAMPLE | Texture.STORAGE
  });
  program.compiler.texture('depth', {
    format: 'depth24plus',
    width: 16,
    height: 8,
    samples: 4,
    usage: Texture.RENDER
  });
  const selection = program.compiler.textureView(array, {
    dimension: '2d',
    baseMipLevel: 1,
    mipLevelCount: 1,
    baseArrayLayer: 2,
    arrayLayerCount: 1
  });
  const lowerings: GPUGraphOperationLowering[] = [];
  let resolved: GPUGraphTextureView<'rgba16float'> | undefined;
  lowerings.push({
    type: 'inspect',
    lower: (_operation, context) => {
      resolved = context.resolveTextureView(selection);
      expect(context.resolveTexture(array)).toBe(resolved.texture);
    }
  });
  program.add({id: 'inspect', type: 'inspect'});
  try {
    const compilation = new GPUGraphCompiler(device, lowerings).compile(program);
    expect(compilation.textures.get('array')).toMatchObject({
      dimension: '2d-array',
      depth: 4,
      mipLevels: 3
    });
    expect(compilation.textures.get('depth')).toMatchObject({format: 'depth24plus', samples: 4});
    expect(resolved).toMatchObject({width: 8, height: 4, baseArrayLayer: 2, arrayLayerCount: 1});
  } finally {
    device.destroy();
  }
});

test('program texture imports can be bound at encoding and remain borrowed', () => {
  const device = createDevice();
  const program = new GPUGraph();
  const source = program.compiler.texture('source', {
    format: 'rgba8unorm',
    width: 4,
    height: 4,
    usage: Texture.COPY_SRC,
    external: true
  });
  const lowerings: GPUGraphOperationLowering[] = [];
  let seen: Texture | undefined;
  lowerings.push({
    type: 'read',
    lower: (_operation, context) => {
      const texture = context.resolveTexture(source);
      context.graph.addCopyPass({
        id: 'read',
        resources: [{texture, usage: 'copy-source'}],
        compile: () => ({
          encode: encoding => {
            seen = encoding.getTexture(texture);
          }
        })
      });
    }
  });
  program.add({id: 'read', type: 'read'});
  const compilation = new GPUGraphCompiler(device, lowerings).compile(program);
  const compiled = compilation.graph.compile();
  const texture = device.createTexture({
    format: 'rgba8unorm',
    width: 4,
    height: 4,
    usage: Texture.COPY_SRC
  });
  const encoder = device.createCommandEncoder();
  try {
    expect(() => compiled.encode(encoder, {parameters: undefined})).toThrow();
    compiled.encode(encoder, {parameters: undefined, textures: {source: texture}});
    expect(seen).toBe(texture);
    compiled.destroy();
    expect(texture.destroyed).toBe(false);
  } finally {
    compiled.destroy();
    encoder.destroy();
    texture.destroy();
    device.destroy();
  }
});

test('program texture views reject foreign identity and invalid subresources', () => {
  const device = createDevice();
  const program = new GPUGraph();
  const texture = program.compiler.texture('image', {
    format: 'rgba8unorm',
    width: 4,
    height: 4,
    usage: Texture.SAMPLE
  });
  const foreign = new GPUGraphTexture({...texture});
  expect(() => program.compiler.textureView(foreign)).toThrow(/Undeclared/);
  expect(() => program.compiler.scalar('image', 'float32')).toThrow(/already exists/);
  const lowerings: GPUGraphOperationLowering[] = [];
  lowerings.push({
    type: 'foreign',
    lower: (_operation, context) => {
      context.resolveTexture(foreign);
    }
  });
  program.add({id: 'foreign', type: 'foreign'});
  expect(() => new GPUGraphCompiler(device, lowerings).compile(program)).toThrow(/Undeclared/);
  const invalid = new GPUGraph();
  const small = invalid.compiler.texture('small', {...texture});
  const view = invalid.compiler.textureView(small, {baseMipLevel: 2});
  lowerings.push({
    type: 'invalid-view',
    lower: (_operation, context) => {
      context.resolveTextureView(view);
    }
  });
  invalid.add({id: 'invalid-view', type: 'invalid-view'});
  expect(() => new GPUGraphCompiler(device, lowerings).compile(invalid)).toThrow();
  device.destroy();
});

test('render and copy lowering preserves operation attribution and rejects GPU predicates', () => {
  const device = createDevice();
  const lowerings: GPUGraphOperationLowering[] = [];
  lowerings.push({
    type: 'render',
    lower: (_operation, context) => {
      context.graph.addRenderPass({id: 'draw', resources: [], compile: () => ({encode: () => {}})});
      context.graph.addCopyPass({id: 'copy', resources: [], compile: () => ({encode: () => {}})});
    }
  });
  const program = new GPUGraph();
  program.add({id: 'image-operation', type: 'render'});
  expect(new GPUGraphCompiler(device, lowerings).compile(program).lowering.nodes).toEqual([
    {nodeId: 'draw', nodeType: 'render', operationPath: ['image-operation']},
    {nodeId: 'copy', nodeType: 'copy', operationPath: ['image-operation']}
  ]);
  const conditional = new GPUGraph();
  const predicate = conditional.compiler.scalar('predicate', 'uint32');
  conditional.add(
    new GPUConditionalOperation({
      predicate: {id: 'active', source: 'gpu', value: predicate},
      body: {id: 'conditional-render', type: 'render'}
    })
  );
  expect(() => new GPUGraphCompiler(device, lowerings).compile(conditional)).toThrow(
    /GPU predicates do not support render/
  );
  device.destroy();
});

test('array layers do not increase the valid mip count', () => {
  const device = createDevice();
  const program = new GPUGraph();
  program.compiler.texture('layers', {
    format: 'rgba8unorm',
    width: 1,
    height: 1,
    dimension: '2d-array',
    depth: 8,
    mipLevels: 2,
    usage: Texture.SAMPLE
  });
  expect(() => new GPUGraphCompiler(device).compile(program)).toThrow(/too many mip levels/);
  device.destroy();
});

test('delegating lowerers decorate copy dependencies exactly once', () => {
  const device = createDevice();
  const lowerings: GPUGraphOperationLowering[] = [];
  lowerings.push({
    type: 'delegate',
    lower: (_operation, context) => {
      context.lower({id: 'child', type: 'copies'});
    }
  });
  lowerings.push({
    type: 'copies',
    lower: (_operation, context) => {
      context.graph.addCopyPass({id: 'first', resources: [], compile: () => ({encode: () => {}})});
      context.graph.addCopyPass({
        id: 'second',
        dependsOn: ['first'],
        resources: [],
        compile: () => ({encode: () => {}})
      });
    }
  });
  const program = new GPUGraph();
  program.add({id: 'parent', type: 'delegate'});
  const compilation = new GPUGraphCompiler(device, lowerings).compile(program);
  expect(compilation.lowering.nodes).toEqual([
    {nodeId: 'first', nodeType: 'copy', operationPath: ['parent', 'child']},
    {nodeId: 'second', nodeType: 'copy', operationPath: ['parent', 'child']}
  ]);
  const compiled = compilation.graph.compile();
  compiled.destroy();
  device.destroy();
});
