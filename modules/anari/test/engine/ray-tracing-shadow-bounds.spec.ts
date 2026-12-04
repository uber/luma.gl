// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {RayTracingSceneRenderer, type RayTracingSceneRenderOptions} from '@luma.gl/anari/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {Geometry} from '@luma.gl/engine/api';
import {fromHalfFloat} from '@luma.gl/shaders';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, it, vi} from 'vitest';

it.each([
  'morton',
  'surfaceArea'
] as const)('preserves axis-parallel shadows, point-light range and primary picking with %s', async tlasBuilder => {
  if (!webgpuAdapter.isSupported()) return;
  const device = await webgpuAdapter.create({featureLevel: 'core'});
  const reportError = vi.spyOn(device, 'reportError');
  const renderer = new RayTracingSceneRenderer(device);
  const framebuffer = device.createFramebuffer({
    width: 1,
    height: 1,
    colorAttachments: ['rgba8unorm']
  });

  /** Each surface is a single triangle with an explicit face normal. */
  function makeSurface(id: string, positions: number[], normal: number[]) {
    return {
      id,
      geometry: new Geometry({
        attributes: {
          POSITION: {size: 3, value: new Float32Array(positions)},
          NORMAL: {size: 3, value: new Float32Array([...normal, ...normal, ...normal])}
        }
      }),
      material: {id, uniforms: {baseColorFactor: [0.75, 0.75, 0.75, 1]}},
      transforms: [new Matrix4()]
    };
  }
  /** A tilted receiver faces both the camera and the positive X light direction. */
  const receiver = makeSurface(
    'receiver',
    [-1, -1, 1, 1, -1, -1, 0, 1, 0],
    [Math.SQRT1_2, 0, Math.SQRT1_2]
  );
  /** The light ray crosses a zero-width X slab and runs parallel to Y and Z. */
  const blocker = makeSurface('blocker', [2, -1, -1, 2, 1, -1, 2, 0, 1], [1, 0, 0]);
  /** Static sampling isolates visibility changes from temporal history. */
  const options: RayTracingSceneRenderOptions = {
    id: 'shadow-bounds',
    framebuffer,
    tlasBuilder,
    width: 1,
    height: 1,
    resolutionScale: 1,
    adaptiveResolution: false,
    temporalReprojection: false,
    progressive: false,
    camera: {
      position: [0, 0, 4],
      projectionMatrix: new Matrix4().perspective({fovy: 0.05, aspect: 1, near: 0.1, far: 20}),
      viewMatrix: new Matrix4().lookAt({eye: [0, 0, 4], center: [0, 0, 0], up: [0, 1, 0]})
    },
    surfaces: [receiver, blocker],
    lights: [{type: 'directional', direction: [-1, 0, 0], color: [1, 1, 1], intensity: 3}],
    shadows: true,
    sampleTraversal: true
  };

  /** Returns the center radiance and the sampled shadow triangle count. */
  async function capture(overrides: Partial<RayTracingSceneRenderOptions>) {
    const result = renderer.render({...options, ...overrides});
    device.submit();
    const radiance = (await renderer.readRadiance(options.id))!;
    const counters = await result.rayTracing?.readTraversalCounters?.();
    return {
      red: fromHalfFloat(
        new DataView(radiance.data.buffer, radiance.data.byteOffset).getUint16(0, true)
      ),
      shadowTriangleTests: counters?.byRayType.shadow.triangleTests
    };
  }

  try {
    const blocked = await capture({});
    const lit = await capture({shadows: false});
    expect(lit.red).toBeGreaterThan(0.2);
    expect(blocked.red).toBeLessThan(lit.red * 0.1);
    expect(blocked.shadowTriangleTests).toBeGreaterThan(0);
    expect(lit.shadowTriangleTests).toBe(0);
    expect((await renderer.pick(options.id, 0, 0))?.surfaceId).toBe('receiver');

    const outsideParallelSlab = await capture({
      surfaces: [receiver, {...blocker, transforms: [new Matrix4().translate([0, 2, 0])]}]
    });
    expect(outsideParallelSlab.red).toBe(lit.red);
    expect(outsideParallelSlab.shadowTriangleTests).toBeLessThan(blocked.shadowTriangleTests!);

    const pointLight = [
      {type: 'point', position: [1, 0, 0], color: [1, 1, 1], intensity: 3}
    ] satisfies NonNullable<RayTracingSceneRenderOptions['lights']>;
    const beforeBlocker = await capture({lights: pointLight});
    expect(beforeBlocker.red).toBeGreaterThan(0.2);
    expect(beforeBlocker.red).toBe((await capture({lights: pointLight, shadows: false})).red);
    expect(beforeBlocker.shadowTriangleTests).toBeLessThan(blocked.shadowTriangleTests!);
    expect(reportError).not.toHaveBeenCalled();
  } finally {
    renderer.destroy();
    framebuffer.destroy();
    reportError.mockRestore();
    device.destroy();
  }
});
