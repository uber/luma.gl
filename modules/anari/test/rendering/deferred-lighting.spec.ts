// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {resolveEffect} from '../../../engine/src/api/passes/effect-renderer';
import {expect, it} from 'vitest';
import {Buffer, Texture} from '@luma.gl/core/api';
import {EffectRenderer} from '@luma.gl/engine/api';
import {
  deferredAmbientLightingEffect,
  deferredLightingEffect,
  deferredAmbientLighting,
  makeDeferredPointLightBufferData,
  MAX_DEFERRED_POINT_LIGHTS
} from '@luma.gl/anari/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';

it('deferred lighting packs fixed-size point-light records', () => {
  const data = makeDeferredPointLightBufferData(
    [
      {
        position: [1, 2, 3],
        range: 4,
        color: [0.25, 0.5, 0.75],
        intensity: 6
      }
    ],
    2
  );

  expect(data.length, 'the array reserves two vec4 values per light slot').toBe(16);
  expect(
    Array.from(data.slice(0, 8)),
    'position/range and color/intensity use the shader record layout'
  ).toEqual([1, 2, 3, 4, 0.25, 0.5, 0.75, 6]);
  expect(Array.from(data.slice(8)), 'unused fixed-capacity light slots stay zeroed').toEqual(
    new Array(8).fill(0)
  );
  expect(() => makeDeferredPointLightBufferData([], 0), 'invalid capacities are rejected').toThrow(
    /positive safe integer/
  );
  expect(
    () =>
      makeDeferredPointLightBufferData(
        [{position: [0, 0, 0], range: 0, color: [1, 1, 1], intensity: 1}],
        1
      ),
    'invalid light ranges are rejected'
  ).toThrow(/range/);
  void 0;
});

it('deferred lighting exposes one composable fullscreen resolve', () => {
  const pipeline = resolveEffect(deferredLightingEffect);
  expect(pipeline.steps.length, 'the resolve is one fullscreen pass').toBe(1);
  expect(pipeline.steps[0].shaderPass.name, 'the pipeline exposes the deferred-lighting pass').toBe(
    'deferredLighting'
  );
  expect(pipeline.steps[0].output, 'lighting composes into the color chain').toBe('previous');
  expect(MAX_DEFERRED_POINT_LIGHTS, 'the exported capacity matches the WGSL loop').toBe(64);
  void 0;
});

it('deferred ambient lighting isolates the material ambient contribution', () => {
  const pipeline = resolveEffect(deferredAmbientLightingEffect);
  expect(pipeline.steps.length, 'ambient extraction remains one composable pass').toBe(1);
  expect(
    deferredAmbientLightingEffect.passes[0].module,
    'the pipeline exposes the reusable deferred ambient-light shader'
  ).toBe(deferredAmbientLighting);
  expect(
    deferredAmbientLighting.uniformTypes.ambientColor,
    'ambient extraction uses the same linear ambient color as the lighting resolve'
  ).toBe('vec3<f32>');
  expect(
    Boolean(
      deferredAmbientLighting.source.includes('baseColor * deferredAmbientLighting.ambientColor')
    ),
    'ambient extraction excludes direct lighting and emissive radiance'
  ).toBe(true);
  void 0;
});

it('deferred lighting resolves G-buffer material attachments on WebGPU', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const width = 4;
  const height = 4;
  const sourceTexture = device.createTexture({
    id: 'deferred-lighting-source',
    format: device.preferredColorFormat,
    width,
    height,
    usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_DST
  });
  const normalTexture = device.createTexture({
    id: 'deferred-lighting-normal',
    format: 'rgba8unorm',
    width,
    height,
    usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_DST
  });
  const baseColorMetallicTexture = device.createTexture({
    id: 'deferred-lighting-base-color-metallic',
    format: 'rgba8unorm',
    width,
    height,
    usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_DST
  });
  const emissiveOcclusionTexture = device.createTexture({
    id: 'deferred-lighting-emissive-occlusion',
    format: 'rgba16float',
    width,
    height,
    usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_DST
  });
  const depthTexture = device.createTexture({
    id: 'deferred-lighting-depth',
    format: 'depth24plus',
    width,
    height,
    usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_DST
  });
  const sceneFramebuffer = device.createFramebuffer({
    id: 'deferred-lighting-scene',
    width,
    height,
    colorAttachments: [
      sourceTexture,
      normalTexture,
      baseColorMetallicTexture,
      emissiveOcclusionTexture
    ],
    depthStencilAttachment: depthTexture
  });
  const pointLights = device.createBuffer({
    id: 'deferred-lighting-point-lights',
    data: makeDeferredPointLightBufferData(
      [{position: [0, 0, -1], range: 6, color: [1, 0.4, 0.2], intensity: 4}],
      MAX_DEFERRED_POINT_LIGHTS
    ),
    usage: Buffer.STORAGE | Buffer.COPY_DST
  });
  const renderer = new EffectRenderer(device, {
    effects: [deferredLightingEffect],
    flipY: false
  });
  renderer.resize([width, height]);

  try {
    const sceneRenderPass = device.beginRenderPass({
      framebuffer: sceneFramebuffer,
      clearColors: [
        new Float32Array([0.01, 0.01, 0.01, 1]),
        new Float32Array([0.5, 0.5, 1, 0.4]),
        new Float32Array([0.72, 0.12, 0.08, 0.35]),
        new Float32Array([5, 3, 0, 1])
      ],
      clearDepth: 0.5
    });
    sceneRenderPass.end();

    const outputTexture = renderer.renderToTexture({
      sourceTexture,
      bindings: {
        depthTexture,
        normalTexture,
        baseColorMetallicTexture,
        emissiveOcclusionTexture,
        pointLights
      },
      uniforms: {
        deferredLighting: {
          inverseProjectionMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
          ambientColor: [0.04, 0.04, 0.05],
          exposure: 1,
          fogColor: [0.025, 0.035, 0.075],
          fogDensity: 0,
          directionalLightDirectionView: [0.2, 0.7, -0.5],
          directionalLightColor: [1, 0.95, 0.9],
          directionalLightIntensity: 2,
          pointLightCount: 1
        }
      }
    });
    device.submit();

    expect(Boolean(outputTexture), 'the material G-buffer resolves through the pass renderer').toBe(
      true
    );
  } finally {
    renderer.destroy();
    pointLights.destroy();
    sceneFramebuffer.destroy();
    sourceTexture.destroy();
    normalTexture.destroy();
    baseColorMetallicTexture.destroy();
    emissiveOcclusionTexture.destroy();
    depthTexture.destroy();
  }

  void 0;
});
