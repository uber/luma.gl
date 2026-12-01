// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Geometry} from '@luma.gl/engine/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, it} from 'vitest';
import {createMaterialFixture} from './ray-material-fixture';

const TRANSPORT_MODES = ['diffuse', 'pbr'] as const;
// Keep the conformance budget for cold PBR shader compilation on software WebGPU.
const SOFTWARE_WEBGPU_TIMEOUT = 240_000;

it.each(TRANSPORT_MODES)(
  'preserves %s emitter radiance when explicit sampling is enabled',
  async transportMode => {
    if (!webgpuAdapter.isSupported()) return;
    const {options, estimate, destroy} = await createEmitterFixture(transportMode);
    try {
      const bsdfOnly = await estimate();
      expect(bsdfOnly).toBeGreaterThan(60);
      options.emitterSampling = true;
      for (const selection of ['uniform', 'power'] as const) {
        options.emitterSelection = selection;
        expect(Math.abs((await estimate()) - bsdfOnly)).toBeLessThan(12);
      }
    } finally {
      destroy();
    }
  },
  SOFTWARE_WEBGPU_TIMEOUT
);

it.each(TRANSPORT_MODES)(
  'preserves %s emitter radiance with filtered cutout sampling',
  async transportMode => {
    if (!webgpuAdapter.isSupported()) return;
    const {options, estimate, setCutoutEmitter, destroy} =
      await createEmitterFixture(transportMode);
    try {
      const bsdfOnly = await estimate();
      options.emitterSampling = true;
      options.emitterSelection = 'power';
      setCutoutEmitter();
      expect(await estimate()).toBe(0);
      options.filteredCutouts = true;
      expect(Math.abs((await estimate()) - bsdfOnly)).toBeLessThan(12);
    } finally {
      destroy();
    }
  },
  SOFTWARE_WEBGPU_TIMEOUT
);

it.each(TRANSPORT_MODES)(
  'preserves %s emitter cutout filtering with zero bounces',
  async transportMode => {
    if (!webgpuAdapter.isSupported()) return;
    const {options, estimate, setCutoutEmitter, destroy} =
      await createEmitterFixture(transportMode);
    try {
      options.emitterSampling = true;
      options.emitterSelection = 'power';
      options.maxBounces = 0;
      setCutoutEmitter();
      options.filteredCutouts = true;
      expect(await estimate()).toBeGreaterThan(0);
      options.filteredCutouts = false;
      expect(await estimate()).toBe(0);
    } finally {
      destroy();
    }
  },
  SOFTWARE_WEBGPU_TIMEOUT
);

/** Creates a matched emitter scene and a 12-seed estimate shared by the sampling cases. */
async function createEmitterFixture(transportMode: (typeof TRANSPORT_MODES)[number]) {
  const {options, surface, geometry, mipMap, readPixel, destroy} = await createMaterialFixture();
  options.surfaces = [
    {
      ...surface,
      material: {
        id: 'mis-receiver',
        uniforms: transportMode === 'pbr' ? {metallicRoughnessValues: [0.65, 0.45]} : {}
      }
    },
    {
      ...surface,
      id: 'large-emitter',
      transforms: [new Matrix4().translate([0, 0, 5]).scale([8, 8, 1])],
      material: {id: 'emitter', uniforms: {emissiveFactor: [0.5, 0, 0]}}
    }
  ];
  options.lights = [];
  options.transportMode = transportMode;
  options.maxBounces = 1;
  options.samplesPerPixel = 16;
  options.samplingFrameIndex = 0;
  return {
    options,
    destroy,
    /** Measures the same center pixel across 12 deterministic seeds. */
    async estimate() {
      let sum = 0;
      for (let seed = 0; seed < 12; seed++) {
        options.samplingSeed = seed;
        sum += (await readPixel())[0];
      }
      return sum / 12;
    },
    /** Replaces the opaque emitter with a cutout whose mip levels affect visibility. */
    setCutoutEmitter() {
      mipMap.writeData(new Uint8Array(32 * 32 * 4), {width: 32, height: 32});
      const emitter = options.surfaces[1];
      emitter.geometry = new Geometry({
        topology: 'triangle-list',
        attributes: {
          ...geometry.attributes,
          TEXCOORD_0: {size: 2, value: new Float32Array([0, 0, 128, 0, 64, 128])}
        }
      });
      emitter.material = {
        ...emitter.material,
        alphaMode: 'MASK',
        uniforms: {...emitter.material.uniforms, alphaCutoff: 0.5},
        bindings: {pbr_baseColorSampler: mipMap}
      };
    }
  };
}
