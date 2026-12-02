// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import type {Buffer, ShaderLayout, UniformStore} from '@luma.gl/core';
import {type Material, MaterialFactory, Model, ModelNode, ShaderInputs} from '@luma.gl/engine';
import type {GroupNode} from '@luma.gl/engine';
import type {GLTFPostprocessed} from '@luma.gl/engine/gltf';
import type {ShaderModule} from '@luma.gl/shaders';
import {NullDevice} from '@luma.gl/core/test-utils';
import {createScenegraphsFromGLTF} from '../../src/gltf/gltf/create-scenegraph-from-gltf';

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

/** Uniform props of the material-owned test modules. */
type SurfaceProps = {scale: number; offset: [number, number]};
type TintProps = {tint: number};

/** Shader props of the test materials. */
type TestMaterialProps = {appSurface: SurfaceProps; appTint: TintProps};

/** A material-owned module (its binding is in group 3) with a scalar and a vector uniform. */
const APP_SURFACE = {
  name: 'appSurface',
  uniformTypes: {scale: 'f32', offset: 'vec2<f32>'},
  defaultUniforms: {scale: 1, offset: [0, 0]},
  bindingLayout: [{name: 'appSurface', group: 3}],
  dependencies: []
} as unknown as ShaderModule<SurfaceProps>;

/** A second material-owned module, used to check that only changed modules are written. */
const APP_TINT = {
  name: 'appTint',
  uniformTypes: {tint: 'f32'},
  defaultUniforms: {tint: 0},
  bindingLayout: [{name: 'appTint', group: 3}],
  dependencies: []
} as unknown as ShaderModule<TintProps>;

/** Shader layout of the test models: both material uniform blocks in group 3. */
const SHADER_LAYOUT = {
  attributes: [],
  bindings: [
    {name: 'appSurfaceUniforms', type: 'uniform', group: 3, location: 0},
    {name: 'appTintUniforms', type: 'uniform', group: 3, location: 1}
  ]
} satisfies ShaderLayout;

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

/** Records the module names that each `setUniforms()` call passes to a material's uniform store. */
function recordStoreModules(material: Material): string[][] {
  const store = (material as unknown as {_uniformStore: UniformStore})._uniformStore;
  const passedModules: string[][] = [];
  const setUniforms = store.setUniforms.bind(store);
  store.setUniforms = (uniforms, commandEncoder) => {
    passedModules.push(Object.keys(uniforms));
    setUniforms(uniforms, commandEncoder);
  };
  return passedModules;
}

/** The managed uniform buffer of one material module. */
function getMaterialBuffer(material: Material, moduleName: string): Buffer {
  return material.bindings[`${moduleName}Uniforms`] as Buffer;
}

/** The first four floats stored in a uniform buffer of the null device. */
function readBuffer(buffer: Buffer): number[] {
  return Array.from(new Float32Array(buffer.debugData, 0, 4));
}

function makeFactory(device: NullDevice): MaterialFactory<TestMaterialProps, {}> {
  return new MaterialFactory<TestMaterialProps, {}>(device, {
    modules: [APP_SURFACE as ShaderModule, APP_TINT as ShaderModule]
  });
}

/** Creates a GLSL model on a null device that draws with the supplied material. */
function makeModel(device: NullDevice, material: Material, trackUniformChanges: boolean): Model {
  return new Model(device, {
    id: 'material-uniform-change-tracking-test',
    vs: VERTEX_SOURCE,
    fs: FRAGMENT_SOURCE,
    modules: [APP_SURFACE, APP_TINT],
    shaderLayout: SHADER_LAYOUT,
    vertexCount: 1,
    material,
    trackUniformChanges
  });
}

