// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Texture} from '@luma.gl/core';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {EffectRenderer} from '@luma.gl/engine';
import {featherMaskEffect, maskedAdjustmentEffect, sepiaEffect} from '@luma.gl/engine/effects';
import {expect, it} from 'vitest';

/** Reads the logical first row of a borrowed output texture. */
async function readRow(texture: Texture): Promise<Uint8Array> {
  const {device, width} = texture;
  const {byteLength} = texture.computeMemoryLayout({width, height: 1});
  const readback = device.createBuffer({byteLength, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  try {
    device.submit();
    texture.readBuffer({width, height: 1}, readback);
    return (await readback.readAsync()).slice(0, width * 4);
  } finally {
    readback.destroy();
  }
}

/** Both fragment backends must preserve mask coverage and alignment. */
const backends = [
  {backend: 'WebGL', getDevice: getWebGLTestDevice},
  {backend: 'WebGPU', getDevice: getWebGPUTestDevice}
] as const;

it.each(backends)('feathers red coverage and mixes an adjustment on $backend', async ({
  getDevice
}, context) => {
  const device = await getDevice();
  if (!device) return context.skip();
  const width = 12;
  const canvas = device.getCanvasContext();
  const previousSize = canvas.getDrawingBufferSize();
  const coverage = new Uint8Array(width * 4);
  const color = new Uint8Array(width * 4);
  for (let index = 0; index < width; index++) {
    coverage[index * 4] = index >= 6 ? 255 : 0;
    color.set([255, 0, 0, 127], index * 4);
  }
  const mask = device.createTexture({width, height: 1, format: 'rgba8unorm', data: coverage});
  const source = device.createTexture({width, height: 1, format: 'rgba8unorm', data: color});
  canvas.setDrawingBufferSize(width, 1);
  const hard = new EffectRenderer(device, {
    colorFormat: 'rgba8unorm',
    effects: [{effect: featherMaskEffect, options: {radius: 0}}]
  });
  const soft = new EffectRenderer(device, {
    colorFormat: 'rgba8unorm',
    effects: [{effect: featherMaskEffect, options: {radius: 4}}]
  });
  const composite = new EffectRenderer(device, {
    colorFormat: 'rgba8unorm',
    effects: [sepiaEffect, maskedAdjustmentEffect]
  });
  try {
    hard.resize([width, 1]);
    soft.resize([width, 1]);
    composite.resize([width, 1]);
    const hardMask = hard.renderToTexture({sourceTexture: mask})!;
    const softMask = soft.renderToTexture({sourceTexture: mask})!;
    const hardPixels = await readRow(hardMask);
    const softPixels = await readRow(softMask);
    expect(hardPixels[20]).toBe(0);
    expect(hardPixels[24]).toBe(255);
    expect(softPixels[20]).toBeGreaterThan(0);
    expect(softPixels[24]).toBeLessThan(255);
    expect(softPixels[23]).toBe(255);
    const mixed = composite.renderToTexture({
      sourceTexture: source,
      bindings: {maskTexture: softMask}
    })!;
    const mixedPixels = await readRow(mixed);
    expect(mixedPixels.slice(0, 4)).toEqual(new Uint8Array([255, 0, 0, 127]));
    expect(mixedPixels[21]).toBeGreaterThan(0);
    expect(mixedPixels[21]).toBeLessThan(mixedPixels[(width - 1) * 4 + 1]);
    expect(mixedPixels[23]).toBe(127);
  } finally {
    composite.destroy();
    soft.destroy();
    hard.destroy();
    source.destroy();
    mask.destroy();
    canvas.setDrawingBufferSize(...previousSize);
  }
});

it.each(backends)('matches the color chain crop at zero coverage on $backend', async ({
  getDevice
}, context) => {
  const device = await getDevice();
  if (!device) return context.skip();
  const width = 8;
  const height = 2;
  const canvas = device.getCanvasContext();
  const previousSize = canvas.getDrawingBufferSize();
  canvas.setDrawingBufferSize(width, height * 2);
  const sourceWidth = 16;
  const data = Uint8Array.from({length: sourceWidth * height * 4}, (_, channel) =>
    channel % 4 === 3 ? 255 : (Math.floor(channel / 4) % sourceWidth) * 16
  );
  const sourceTexture = device.createTexture({
    width: sourceWidth,
    height,
    format: 'rgba8unorm',
    data
  });
  const maskTexture = device.createTexture({
    width,
    height,
    format: 'rgba8unorm',
    data: new Uint8Array(width * height * 4)
  });
  const identity = new EffectRenderer(device, {colorFormat: 'rgba8unorm', effects: [sepiaEffect]});
  const masked = new EffectRenderer(device, {
    colorFormat: 'rgba8unorm',
    effects: [sepiaEffect, maskedAdjustmentEffect]
  });
  identity.resize([width, height]);
  masked.resize([width, height]);
  try {
    const expected = await readRow(
      identity.renderToTexture({
        sourceTexture,
        uniforms: {sepia: {amount: 0}}
      })!
    );
    const actual = await readRow(masked.renderToTexture({sourceTexture, bindings: {maskTexture}})!);
    expect(actual).toEqual(expected);
    expect(actual[0]).toBe(64);
  } finally {
    masked.destroy();
    identity.destroy();
    sourceTexture.destroy();
    maskTexture.destroy();
    canvas.setDrawingBufferSize(...previousSize);
  }
});
