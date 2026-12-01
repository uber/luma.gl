// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {EffectRenderer} from '@luma.gl/engine/api';
import {
  bevelEffect,
  displacementMapEffect,
  dropShadowEffect,
  posterizeEffect,
  thresholdEffect
} from '@luma.gl/engine/effects';

it.each([
  {backend: 'WebGL', getDevice: getWebGLTestDevice},
  {backend: 'WebGPU', getDevice: getWebGPUTestDevice}
])('creative image effects produce the expected pixels on $backend', async ({
  getDevice
}, context) => {
  const device = await getDevice();
  if (!device) return context.skip();

  const canvas = device.getCanvasContext();
  const originalSize = canvas.getDrawingBufferSize();
  const displacementTexture = device.createTexture({
    width: 1,
    height: 1,
    format: 'rg8unorm',
    data: new Uint8Array([255, 128])
  });
  try {
    const scenarios = [
      {
        effect: dropShadowEffect,
        options: {radius: 0, offset: [1, 0], opacity: 1, color: [1, 0, 0]},
        pixels: [0, 0, 0, 0, 64, 96, 128, 255, 0, 0, 255, 128],
        expected: [0, 0, 0, 0, 64, 96, 128, 255, 127, 0, 128, 255]
      },
      {
        effect: dropShadowEffect,
        options: {radius: 0, offset: [0, 0], opacity: 1, color: [0, 1, 0]},
        uniforms: {dropShadowBlur: {radius: 2}},
        height: 3,
        pixels: Array.from({length: 9}, (_, index) =>
          index === 4 ? [64, 96, 128, 255] : [0, 0, 0, 0]
        ).flat(),
        expected: [
          [0, 255, 0, 16],
          [0, 255, 0, 24],
          [0, 255, 0, 16],
          [0, 255, 0, 24],
          [64, 96, 128, 255],
          [0, 255, 0, 24],
          [0, 255, 0, 16],
          [0, 255, 0, 24],
          [0, 255, 0, 16]
        ].flat()
      },
      {
        effect: bevelEffect,
        options: {radius: 1, strength: 1, angle: 0},
        pixels: [0, 0, 0, 0, 64, 96, 128, 255, 64, 96, 128, 255],
        expected: [0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 255]
      },
      {
        effect: thresholdEffect,
        options: {threshold: 0.6},
        pixels: [255, 0, 0, 64, 0, 255, 0, 128, 153, 153, 153, 192],
        expected: [0, 0, 0, 64, 255, 255, 255, 128, 255, 255, 255, 192]
      },
      {
        effect: posterizeEffect,
        options: {levels: 4},
        pixels: [10, 125, 200, 127, 220, 50, 230, 63, 1, 1, 1, 191],
        expected: [0, 85, 170, 127, 255, 85, 255, 63, 0, 0, 0, 191]
      },
      {
        effect: displacementMapEffect,
        options: {scale: [1, 0]},
        pixels: [10, 20, 30, 63, 60, 70, 80, 127, 120, 130, 140, 191],
        expected: [60, 70, 80, 127, 120, 130, 140, 191, 120, 130, 140, 191],
        bindings: {displacementTexture}
      }
    ] as const;

    for (const scenario of scenarios) {
      const height = 'height' in scenario ? scenario.height : 1;
      const width = scenario.pixels.length / (4 * height);
      canvas.setDrawingBufferSize(width, height);
      const sourceTexture = device.createTexture({
        width,
        height,
        format: 'rgba8unorm',
        data: new Uint8Array(scenario.pixels)
      });
      const renderer = new EffectRenderer(device, {
        effects: [{effect: scenario.effect, options: scenario.options}],
        colorFormat: 'rgba8unorm'
      });
      try {
        renderer.resize([width, height]);
        const result = renderer.renderToTexture({
          sourceTexture,
          bindings: 'bindings' in scenario ? scenario.bindings : undefined,
          uniforms: 'uniforms' in scenario ? scenario.uniforms : undefined
        });
        if (!result) throw new Error('Expected an effect output texture');
        const layout = result.computeMemoryLayout();
        const readback = device.createBuffer({
          byteLength: layout.byteLength,
          usage: Buffer.COPY_DST | Buffer.MAP_READ
        });
        try {
          device.submit();
          result.readBuffer({width, height}, readback);
          const bytes = await readback.readAsync();
          const pixels = Array.from({length: height}, (_, index) => {
            const offset = index * layout.bytesPerRow;
            return Array.from(bytes.subarray(offset, offset + width * 4));
          }).flat();
          expect(pixels, scenario.effect.name).toEqual(scenario.expected);
        } finally {
          readback.destroy();
        }
      } finally {
        renderer.destroy();
        sourceTexture.destroy();
      }
    }
  } finally {
    displacementTexture.destroy();
    canvas.setDrawingBufferSize(...originalSize);
  }
});