it('Material#updateShaderInputs default path writes uniform values changed in place', () => {
  const device = new NullDevice({});
  const material = makeFactory(device).createMaterial();
  expect(material.shaderInputs.options.trackUniformChanges, 'default is off').toBe(false);
  const writes = recordWrites(getMaterialBuffer(material, 'appSurface'));
  const passedModules = recordStoreModules(material);

  material.updateShaderInputs();
  expect(passedModules.pop(), 'every module reaches the store').toEqual(['appSurface', 'appTint']);
  expect(writes.length, 'unchanged values are not written again').toBe(0);

  const uniforms = material.shaderInputs.getUniformValues()['appSurface'] as {
    scale: number;
    offset: number[];
  };
  uniforms.scale = 2;
  material.updateShaderInputs();
  expect(passedModules.pop(), 'every module reaches the store again').toEqual([
    'appSurface',
    'appTint'
  ]);
  expect(writes.pop(), 'scalar changed in place is written').toEqual([2, 0, 0, 0]);

  material.setProps({appSurface: {offset: [5, 6]}});
  material.updateShaderInputs();
  expect(writes.pop(), 'value changed through setProps is written').toEqual([2, 0, 5, 6]);

  material.destroy();
  device.destroy();
});

it('Material#updateShaderInputs with trackUniformChanges writes only changed modules', () => {
  const device = new NullDevice({});
  const material = makeFactory(device).createMaterial({trackUniformChanges: true});
  expect(material.shaderInputs.options.trackUniformChanges, 'option reaches ShaderInputs').toBe(
    true
  );
  expect(
    readBuffer(getMaterialBuffer(material, 'appSurface')),
    'constructor writes defaults'
  ).toEqual([1, 0, 0, 0]);

  const surfaceWrites = recordWrites(getMaterialBuffer(material, 'appSurface'));
  const tintWrites = recordWrites(getMaterialBuffer(material, 'appTint'));
  const passedModules = recordStoreModules(material);

  material.updateShaderInputs();
  expect(passedModules.pop(), 'no setProps: no module reaches the store').toEqual([]);

  material.setProps({appSurface: {scale: 1, offset: [0, 0]}, appTint: {tint: 0}});
  material.updateShaderInputs();
  expect(passedModules.pop(), 'equal values: no module reaches the store').toEqual([]);
  expect(surfaceWrites.length + tintWrites.length, 'equal values: no upload').toBe(0);

  material.setProps({appSurface: {offset: [5, 6]}, appTint: {tint: 0}});
  material.updateShaderInputs();
  expect(passedModules.pop(), 'only the changed module reaches the store').toEqual(['appSurface']);
  expect(surfaceWrites.pop(), 'changed value is written').toEqual([1, 0, 5, 6]);
  expect(tintWrites.length, 'unchanged module is not written').toBe(0);

  material.updateShaderInputs();
  expect(passedModules.pop(), 'next update without setProps passes nothing').toEqual([]);
  expect(surfaceWrites.length, 'a change is written once').toBe(0);

  const uniforms = material.shaderInputs.getUniformValues()['appSurface'] as {offset: number[]};
  uniforms.offset[0] = 7;
  material.updateShaderInputs();
  expect(surfaceWrites.length, 'in-place change without setProps is not written').toBe(0);

  material.destroy();
  device.destroy();
});

it('Material with trackUniformChanges shared by two models reaches both', () => {
  const device = new NullDevice({});
  const material = makeFactory(device).createMaterial({trackUniformChanges: true});
  const firstModel = makeModel(device, material, true);
  const secondModel = makeModel(device, material, true);
  const tintBuffer = getMaterialBuffer(material, 'appTint');

  firstModel.predraw(device.commandEncoder);
  secondModel.predraw(device.commandEncoder);
  for (const model of [firstModel, secondModel]) {
    expect(
      model._getBindGroups()[3]?.['appTintUniforms'],
      'each model binds the material buffer'
    ).toBe(tintBuffer);
  }

  const writes = recordWrites(tintBuffer);
  material.setProps({appTint: {tint: 0.5}});
  firstModel.updateShaderInputs();
  secondModel.updateShaderInputs();
  expect(writes, 'the shared buffer is written once').toEqual([[0.5, 0, 0, 0]]);
  for (const model of [firstModel, secondModel]) {
    const binding = model._getBindGroups()[3]?.['appTintUniforms'] as Buffer;
    expect(readBuffer(binding), 'each model binds the changed value').toEqual([0.5, 0, 0, 0]);
  }

  material.setProps({appTint: {tint: 0.25}});
  secondModel.updateShaderInputs();
  firstModel.updateShaderInputs();
  expect(writes.slice(1), 'the other model first: the buffer is written once').toEqual([
    [0.25, 0, 0, 0]
  ]);
  expect(readBuffer(tintBuffer), 'both models bind the changed value').toEqual([0.25, 0, 0, 0]);

  firstModel.updateShaderInputs();
  secondModel.updateShaderInputs();
  expect(writes.length, 'no change: no upload').toBe(2);

  firstModel.destroy();
  secondModel.destroy();
  material.destroy();
  device.destroy();
});

