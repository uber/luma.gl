// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, Texture} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {EffectRenderer} from '@luma.gl/engine/api';
import {
  hybridReflectionsEffect,
  subsurfaceDiffusionEffect,
  temporalDenoiseEffect
} from '@luma.gl/engine/effects';
import {expect, it} from 'vitest';

/** Reads the first logical row of an effect result. */
async function readPixels(texture: Texture): Promise<Uint8Array> {
  const {device, width} = texture;
  const {byteLength} = texture.computeMemoryLayout({width, height: 1});
  const buffer = device.createBuffer({byteLength, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  try {
    device.submit();
    texture.readBuffer({width, height: 1}, buffer);
    return (await buffer.readAsync()).slice(0, width * 4);
  } finally {
    buffer.destroy();
  }
}

it('diffuses selected lighting and filters retained radiance with a reset', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) return context.skip();
  const width = 7;
  const extent = {width, height: width};
  const canvas = device.getCanvasContext();
  const previousSize = canvas.getDrawingBufferSize();
  canvas.setDrawingBufferSize(width, width);
  const depthTexture = device.createTexture({
    ...extent,
    format: 'depth32float',
    usage: Texture.RENDER | Texture.SAMPLE
  });
  const depthFramebuffer = device.createFramebuffer({
    ...extent,
    colorAttachments: [],
    depthStencilAttachment: depthTexture
  });
  const velocityTexture = device.createTexture({
    ...extent,
    format: 'rgba8unorm',
    data: new Uint8Array(width * width * 4)
  });
  const diffusionMaskTexture = device.createTexture({
    ...extent,
    format: 'rgba8unorm',
    data: new Uint8Array(width * width * 4).fill(255)
  });
  const halfMaskTexture = device.createTexture({
    ...extent,
    format: 'rgba8unorm',
    data: new Uint8Array(width * width * 4).fill(128)
  });
  const overRangeMaskTexture = device.createTexture({
    ...extent,
    format: 'rgba16float',
    // Half float 2.0 in the red channel.
    data: Uint16Array.from({length: width * width * 4}, (_, index) =>
      index % 4 === 0 ? 0x4000 : 0
    )
  });
  const previousColor = device.createTexture({
    ...extent,
    format: 'rgba8unorm',
    data: Uint8Array.from({length: width * width * 4}, (_, index) =>
      index % 4 === 3 ? 127 : index % 4 === 0 && index % (width * 4) >= 12 ? 255 : 0
    )
  });
  const nextColor = device.createTexture({
    ...extent,
    format: 'rgba8unorm',
    data: Uint8Array.from({length: width * width * 4}, (_, index) =>
      index % 4 === 3
        ? 127
        : index % 4 === 0
          ? index % (width * 4) > 12
            ? 255
            : index % (width * 4) === 12
              ? 128
              : 0
          : 0
    )
  });
  const diffuse = new EffectRenderer(device, {
    colorFormat: 'rgba8unorm',
    effects: [
      {effect: subsurfaceDiffusionEffect, options: {radius: [3, 0, 0], depthThreshold: 0.01}}
    ]
  });
  canvas.setDrawingBufferSize(width, width);
  const denoise = new EffectRenderer(device, {
    colorFormat: 'rgba8unorm',
    effects: [temporalDenoiseEffect]
  });
  try {
    diffuse.resize([width, width]);
    denoise.resize([width, width]);
    device.beginRenderPass({framebuffer: depthFramebuffer, clearDepth: 0.5}).end();
    const diffuseResult = await readPixels(
      diffuse.renderToTexture({
        sourceTexture: previousColor,
        bindings: {depthTexture, diffusionMaskTexture}
      })!
    );
    expect(diffuseResult[8]).toBeGreaterThan(0);
    expect(diffuseResult[11]).toBe(127);
    const half = await readPixels(
      diffuse.renderToTexture({
        sourceTexture: previousColor,
        bindings: {depthTexture, diffusionMaskTexture: halfMaskTexture}
      })!
    );
    expect(Math.abs(half[8] - (diffuseResult[8] * 128) / 255)).toBeLessThanOrEqual(1);
    const saturated = await readPixels(
      diffuse.renderToTexture({
        sourceTexture: previousColor,
        bindings: {depthTexture, diffusionMaskTexture: overRangeMaskTexture}
      })!
    );
    expect(saturated).toEqual(diffuseResult);
    canvas.setDrawingBufferSize(width, width);
    const bindings = {depthTexture, velocityTexture};
    await readPixels(denoise.renderToTexture({sourceTexture: previousColor, bindings})!);
    const cached = await readPixels(denoise.renderToTexture({sourceTexture: nextColor, bindings})!);
    expect(cached[12]).toBeGreaterThan(128);
    denoise.resetHistory();
    const reset = await readPixels(denoise.renderToTexture({sourceTexture: nextColor, bindings})!);
    expect(reset[12]).toBe(128);
  } finally {
    denoise.destroy();
    diffuse.destroy();
    depthFramebuffer.destroy();
    for (const texture of [
      depthTexture,
      velocityTexture,
      diffusionMaskTexture,
      halfMaskTexture,
      overRangeMaskTexture,
      previousColor,
      nextColor
    ]) {
      texture.destroy();
    }
    canvas.setDrawingBufferSize(...previousSize);
  }
});

it('uses offscreen fallback radiance where the screen reflection misses', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) return context.skip();
  const canvas = device.getCanvasContext();
  const previousSize = canvas.getDrawingBufferSize();
  canvas.setDrawingBufferSize(3, 1);
  const extent = {width: 3, height: 1, format: 'rgba8unorm'} as const;
  const source = device.createTexture({
    ...extent,
    data: new Uint8Array([0, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127])
  });
  const screenReflectionTexture = device.createTexture({
    ...extent,
    data: new Uint8Array([255, 0, 0, 0, 255, 0, 0, 128, 255, 0, 0, 255])
  });
  const fallbackReflectionTexture = device.createTexture({
    ...extent,
    data: new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255])
  });
  const renderer = new EffectRenderer(device, {
    colorFormat: 'rgba8unorm',
    effects: [hybridReflectionsEffect]
  });
  renderer.resize([3, 1]);
  try {
    const pixels = await readPixels(
      renderer.renderToTexture({
        sourceTexture: source,
        bindings: {screenReflectionTexture, fallbackReflectionTexture}
      })!
    );
    expect(pixels).toEqual(new Uint8Array([0, 255, 0, 127, 128, 127, 0, 127, 255, 0, 0, 127]));
  } finally {
    renderer.destroy();
    source.destroy();
    screenReflectionTexture.destroy();
    fallbackReflectionTexture.destroy();
    canvas.setDrawingBufferSize(...previousSize);
  }
});
