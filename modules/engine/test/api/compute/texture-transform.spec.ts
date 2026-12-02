// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGLTestDevice} from '@luma.gl/core/test-utils';
import {TextureTransform, GPUVectorModel} from '@luma.gl/engine/api';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {Device, Texture} from '@luma.gl/core/api';

/** Creates a minimal, no-op transform. */
it('TextureTransform#constructor', async () => {
  const webglDevice = await getWebGLTestDevice();

  const targetTexture = webglDevice.createTexture({
    data: new Float32Array([201, 202, 203, 1.0]),
    width: 1,
    height: 1,
    format: 'rgba32float'
  });
  const transform = new TextureTransform(webglDevice, {
    vs: BASIC_VS,
    topology: 'point-list',
    targetTexture,
    targetTextureChannels: 1,
    targetTextureVarying: 'vSrc',
    vertexCount: 1
  });
  expect(transform, 'creates transform').toBeTruthy();
  expect(transform.model.constructor).toBe(GPUVectorModel);
  transform.destroy();
  targetTexture.destroy();
});

/** Computes a sum over vertex attribute values by writing to framebuffer. */
it('TextureTransform#attribute', async () => {
  const webglDevice = await getWebGLTestDevice();

  const src = webglDevice.createBuffer({data: new Float32Array([10, 20, 30, 70, 80, 90])});
  const targetTexture = webglDevice.createTexture({
    data: new Float32Array([201, 202, 203, 1.0]),
    width: 1,
    height: 1,
    format: 'rgba32float'
  });
  const transform = new TextureTransform(webglDevice, {
    vs: SUM_VS,
    attributes: {src},
    bufferLayout: [{name: 'src', format: 'float32'}],
    topology: 'point-list',
    targetTexture,
    targetTextureChannels: 1,
    targetTextureVarying: 'vSrc',
    vertexCount: 6,
    parameters: {
      depthCompare: 'always',
      blend: true,
      blendColorOperation: 'add',
      blendColorSrcFactor: 'one',
      blendColorDstFactor: 'one'
    }
  });
  const source = transform.getTargetTexture();

  // TODO(donmccurdy): Consider having Transform inherit from Model, or at
  // least mimic its API by accepting a RenderPass in .run().
  transform.run({clearColor: [0, 0, 0, 0]});

  const sum = await readF32(webglDevice, source, 16);
  expect(sum[0], 'computes sum').toBe(300);

  transform.destroy();
});

/** Computes a sum over vertex attribute values by writing to framebuffer. */
it('TextureTransform#inputVectors', async () => {
  const webglDevice = await getWebGLTestDevice();

  const sourceBuffer = webglDevice.createBuffer({data: new Float32Array([10, 20, 30, 70, 80, 90])});
  const targetTexture = webglDevice.createTexture({
    data: new Float32Array([201, 202, 203, 1.0]),
    width: 1,
    height: 1,
    format: 'rgba32float'
  });
  const input = new GPUVector({
    type: 'data',
    name: 'src',
    format: 'float32',
    data: [new GPUData({buffer: sourceBuffer, length: 6, format: 'float32'})]
  });
  const transform = new TextureTransform(webglDevice, {
    vs: SUM_VS,
    inputVectors: {src: input},
    bufferLayout: [{name: 'src', format: 'float32'}],
    topology: 'point-list',
    targetTexture,
    targetTextureChannels: 1,
    targetTextureVarying: 'vSrc',
    parameters: {
      depthCompare: 'always',
      blend: true,
      blendColorOperation: 'add',
      blendColorSrcFactor: 'one',
      blendColorDstFactor: 'one'
    }
  });
  const source = transform.getTargetTexture();

  // TODO(donmccurdy): Consider having Transform inherit from Model, or at
  // least mimic its API by accepting a RenderPass in .run().
  expect(transform.model.vertexCount).toBe(6);
  transform.run({clearColor: [0, 0, 0, 0], inputVectors: {src: input}});

  const sum = await readF32(webglDevice, source, 16);
  expect(sum[0], 'computes sum').toBe(300);

  transform.destroy();
  expect(sourceBuffer.destroyed).toBe(false);
  input.destroy();
  sourceBuffer.destroy();
  targetTexture.destroy();
});

