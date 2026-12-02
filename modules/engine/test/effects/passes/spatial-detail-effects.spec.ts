// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {EffectRenderer} from '@luma.gl/engine/api';
import {highPassEffect, localContrastEffect, sharpenEffect} from '@luma.gl/engine/effects';

it.each([
  {backend: 'WebGL', getDevice: getWebGLTestDevice},
  {backend: 'WebGPU', getDevice: getWebGPUTestDevice}
])('spatial detail paths adjust frequency bands and preserve coverage on $backend', async ({
  getDevice
}, context) => {
  const device = await getDevice();
  if (!device) return context.skip();
  const canvas = device.getCanvasContext();
  const originalSize = canvas.getDrawingBufferSize();
  const width = 3;
  const sourceTexture = device.createTexture({
    width,
    height: 1,
    format: 'rgba8unorm',
    data: new Uint8Array([64, 64, 64, 127, 128, 128, 128, 127, 64, 64, 64, 127])
  });
  try {
    const scenarios = [
      {
        effect: sharpenEffect,
        options: {mode: 'unsharp-mask', radius: 3, strength: 1},
        center: [128, 255],
        edge: [0, 64]
      },
      {
        effect: sharpenEffect,
        options: {mode: 'unsharp-mask', radius: 3, strength: 1, threshold: 1},
        center: [127, 129],
        edge: [63, 65]
      },
      {
        effect: localContrastEffect,
        options: {radius: 3, strength: 1},
        center: [128, 255],
        edge: [0, 64]
      },
      {
        effect: highPassEffect,
        options: {radius: 3},
        center: [128, 255],
        edge: [64, 128]
      }
    ] as const;

    for (const {effect, options, center, edge} of scenarios) {
      canvas.setDrawingBufferSize(width, 1);
      const renderer = new EffectRenderer(device, {
        effects: [{effect, options}],
        colorFormat: 'rgba8unorm'
      });
      try {
        renderer.resize([width, 1]);
        const result = renderer.renderToTexture({
          sourceTexture,
          // A shared frame uniform for standalone Gaussian blur must leave these radii intact.
          uniforms: {gaussianBlur: {radius: 0}}
        });
        if (!result) throw new Error('Expected an effect output texture');
        const readback = device.createBuffer({
          byteLength: result.computeMemoryLayout().byteLength,
          usage: Buffer.COPY_DST | Buffer.MAP_READ
        });
        try {
          device.submit();
          result.readBuffer({width, height: 1}, readback);
          const bytes = await readback.readAsync();
          expect(bytes[4], effect.name).toBeGreaterThan(center[0]);
          expect(bytes[4], effect.name).toBeLessThan(center[1]);
          expect(bytes[0], effect.name).toBeGreaterThan(edge[0]);
          expect(bytes[0], effect.name).toBeLessThan(edge[1]);
          expect([bytes[3], bytes[7], bytes[11]]).toEqual([127, 127, 127]);
        } finally {
          readback.destroy();
        }
      } finally {
        renderer.destroy();
      }
    }
  } finally {
    sourceTexture.destroy();
    canvas.setDrawingBufferSize(...originalSize);
  }
});
