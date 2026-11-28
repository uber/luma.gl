// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer} from '@luma.gl/core';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {EffectRenderer} from '@luma.gl/engine';
import {lensFlareEffect, lightShaftsEffect, selectiveGlowEffect} from '@luma.gl/engine/effects';

it.each([
  {backend: 'WebGL', getDevice: getWebGLTestDevice},
  {backend: 'WebGPU', getDevice: getWebGPUTestDevice}
])('optical effects add only the bound contribution on $backend', async ({getDevice}, context) => {
  const device = await getDevice();
  if (!device) return context.skip();

  const canvas = device.getCanvasContext();
  const originalSize = canvas.getDrawingBufferSize();
  const size = 2;
  const sourceTexture = device.createTexture({
    width: size,
    height: size,
    format: 'rgba8unorm',
    data: new Uint8Array(Array.from({length: size * size}, () => [40, 50, 60, 127]).flat())
  });
  const highlightTexture = device.createTexture({
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    data: new Uint8Array([32, 64, 0, 0])
  });
  const lightShaftsMask = device.createTexture({
    width: 1,
    height: 1,
    format: 'r8unorm',
    data: new Uint8Array([64])
  });
  try {
    canvas.setDrawingBufferSize(size, size);
    const scenarios = [
      {
        effect: selectiveGlowEffect,
        options: {radius: 4, intensity: 0.5},
        bindings: {highlightTexture},
        expected: [56, 82, 60, 127]
      },
      {
        effect: lensFlareEffect,
        options: {ghostIntensity: 1, haloIntensity: 0, starburstIntensity: 0},
        bindings: {highlightTexture},
        expected: [72, 114, 60, 127]
      },
      {
        effect: lightShaftsEffect,
        options: {decay: 1, color: [1, 0.5, 0], intensity: 0.5},
        bindings: {lightShaftsMask},
        expected: [72, 66, 60, 127]
      }
    ] as const;
    for (const {effect, options, bindings, expected} of scenarios) {
      const renderer = new EffectRenderer(device, {
        effects: [{effect, options}],
        colorFormat: 'rgba8unorm'
      });
      try {
        renderer.resize([size, size]);
        const result = renderer.renderToTexture({sourceTexture, bindings});
        if (!result) throw new Error('Expected an effect output texture');
        const layout = result.computeMemoryLayout();
        const readback = device.createBuffer({
          byteLength: layout.byteLength,
          usage: Buffer.COPY_DST | Buffer.MAP_READ
        });
        try {
          device.submit();
          result.readBuffer({width: size, height: size}, readback);
          const bytes = await readback.readAsync();
          for (let row = 0; row < size; row++) {
            for (let column = 0; column < size; column++) {
              const offset = row * layout.bytesPerRow + column * 4;
              expect(Array.from(bytes.subarray(offset, offset + 4)), effect.name).toEqual(expected);
            }
          }
        } finally {
          readback.destroy();
        }
      } finally {
        renderer.destroy();
      }
    }
  } finally {
    lightShaftsMask.destroy();
    highlightTexture.destroy();
    sourceTexture.destroy();
    canvas.setDrawingBufferSize(...originalSize);
  }
});
