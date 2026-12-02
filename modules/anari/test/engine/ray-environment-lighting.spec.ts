// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Geometry} from '@luma.gl/engine/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, it} from 'vitest';
import {createMaterialFixture} from './ray-material-fixture';

it.each([
  'diffuse',
  'pbr'
] as const)('preserves constant environment energy across %s sampling techniques', async transportMode => {
  if (!webgpuAdapter.isSupported()) return;
  const {options, surface, geometry, mipMap, readPixel, readMeanColor, destroy} =
    await createMaterialFixture();
  try {
    options.surfaces = [
      {
        ...surface,
        material: {
          id: 'environment-receiver',
          uniforms: {
            baseColorFactor: [1, 1, 1, 1],
            metallicRoughnessValues: [0.65, 0.45]
          }
        }
      }
    ];
    options.lights = [];
    options.exposure = 1;
    options.progressive = false;
    options.transportMode = transportMode;
    options.samplingFrameIndex = 0;
    options.samplesPerPixel = 16;
    options.environmentRadiance = [0.5, 0, 0];

    // The four central pixels see the same receiver and use independent pixel-indexed samples.
    const estimate = async () => {
      let radiance = 0;
      for (let seed = 0; seed < 8; seed++) {
        options.samplingSeed = seed;
        radiance += (await readMeanColor(4))[0] / 255;
      }
      return radiance / 8;
    };
    options.maxBounces = 0;
    const direct = await estimate();
    if (transportMode === 'diffuse') {
      // The test fixture uses a 65% metallic receiver and linear output.
      expect(direct).toBeCloseTo(0.5 * 0.96 * 0.35, 1);
    }
    options.maxBounces = 1;
    expect(direct).toBeGreaterThan(0.1);
    const combined = await estimate();
    expect(Math.abs(combined - direct)).toBeLessThan(0.06);

    const lit = await readPixel();
    options.background = [0, 1, 0, 1];
    expect(await readPixel()).toEqual(lit);
    options.environmentRadiance = [0, 0, 0];
    expect(await readPixel()).toEqual([0, 0, 0]);

    mipMap.writeData(new Uint8Array(32 * 32 * 4), {width: 32, height: 32});
    options.surfaces.push({
      ...surface,
      id: 'environment-cutout',
      geometry: new Geometry({
        topology: 'triangle-list',
        attributes: {
          ...geometry.attributes,
          TEXCOORD_0: {size: 2, value: new Float32Array([0, 0, 512, 0, 256, 512])}
        }
      }),
      transforms: [new Matrix4().translate([0, 0, 5]).scale([64, 64, 1])],
      material: {
        id: 'environment-mask',
        alphaMode: 'MASK',
        uniforms: {alphaCutoff: 0.5},
        bindings: {pbr_baseColorSampler: mipMap}
      }
    });
    options.environmentRadiance = [0.5, 0, 0];
    expect(await estimate()).toBeCloseTo(combined, 2);
    options.filteredCutouts = true;
    for (const bounces of [0, 1]) {
      options.maxBounces = bounces;
      expect(await estimate()).toBeLessThan(0.02);
    }
  } finally {
    destroy();
  }
}, 180_000);

it('converges to the irradiance of one bright directional texel', async () => {
  if (!webgpuAdapter.isSupported()) return;
  const {options, surface, readPixel, readMeanColor, destroy} = await createMaterialFixture();
  try {
    const width = 16;
    const height = 8;
    const brightColumn = 4;
    const brightRow = 4;
    const radiance = 8;
    const data = new Float32Array(width * height * 3);
    data[(brightRow * width + brightColumn) * 3] = radiance;

    options.surfaces = [
      {...surface, material: {id: 'white', uniforms: {baseColorFactor: [1, 1, 1, 1]}}}
    ];
    options.lights = [];
    options.progressive = false;
    options.samplesPerPixel = 16;
    options.samplingFrameIndex = 0;
    options.environmentMap = {width, height, data};

    const polarIntegral = (angle: number) => angle / 2 - Math.sin(2 * angle) / 4;
    const north = (Math.PI * brightRow) / height;
    const south = (Math.PI * (brightRow + 1)) / height;
    const west = (2 * Math.PI * brightColumn) / width;
    const east = (2 * Math.PI * (brightColumn + 1)) / width;
    const expected =
      ((0.96 * radiance) / Math.PI) *
      (polarIntegral(south) - polarIntegral(north)) *
      (Math.cos(west) - Math.cos(east));
    for (const maxBounces of [0, 1]) {
      options.maxBounces = maxBounces;
      let average = 0;
      for (let seed = 0; seed < 4; seed++) {
        options.samplingSeed = seed;
        average += (await readMeanColor(4))[0] / (4 * 255);
      }
      expect(Math.abs(average - expected)).toBeLessThan(0.025);
    }
    const lit = await readPixel();
    options.background = [0, 1, 0, 1];
    expect(await readPixel()).toEqual(lit);
    options.environmentMap = {width, height, data: new Float32Array(data.length)};
    expect(await readPixel()).toEqual([0, 0, 0]);
  } finally {
    destroy();
  }
}, 180_000);