it('Materials that share one tracked ShaderInputs each write a change', () => {
  const device = new NullDevice({});
  const shaderInputs = new ShaderInputs<TestMaterialProps>(
    {appSurface: APP_SURFACE, appTint: APP_TINT},
    {trackUniformChanges: true}
  );
  const factory = makeFactory(device);
  const firstMaterial = factory.createMaterial({shaderInputs});
  const secondMaterial = factory.createMaterial({shaderInputs});
  const firstWrites = recordWrites(getMaterialBuffer(firstMaterial, 'appTint'));
  const secondWrites = recordWrites(getMaterialBuffer(secondMaterial, 'appTint'));

  shaderInputs.setProps({appTint: {tint: 0.5}});
  firstMaterial.updateShaderInputs();
  secondMaterial.updateShaderInputs();
  expect([firstWrites.pop(), secondWrites.pop()], 'both materials see one change').toEqual([
    [0.5, 0, 0, 0],
    [0.5, 0, 0, 0]
  ]);

  firstMaterial.updateShaderInputs();
  secondMaterial.updateShaderInputs();
  expect(firstWrites.length + secondWrites.length, 'no second upload').toBe(0);

  firstMaterial.destroy();
  secondMaterial.destroy();
  device.destroy();
});

it('Material#clone keeps trackUniformChanges', () => {
  const device = new NullDevice({});
  const factory = makeFactory(device);
  const material = factory.createMaterial({trackUniformChanges: true});
  material.setProps({appSurface: {scale: 2}});
  material.updateShaderInputs();

  const clone = material.clone({moduleProps: {appTint: {tint: 0.75}}});
  expect(clone.shaderInputs.options.trackUniformChanges, 'the clone tracks changes').toBe(true);
  expect(readBuffer(getMaterialBuffer(clone, 'appSurface')), 'the clone gets the values').toEqual([
    2, 0, 0, 0
  ]);
  expect(readBuffer(getMaterialBuffer(clone, 'appTint')), 'the clone gets moduleProps').toEqual([
    0.75, 0, 0, 0
  ]);

  const cloneWrites = recordWrites(getMaterialBuffer(clone, 'appSurface'));
  const sourceWrites = recordWrites(getMaterialBuffer(material, 'appSurface'));
  const passedModules = recordStoreModules(clone);
  clone.updateShaderInputs();
  expect(passedModules.pop(), 'no setProps: no module reaches the clone store').toEqual([]);

  clone.setProps({appSurface: {offset: [5, 6]}});
  clone.updateShaderInputs();
  material.updateShaderInputs();
  expect(passedModules.pop(), 'only the changed module reaches the clone store').toEqual([
    'appSurface'
  ]);
  expect(cloneWrites, 'the clone writes its change').toEqual([[2, 0, 5, 6]]);
  expect(sourceWrites.length, 'the source material is not written').toBe(0);

  const untrackedClone = factory.createMaterial().clone();
  expect(untrackedClone.shaderInputs.options.trackUniformChanges, 'default stays off').toBe(false);

  untrackedClone.destroy();
  clone.destroy();
  material.destroy();
  device.destroy();
});

/**
 * A glTF document whose materials are created at each place the glTF loader creates them: a
 * shared source material, a private material for a primitive with a KHR_lightmap node override,
 * and a private variant material with KHR_lightmap.
 */
