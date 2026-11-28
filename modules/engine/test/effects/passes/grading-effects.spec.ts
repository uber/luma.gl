// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer} from '@luma.gl/core';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {EffectRenderer} from '@luma.gl/engine';
import {curvesEffect, liftGammaGainEffect, shadowsHighlightsEffect} from '@luma.gl/engine/effects';

it.each([
  {backend: 'WebGL', getDevice: getWebGLTestDevice},
  {backend: 'WebGPU', getDevice: getWebGPUTestDevice}
])('grading effects map color and preserve alpha on $backend', async ({getDevice}, context) => {
  const device = await getDevice();
  if (!device) return context.skip();

  const canvas = device.getCanvasContext();
  const originalSize = canvas.getDrawingBufferSize();
  const curveTexture = device.createTexture({
    width: 2,
    height: 1,
    format: 'rgba8unorm',
    data: new Uint8Array([255, 0, 0, 255, 0, 255, 128, 0]),
    sampler: {minFilter: 'linear', magFilter: 'linear'}
  });
  try {
    canvas.setDrawingBufferSize(1, 1);
    const scenarios = [
      {
        effect: curvesEffect,
        options: {useMaster: false},
        input: [64, 128, 192, 127],
        expected: [191, 128, 96, 127]
      },
      {
        effect: curvesEffect,
        options: {useMaster: true},
        input: [64, 128, 192, 127],
        expected: [64, 127, 32, 127]
      },
      {
        effect: liftGammaGainEffect,
        options: {lift: [64 / 255, 0, 0], gamma: [1, 2, 1], gain: [1, 1, 0.5]},
        input: [0, 64, 192, 127],
        expected: [64, 128, 96, 127]
      },
      {
        effect: shadowsHighlightsEffect,
        options: {shadows: 0.25, highlights: 0.25},
        input: [0, 0, 0, 127],
        expected: [64, 64, 64, 127]
      },
      {
        effect: shadowsHighlightsEffect,
        options: {shadows: 0.25, highlights: 0.25},
        input: [255, 255, 255, 127],
        expected: [191, 191, 191, 127]
      }
    ] as const;

    for (const {effect, options, input, expected} of scenarios) {
      const sourceTexture = device.createTexture({
        width: 1,
        height: 1,
        format: 'rgba8unorm',
        data: new Uint8Array(input)
      });
      const renderer = new EffectRenderer(device, {
        effects: [{effect, options}],
        colorFormat: 'rgba8unorm'
      });
      try {
        renderer.resize([1, 1]);
        const result = renderer.renderToTexture({sourceTexture, bindings: {curveTexture}});
        if (!result) throw new Error('Expected an effect output texture');
        const readback = device.createBuffer({
          byteLength: result.computeMemoryLayout().byteLength,
          usage: Buffer.COPY_DST | Buffer.MAP_READ
        });
        try {
          device.submit();
          result.readBuffer({width: 1, height: 1}, readback);
          const bytes = await readback.readAsync();
          for (let channel = 0; channel < 3; channel++) {
            expect(Math.abs(bytes[channel] - expected[channel]), effect.name).toBeLessThanOrEqual(
              1
            );
          }
          expect(bytes[3], effect.name).toBe(expected[3]);
        } finally {
          readback.destroy();
        }
      } finally {
        renderer.destroy();
        sourceTexture.destroy();
      }
    }
  } finally {
    curveTexture.destroy();
    canvas.setDrawingBufferSize(...originalSize);
  }
});
