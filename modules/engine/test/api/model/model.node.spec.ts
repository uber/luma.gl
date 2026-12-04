// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it, vi} from 'vitest';
import {Buffer, type Device} from '@luma.gl/core/api';
import {Model, CubeGeometry, GPUGeometry, makeGPUGeometry} from '@luma.gl/engine/api';
import {GLSLShaderAssembler, WGSLShaderAssembler, type ShaderAssembler} from '@luma.gl/shaders';
import {NullDevice} from '@luma.gl/core/test-utils';

const WGSL_SOURCE = /* wgsl */ `\
@vertex
fn vertexMain() -> @builtin(position) vec4<f32> {
  return vec4<f32>(0.0, 0.0, 0.0, 1.0);
}

@fragment
fn fragmentMain() -> @location(0) vec4<f32> {
  return vec4<f32>(1.0);
}
`;

const GLSL_VERTEX_SOURCE = /* glsl */ `\
#version 300 es
void main() {
  gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
}
`;

const GLSL_FRAGMENT_SOURCE = /* glsl */ `\
#version 300 es
precision highp float;
out vec4 fragmentColor;
void main() {
  fragmentColor = vec4(1.0);
}
`;

class TrackingWGSLShaderAssembler extends WGSLShaderAssembler {
  assemblyCount = 0;

  override assembleWGSLShader(
    props: Parameters<WGSLShaderAssembler['assembleWGSLShader']>[0]
  ): ReturnType<WGSLShaderAssembler['assembleWGSLShader']> {
    this.assemblyCount++;
    return super.assembleWGSLShader(props);
  }
}

it('Model releases its resources at scope exit', () => {
  using device = makeWebGPUDevice();
  const model = new Model(device, {source: WGSL_SOURCE, vertexCount: 1});
  const destroy = vi.spyOn(model, 'destroy');
  {
    using scopedModel = model;
    expect(scopedModel).toBe(model);
    expect(destroy).not.toHaveBeenCalled();
  }
  expect(destroy).toHaveBeenCalledOnce();
});

it('Model preserves explicitly supplied custom WGSL shader assemblers', () => {
  const device = makeWebGPUDevice();
  const shaderAssembler = new TrackingWGSLShaderAssembler();
  shaderAssembler.addDefaultModule({
    name: 'customWGSLModule',
    source: 'const CUSTOM_WGSL_MODULE_MARKER: f32 = 1.0;'
  });
  shaderAssembler.addShaderInjectionTarget({
    name: 'CUSTOM_WGSL_MODEL_HOOK',
    stage: 'vertex',
    wgsl: {parameters: 'position: ptr<function, vec4<f32>>'}
  });

  const model = new Model(device, {
    id: 'custom-wgsl-shader-assembler',
    source: WGSL_SOURCE,
    shaderAssembler,
    vertexCount: 1
  });

  try {
    expect(shaderAssembler.assemblyCount, 'the supplied custom assembler is used').toBe(1);
    expect(
      Boolean(model.source.includes('CUSTOM_WGSL_MODULE_MARKER')),
      'custom assembler default modules are preserved'
    ).toBe(true);
    expect(
      Boolean(model.source.includes('fn CUSTOM_WGSL_MODEL_HOOK(')),
      'custom assembler hooks are preserved'
    ).toBe(true);
  } finally {
    model.destroy();
    device.destroy();
  }

  void 0;
});

