// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {EffectRenderer} from '@luma.gl/engine/api';
import {lutColorGradingEffect, packColorLut} from '@luma.gl/engine/effects';

it.each([
  {backend: 'WebGL', getDevice: getWebGLTestDevice},
  {backend: 'WebGPU core', getDevice: () => getWebGPUTestDevice('core')}
])('LUT grading handles domains, interpolation, and multirow layouts on $backend', async ({
  getDevice
}, context) => {
  const device = await getDevice();
  if (!device) return context.skip();
  const canvas = device.getCanvasContext();
  const originalSize = canvas.getDrawingBufferSize();
  const input = [64, 128, 192, 127];
  const sourceTexture = device.createTexture({
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    data: new Uint8Array(input)
  });

  const nonlinear = new Float32Array(24);
  nonlinear.set([1, 1, 1], 21);
  const nonlinearTable = device.createTexture(
    packColorLut(nonlinear, {size: 2, maxTextureDimension: 4})
  );
  const identity = Float32Array.from({length: 81}, (_, index) => {
    const coordinate = Math.floor(index / 3 ** (1 + (index % 3))) % 3;
    return coordinate / 2;
  });
  const packedCube = packColorLut(identity, {size: 3, maxTextureDimension: 6});
  const tiledCube = device.createTexture(packedCube);
  const shaperData = Float32Array.from({length: 15}, (_, index) => {
    const position = Math.floor(index / 3) / 4;
    return [1 - position, position, position * 0.5][index % 3];
  });
  const packedShaper = packColorLut(shaperData, {
    dimension: 'shaper',
    size: 5,
    maxTextureDimension: 3
  });
  const colorLutShaper = device.createTexture(packedShaper);

  try {
    expect([packedCube.width, packedCube.height]).toEqual([6, 6]);
    expect([packedShaper.width, packedShaper.height]).toEqual([3, 2]);
    canvas.setDrawingBufferSize(1, 1);
    const scenarios = [
      {
        options: {interpolation: 'trilinear'},
        bindings: {colorLut: nonlinearTable},
        expected: [24, 24, 24, 127]
      },
      {
        options: {interpolation: 'tetrahedral'},
        bindings: {colorLut: nonlinearTable},
        expected: [64, 64, 64, 127]
      },
      {
        options: {lutSize: 3, domainMax: [2, 2, 2]},
        bindings: {colorLut: tiledCube},
        expected: [32, 64, 96, 127]
      },
      {
        options: {mode: 'shaper', shaperSize: 5},
        bindings: {colorLutShaper},
        expected: [191, 128, 96, 127]
      },
      {
        options: {mode: 'shaper-cube', shaperSize: 5, lutSize: 3, intensity: 0.5},
        bindings: {colorLut: tiledCube, colorLutShaper},
        expected: [128, 128, 144, 127]
      }
    ] as const;
    for (const {options, bindings, expected} of scenarios) {
      const renderer = new EffectRenderer(device, {
        effects: [{effect: lutColorGradingEffect, options}],
        colorFormat: 'rgba8unorm'
      });
      try {
        renderer.resize([1, 1]);
        const result = renderer.renderToTexture({sourceTexture, bindings});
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
            expect(Math.abs(bytes[channel] - expected[channel])).toBeLessThanOrEqual(1);
          }
          expect(bytes[3]).toBe(expected[3]);
        } finally {
          readback.destroy();
        }
      } finally {
        renderer.destroy();
      }
    }
  } finally {
    colorLutShaper.destroy();
    tiledCube.destroy();
    nonlinearTable.destroy();
    sourceTexture.destroy();
    canvas.setDrawingBufferSize(...originalSize);
  }
});