function makeDocument(): GLTFPostprocessed {
  const positions = {
    components: 3,
    value: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    min: [0, 0, 0],
    max: [1, 1, 0]
  };
  const plain = {id: 'plain'};
  const baked = {
    id: 'baked',
    extensions: {KHR_lightmap: {lightmapTexture: {index: 0, texCoord: 1}, intensity: 4}}
  };
  const variant = {...baked, id: 'variant'};
  const plainMesh = {
    id: 'plain-triangle',
    primitives: [{attributes: {POSITION: positions}, material: plain}]
  };
  const bakedMesh = {
    id: 'baked-triangle',
    primitives: [
      {
        attributes: {
          POSITION: positions,
          TEXCOORD_1: {components: 2, value: new Float32Array([0, 0, 1, 0, 0, 1])}
        },
        material: baked,
        extensions: {KHR_materials_variants: {mappings: [{material: 2, variants: [0]}]}}
      }
    ]
  };
  const nodes = [
    {id: 'plain-node', mesh: plainMesh},
    {
      id: 'baked-node',
      mesh: bakedMesh,
      extensions: {
        KHR_lightmap: {
          lightmaps: [{primitive: 0, lightmapTexture: {index: 0, texCoord: 1}, intensity: 2}]
        }
      }
    }
  ];
  return {
    asset: {version: '2.0'},
    accessors: [],
    animations: [],
    buffers: [],
    bufferViews: [],
    cameras: [],
    images: [],
    materials: [plain, baked, variant],
    meshes: [plainMesh, bakedMesh],
    nodes,
    samplers: [],
    scenes: [{id: 'scene', nodes}],
    skins: [],
    extensions: {KHR_materials_variants: {variants: [{name: 'alternate'}]}},
    textures: [
      {
        id: 'atlas',
        sampler: {},
        source: {
          image: {
            compressed: true,
            data: [{data: new Uint8Array(16), width: 4, height: 4, textureFormat: 'bc7-rgba-unorm'}]
          }
        }
      }
    ]
  } as unknown as GLTFPostprocessed;
}

function collectModels(scenes: GroupNode[]): ModelNode[] {
  const models: ModelNode[] = [];
  for (const scene of scenes) {
    scene.preorderTraversal(node => {
      if (node instanceof ModelNode) {
        models.push(node);
      }
    });
  }
  return models;
}

it.each([
  true,
  false
])('glTF materials follow modelOptions.trackUniformChanges (%s)', trackUniformChanges => {
  const device = new NullDevice({});
  const bundle = createScenegraphsFromGLTF(device, makeDocument(), {
    modelOptions: {trackUniformChanges}
  });
  const models = collectModels(bundle.scenes);
  const [plainModel, bakedModel] = models;
  expect(models, 'one model per primitive').toHaveLength(2);
  expect(plainModel.model.material, 'the plain primitive uses the shared material').toBe(
    bundle.materials[0]
  );
  expect(bundle.materials, 'the private materials are not source materials').not.toContain(
    bakedModel.model.material
  );

  const defaultMaterials = models.map(model => model.model.material!);
  bundle.variants.selectVariant('alternate');
  const variantMaterial = bakedModel.model.material!;
  expect(variantMaterial, 'the variant has its own material').not.toBe(defaultMaterials[1]);
  bundle.variants.resetVariant();

  for (const material of [...bundle.materials, ...defaultMaterials, variantMaterial]) {
    expect(material.shaderInputs.options.trackUniformChanges, material.id).toBe(
      trackUniformChanges
    );
  }
  for (const model of models) {
    expect(model.model.shaderInputs.options.trackUniformChanges, model.id).toBe(
      trackUniformChanges
    );
  }

  // The glTF values that createGLTFMaterial() sets after construction reach the store once.
  // Without the option, every module of the material, dependencies included, is passed each time.
  const material = bakedModel.model.material!;
  const allModules = Object.keys(material.shaderInputs.getUniformValues());
  expect(allModules, 'the material store holds pbrMaterial').toContain('pbrMaterial');
  const passedModules = recordStoreModules(material);
  bakedModel.model.updateShaderInputs();
  bakedModel.model.updateShaderInputs();
  expect(passedModules, 'material modules passed on two updates').toEqual(
    trackUniformChanges ? [['pbrMaterial'], []] : [allModules, allModules]
  );

  bundle.destroy();
  device.destroy();
});