it('Model preserves legacy Deck assemblers for both shader languages', () => {
  const glslShaderAssembler = new GLSLShaderAssembler();
  const wgslShaderAssembler = new WGSLShaderAssembler();
  glslShaderAssembler.addDefaultModule({
    name: 'legacyGLSLModule',
    vs: 'const float LEGACY_GLSL_MODULE_MARKER = 1.0;'
  });
  glslShaderAssembler.addShaderInjectionTarget({
    name: 'LEGACY_DECK_HOOK',
    stage: 'vertex',
    glsl: {parameters: 'inout vec4 position'}
  });
  wgslShaderAssembler.addDefaultModule({
    name: 'legacyWGSLModule',
    source: 'const LEGACY_WGSL_MODULE_MARKER: f32 = 1.0;'
  });
  wgslShaderAssembler.addShaderInjectionTarget({
    name: 'LEGACY_DECK_HOOK',
    stage: 'vertex',
    wgsl: {parameters: 'position: ptr<function, vec4<f32>>'}
  });

  // deck.gl 9.3.4 forwards an assembler with both methods but no shaderLanguage.
  const legacyShaderAssembler = {
    addDefaultModule: wgslShaderAssembler.addDefaultModule.bind(wgslShaderAssembler),
    removeDefaultModule: wgslShaderAssembler.removeDefaultModule.bind(wgslShaderAssembler),
    addShaderInjectionTarget:
      wgslShaderAssembler.addShaderInjectionTarget.bind(wgslShaderAssembler),
    assembleGLSLShaderPair: glslShaderAssembler.assembleGLSLShaderPair.bind(glslShaderAssembler),
    assembleWGSLShader: wgslShaderAssembler.assembleWGSLShader.bind(wgslShaderAssembler)
  };
  expect(
    Boolean('shaderLanguage' in legacyShaderAssembler),
    'the pinned Deck compatibility assembler has no language metadata'
  ).toBe(false);

  const webgpuDevice = makeWebGPUDevice();
  const wgslModel = new Model(webgpuDevice, {
    id: 'legacy-wgsl-shader-assembler',
    source: WGSL_SOURCE,
    shaderAssembler: legacyShaderAssembler as unknown as ShaderAssembler,
    vertexCount: 1
  });

  try {
    expect(
      Boolean(wgslModel.source.includes('LEGACY_WGSL_MODULE_MARKER')),
      'legacy WGSL assembler modules are preserved'
    ).toBe(true);
    expect(
      Boolean(wgslModel.source.includes('fn LEGACY_DECK_HOOK(')),
      'legacy WGSL assembler hooks are preserved'
    ).toBe(true);
  } finally {
    wgslModel.destroy();
    webgpuDevice.destroy();
  }

  const glslDevice = new NullDevice({});
  const glslModel = new Model(glslDevice, {
    id: 'legacy-glsl-shader-assembler',
    vs: GLSL_VERTEX_SOURCE,
    fs: GLSL_FRAGMENT_SOURCE,
    shaderAssembler: legacyShaderAssembler as unknown as ShaderAssembler,
    vertexCount: 1
  });

  try {
    expect(
      Boolean(glslModel.vs.includes('LEGACY_GLSL_MODULE_MARKER')),
      'legacy GLSL assembler modules are preserved'
    ).toBe(true);
    expect(
      Boolean(glslModel.vs.includes('void LEGACY_DECK_HOOK(')),
      'legacy GLSL assembler hooks are preserved'
    ).toBe(true);
  } finally {
    glslModel.destroy();
    glslDevice.destroy();
  }

  void 0;
});

it('Model preserves a legacy default shader assembler override for WebGPU', () => {
  const device = makeWebGPUDevice();
  const originalDefaultShaderAssembler = Model.defaultProps.shaderAssembler;
  const glslShaderAssembler = new GLSLShaderAssembler();
  const wgslShaderAssembler = new TrackingWGSLShaderAssembler();
  wgslShaderAssembler.addDefaultModule({
    name: 'legacyDefaultWGSLModule',
    source: 'const LEGACY_DEFAULT_WGSL_MODULE_MARKER: f32 = 1.0;'
  });
  wgslShaderAssembler.addShaderInjectionTarget({
    name: 'LEGACY_DEFAULT_WGSL_HOOK',
    stage: 'vertex',
    wgsl: {parameters: 'position: ptr<function, vec4<f32>>'}
  });

  const legacyDefaultShaderAssembler = {
    addDefaultModule: wgslShaderAssembler.addDefaultModule.bind(wgslShaderAssembler),
    removeDefaultModule: wgslShaderAssembler.removeDefaultModule.bind(wgslShaderAssembler),
    addShaderInjectionTarget:
      wgslShaderAssembler.addShaderInjectionTarget.bind(wgslShaderAssembler),
    assembleGLSLShaderPair: glslShaderAssembler.assembleGLSLShaderPair.bind(glslShaderAssembler),
    assembleWGSLShader: wgslShaderAssembler.assembleWGSLShader.bind(wgslShaderAssembler)
  };
  let model: Model | null = null;

  try {
    Model.defaultProps.shaderAssembler = legacyDefaultShaderAssembler as unknown as ShaderAssembler;
    model = new Model(device, {
      id: 'legacy-default-wgsl-shader-assembler',
      source: WGSL_SOURCE,
      vertexCount: 1
    });

    expect(
      wgslShaderAssembler.assemblyCount,
      'the configured legacy default is retained for WebGPU'
    ).toBe(1);
    expect(
      Boolean(model.source.includes('LEGACY_DEFAULT_WGSL_MODULE_MARKER')),
      'legacy default assembler modules are preserved'
    ).toBe(true);
    expect(
      Boolean(model.source.includes('fn LEGACY_DEFAULT_WGSL_HOOK(')),
      'legacy default assembler hooks are preserved'
    ).toBe(true);
  } finally {
    Model.defaultProps.shaderAssembler = originalDefaultShaderAssembler;
    try {
      model?.destroy();
    } finally {
      device.destroy();
    }
  }

  void 0;
});

