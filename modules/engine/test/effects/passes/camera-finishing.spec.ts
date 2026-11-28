// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer} from '@luma.gl/core';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {EffectRenderer} from '@luma.gl/engine';
import {
  chromaticAberrationEffect,
  lutColorGradingEffect,
  outputDitheringEffect,
  sharpenEffect
} from '@luma.gl/engine/effects';

it.each([
  {backend: 'WebGL', getDevice: getWebGLTestDevice},
  {backend: 'WebGPU', getDevice: getWebGPUTestDevice}
])('camera finishing effects produce the expected pixels on $backend', async ({
  getDevice
}, context) => {
  const device = await getDevice();
  if (!device) return context.skip();

  // A 2³ LUT that exchanges red and blue, with green advancing along rows.
  const lookupBytes = new Uint8Array(4 * 2 * 4);
  for (let texel = 0; texel < 8; texel++) {
    lookupBytes.set(
      [255 * ((texel >> 1) & 1), 255 * (texel >> 2), 255 * (texel & 1), 255],
      texel * 4
    );
  }
  const lookup = device.createTexture({
    width: 4,
    height: 2,
    format: 'rgba8unorm',
    data: lookupBytes
  });
  const canvas = device.getCanvasContext();
  const previousSize = canvas.getDrawingBufferSize();
  const ramp = [20, 60, 100, 140, 180];
  const rampPixels = ramp.flatMap(value => [value, value, value, 127]);
  const scenarios = [
    {
      effect: chromaticAberrationEffect,
      options: {amount: Math.hypot(5, 1) / 2},
      width: 5,
      height: 1,
      data: rampPixels,
      expected: [20, 20, 100, 180, 180],
      expectedGreen: ramp,
      expectedBlue: [100, 100, 100, 100, 100]
    },
    {
      effect: chromaticAberrationEffect,
      options: {amount: 0},
      width: 5,
      height: 1,
      data: rampPixels,
      expected: ramp,
      expectedGreen: ramp,
      expectedBlue: ramp
    },
    {
      effect: lutColorGradingEffect,
      options: {intensity: 0.5},
      width: 1,
      height: 1,
      data: [40, 90, 200, 127],
      expected: [120],
      bindings: {colorLut: lookup}
    },
    {
      effect: sharpenEffect,
      options: {strength: 0.5},
      width: 3,
      height: 1,
      data: [64, 64, 64, 127, 128, 128, 128, 127, 64, 64, 64, 127],
      expected: [56, 144, 56]
    },
    {
      effect: outputDitheringEffect,
      options: {bitDepth: 1},
      width: 4,
      height: 4,
      data: Array.from({length: 16}, () => [128, 128, 128, 127]).flat(),
      expected: [...Array<number>(8).fill(0), ...Array<number>(8).fill(255)]
    }
  ] as const;
  try {
    for (const scenario of scenarios) {
      const {width, height, data} = scenario;
      canvas.setDrawingBufferSize(width, height);
      const sourceTexture = device.createTexture({
        width,
        height,
        format: 'rgba8unorm',
        data: new Uint8Array(data)
      });
      const handle = device.type === 'webgpu' ? (device.handle as GPUDevice) : undefined;
      handle?.pushErrorScope('validation');
      const renderer = new EffectRenderer(device, {
        effects: [{effect: scenario.effect, options: scenario.options}],
        colorFormat: 'rgba8unorm'
      });
      renderer.resize([width, height]);
      const result = renderer.renderToTexture({
        sourceTexture,
        bindings: 'bindings' in scenario ? scenario.bindings : undefined
      });
      if (!result) throw new Error('Expected an effect output texture');
      const layout = result.computeMemoryLayout();
      const readback = device.createBuffer({
        byteLength: layout.byteLength,
        usage: Buffer.COPY_DST | Buffer.MAP_READ
      });
      try {
        device.submit();
        expect(await handle?.popErrorScope()).toBe(handle ? null : undefined);
        result.readBuffer({width, height}, readback);
        const bytes = await readback.readAsync();
        const reds = [];
        for (let row = 0; row < height; row++) {
          for (let column = 0; column < width; column++) {
            const offset = row * layout.bytesPerRow + column * 4;
            reds.push(bytes[offset]);
            if ('expectedBlue' in scenario) {
              expect(bytes[offset + 1]).toBe(scenario.expectedGreen[column]);
              expect(bytes[offset + 2]).toBe(scenario.expectedBlue[column]);
            }
            expect(bytes[offset + 3], scenario.effect.name).toBe(127);
          }
        }
        expect(
          reds.toSorted((first, second) => first - second),
          scenario.effect.name
        ).toEqual([...scenario.expected].sort((first, second) => first - second));
      } finally {
        readback.destroy();
        renderer.destroy();
        sourceTexture.destroy();
      }
    }
  } finally {
    canvas.setDrawingBufferSize(...previousSize);
    lookup.destroy();
  }
});