/** Computes a sum over texture pixels by writing to framebuffer. */
it('TextureTransform#texture', async () => {
  const webglDevice = await getWebGLTestDevice();

  const srcData = new Uint8Array([2, 10, 255, 255]);
  const dstData = new Uint8Array([8, 40, 255, 255]); // src x 4
  const dstOffsetData = new Uint8Array([108, 140, 255, 255]); // src x 4 + 100

  const inputTexture = webglDevice.createTexture({
    data: srcData,
    width: 1,
    height: 1,
    format: 'rgba8unorm'
  });
  const targetTexture = webglDevice.createTexture({
    data: new Uint8Array([0, 0, 0, 1]),
    width: 1,
    height: 1,
    format: 'rgba8unorm'
  });
  const transform = new TextureTransform(webglDevice, {
    vs: BLEND_VS,
    fs: BLEND_FS,
    topology: 'point-list',
    vertexCount: 4,
    targetTexture,
    targetTextureChannels: 4,
    targetTextureVarying: 'vUv',
    bindings: {uSampler: inputTexture},
    parameters: {
      depthCompare: 'always',
      blend: true,
      blendColorOperation: 'add',
      blendColorSrcFactor: 'one',
      blendColorDstFactor: 'one'
    }
  });

  // TODO(donmccurdy): Consider having Transform inherit from Model, or at
  // least mimic its API by accepting a RenderPass in .run().
  transform.run({clearColor: [0, 0, 0, 0]});
  let blend = await readU8(webglDevice, targetTexture, 4);
  expect(Array.from(blend), 'computes blend').toEqual(Array.from(dstData));

  const offset = 100 / 255;
  transform.run({clearColor: [offset, offset, offset, 1]});
  blend = await readU8(webglDevice, targetTexture, 4);
  expect(Array.from(blend), 'computes blend').toEqual(Array.from(dstOffsetData));

  transform.destroy();
  inputTexture.destroy();
  targetTexture.destroy();
});

async function readF32(
  webglDevice_: Device,
  source: Texture,
  byteLength: number
): Promise<Float32Array> {
  const bytes = await readU8(webglDevice_, source, byteLength);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

async function readU8(
  webglDevice: Device,
  sourceTexture: Texture,
  byteLength: number
): Promise<Uint8Array> {
  const destinationBuffer = webglDevice.createBuffer({byteLength});
  try {
    const commandEncoder = webglDevice.createCommandEncoder();
    commandEncoder.copyTextureToBuffer({sourceTexture, destinationBuffer});
    const commandBuffer = commandEncoder.finish();
    webglDevice.submit(commandBuffer);
    return destinationBuffer.readAsync();
  } finally {
    destinationBuffer.destroy();
  }
}

const BASIC_VS = `\
#version 300 es
#define SHADER_NAME texture-transform-basic
precision highp float;
out float vSrc;

void main()
{
  vSrc = 1.0;
  gl_PointSize = 1.0;
}
`;

const SUM_VS = `\
#version 300 es
#define SHADER_NAME texture-transform-sum
precision highp float;
in float src;
out float vSrc;

void main()
{
  vSrc = src;
  gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}
`;

const BLEND_VS = `\
#version 300 es
#define SHADER_NAME texture-transform-blend
precision highp float;
out vec2 vUv;

void main()
{
  vUv = vec2(0.5, 0.5);
  gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}
`;

const BLEND_FS = `\
#version 300 es
#define SHADER_NAME texture-transform-blend
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSampler;

void main()
{
  fragColor = texture(uSampler, vUv);
}
`;