it('Model accepts compatible WGSL assemblers from another module instance', () => {
  const device = makeWebGPUDevice();
  const sourceShaderAssembler = new WGSLShaderAssembler();
  sourceShaderAssembler.addDefaultModule({
    name: 'duplicateWGSLModule',
    source: 'const DUPLICATE_WGSL_MODULE_MARKER: f32 = 1.0;'
  });
  sourceShaderAssembler.addShaderInjectionTarget({
    name: 'DUPLICATE_WGSL_MODEL_HOOK',
    stage: 'vertex',
    wgsl: {parameters: 'position: ptr<function, vec4<f32>>'}
  });

  const duplicateShaderAssembler = {
    shaderLanguage: 'wgsl' as const,
    addDefaultModule: sourceShaderAssembler.addDefaultModule.bind(sourceShaderAssembler),
    removeDefaultModule: sourceShaderAssembler.removeDefaultModule.bind(sourceShaderAssembler),
    addShaderInjectionTarget:
      sourceShaderAssembler.addShaderInjectionTarget.bind(sourceShaderAssembler),
    assembleWGSLShader: sourceShaderAssembler.assembleWGSLShader.bind(sourceShaderAssembler)
  };
  expect(
    Boolean(duplicateShaderAssembler instanceof WGSLShaderAssembler),
    'the duplicate-copy assembler has a different constructor identity'
  ).toBe(false);

  const model = new Model(device, {
    id: 'duplicate-wgsl-shader-assembler',
    source: WGSL_SOURCE,
    shaderAssembler: duplicateShaderAssembler as unknown as ShaderAssembler,
    vertexCount: 1
  });

  try {
    expect(
      Boolean(model.source.includes('DUPLICATE_WGSL_MODULE_MARKER')),
      'duplicate-copy assembler default modules are preserved'
    ).toBe(true);
    expect(
      Boolean(model.source.includes('fn DUPLICATE_WGSL_MODEL_HOOK(')),
      'duplicate-copy assembler hooks are preserved'
    ).toBe(true);
  } finally {
    model.destroy();
    device.destroy();
  }

  void 0;
});

it('Model rejects an explicitly supplied assembler for the wrong shader language', () => {
  const webgpuDevice = makeWebGPUDevice();

  try {
    expect(
      () =>
        new Model(webgpuDevice, {
          id: 'wrong-wgsl-shader-assembler',
          source: WGSL_SOURCE,
          shaderAssembler: new GLSLShaderAssembler(),
          vertexCount: 1
        }),
      'WebGPU rejects an explicitly supplied GLSL assembler'
    ).toThrow();
  } finally {
    webgpuDevice.destroy();
  }

  const glslDevice = new NullDevice({});

  try {
    expect(
      () =>
        new Model(glslDevice, {
          id: 'wrong-glsl-shader-assembler',
          vs: GLSL_VERTEX_SOURCE,
          fs: GLSL_FRAGMENT_SOURCE,
          shaderAssembler: new WGSLShaderAssembler(),
          vertexCount: 1
        }),
      'GLSL rejects an explicitly supplied WGSL assembler'
    ).toThrow();
  } finally {
    glslDevice.destroy();
  }

  void 0;
});

function makeWebGPUDevice(): Device {
  const nullDevice = new NullDevice({});
  const webgpuDevice = Object.create(nullDevice) as Device;

  Object.defineProperties(webgpuDevice, {
    type: {value: 'webgpu'},
    info: {
      value: {
        ...nullDevice.info,
        type: 'webgpu',
        shadingLanguage: 'wgsl'
      }
    }
  });

  return webgpuDevice;
}

it('shares uploaded geometry between models and requires explicit transfer from its owner', () => {
  using device = makeWebGPUDevice();
  const geometry = makeGPUGeometry(device, new CubeGeometry());
  const first = new Model(device, {source: WGSL_SOURCE, geometry: {borrow: geometry}});
  const second = new Model(device, {source: WGSL_SOURCE, geometry: {borrow: geometry}});
  first.setGeometry({own: geometry});
  expect(geometry.owner).toBe(first);
  expect(() => second.setGeometry({own: geometry})).toThrow();
  second.takeOwnershipOf(geometry);
  first.destroy();
  expect(geometry.destroyed).toBe(false);
  second.destroy();
  expect(geometry.destroyed).toBe(true);
  expect(geometry.indices?.destroyed).toBe(true);
});

it('borrows bare GPU geometry and buffers while respecting explicit buffer descriptors', () => {
  using device = makeWebGPUDevice();
  using bare = device.createBuffer({byteLength: 12});
  using borrowed = device.createBuffer({byteLength: 12});
  const owned = device.createBuffer({byteLength: 12});
  const geometry = new GPUGeometry({
    topology: 'triangle-list',
    vertexCount: 0,
    bufferLayout: [],
    attributes: {bare, borrowed: {borrow: borrowed}, owned: {own: owned}}
  });
  using uploaded = makeGPUGeometry(device, new CubeGeometry());
  const model = new Model(device, {source: WGSL_SOURCE, geometry: uploaded});
  model.destroy();
  expect(uploaded.destroyed).toBe(false);
  geometry.destroy();
  expect(bare.destroyed).toBe(false);
  expect(owned.destroyed).toBe(true);
  expect(borrowed.destroyed).toBe(false);
});

it('validates all index and attribute claims before adopting any buffer', () => {
  using device = makeWebGPUDevice();
  using indices = device.createBuffer({data: new Uint16Array(2), usage: Buffer.INDEX});
  using attribute = device.createBuffer({byteLength: 12});
  const props = {topology: 'triangle-list', vertexCount: 0} as const;
  using first = new GPUGeometry({
    ...props,
    bufferLayout: [],
    attributes: {attribute: {own: attribute}}
  });
  expect(
    () =>
      new GPUGeometry({
        ...props,
        bufferLayout: [],
        indices: {own: indices},
        attributes: {attribute: {own: attribute}}
      })
  ).toThrow();
  expect(indices.owner).toBeNull();
  using second = new GPUGeometry({
    ...props,
    bufferLayout: [],
    indices: {own: indices},
    attributes: {attribute: {borrow: attribute}}
  });
  expect(second.indices).toBe(indices);
  expect(indices.owner).toBe(second);
  expect(attribute.owner).toBe(first);
});

it('honors an explicit transfer after a bare geometry or buffer was bound', () => {
  using device = makeWebGPUDevice();
  const uploaded = makeGPUGeometry(device, new CubeGeometry());
  using first = new Model(device, {source: WGSL_SOURCE, geometry: uploaded});
  using next = new Model(device, {source: WGSL_SOURCE});
  const buffer = device.createBuffer({byteLength: 12});
  using geometry = new GPUGeometry({
    topology: 'triangle-list',
    vertexCount: 0,
    bufferLayout: [],
    attributes: {buffer}
  });
  next.takeOwnershipOf(uploaded);
  next.takeOwnershipOf(buffer);
  first.destroy();
  geometry.destroy();
  expect(uploaded.destroyed).toBe(false);
  expect(buffer.destroyed).toBe(false);
  next.destroy();
  expect(uploaded.destroyed).toBe(true);
  expect(buffer.destroyed).toBe(true);
});
