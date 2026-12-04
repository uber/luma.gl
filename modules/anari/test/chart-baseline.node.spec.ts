// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {getRayTracingQualityPreset} from '@luma.gl/anari/api';
import {ANARIDevice} from '@luma.gl/anari/api';
import {NullDevice} from '@luma.gl/core/test-utils';
import {createANARIJSONScene} from '../../../examples/anari/scenes/playground-scene';
import {applyPlaygroundQualityPreset} from '../../../examples/anari/scenes/playground-renderer';
import {getChartLabelPositions} from '../../../examples/anari/scenes/chart-labels';

import {ANARISceneSchema} from '@luma.gl/anari/schemas';
import {expect, it, vi} from 'vitest';
import {
  CHART_BASELINE_DATA,
  makeChartBaseline,
  makeChartMotionScene,
  makeChartMaterialsScene
} from '../../../examples/anari/scenes/chart-baseline';

it('chart baseline preserves data identities and scene inputs across renderers', () => {
  const rasterScene = makeChartBaseline('default');
  const rayScene = makeChartBaseline('raytrace');
  expect(ANARISceneSchema.safeParse(rasterScene).success).toBe(true);
  expect(ANARISceneSchema.safeParse(rayScene).success).toBe(true);
  const {renderer: rasterRenderer, ...rasterInputs} = rasterScene;
  const {renderer: rayRenderer, ...rayInputs} = rayScene;
  expect(rayInputs).toEqual(rasterInputs);
  expect(rasterRenderer?.exposure).toBe(rayRenderer?.exposure);
  expect(rayRenderer?.adaptiveResolution).toBe(false);
  expect(rayRenderer?.resolutionScale).toBe(1);
  expect(rayRenderer?.temporalReprojection).toBe(false);
  expect(rayRenderer?.progressive).toBe(true);

  const instances = rayScene.instances || [];
  expect(new Set(instances.map(instance => instance['@@id'])).size).toBe(instances.length);
  for (const datum of CHART_BASELINE_DATA) {
    const bar = instances.find(instance => instance['@@id'] === `bar-${datum.identifier}`);
    expect(bar?.position?.[1]).toBe(datum.value / 2);
    expect(bar?.scale?.[1]).toBe(datum.value);
    expect(instances.some(instance => instance['@@id'] === `point-${datum.identifier}`)).toBe(true);
    expect(instances.some(instance => instance['@@id'] === `column-${datum.identifier}`)).toBe(
      true
    );
  }
});

it('quality presets are valid ray settings and keep sampling seeds independent', () => {
  for (const preset of ['interactive', 'still'] as const) {
    const scene = makeChartBaseline('raytrace');
    scene.renderer = {
      ...scene.renderer!,
      ...getRayTracingQualityPreset(preset),
      samplingSeed: 0xffffffff
    };
    expect(ANARISceneSchema.safeParse(scene).success).toBe(true);
    expect(scene.renderer.samplingSeed).toBe(0xffffffff);
    expect(scene.renderer.adaptiveResolution).toBe(preset === 'interactive');
    expect(scene.renderer.temporalReprojection).toBe(preset === 'interactive');
  }
  for (const seed of [-1, 1.5, 0x100000000]) {
    const scene = makeChartBaseline('raytrace');
    scene.renderer!.samplingSeed = seed;
    expect(ANARISceneSchema.safeParse(scene).success).toBe(false);
  }
});

it('animated chart labels follow retained placements with projected WebGPU depth', () => {
  const device = new ANARIDevice(new NullDevice({}));
  const description = makeChartMotionScene();
  expect(ANARISceneSchema.safeParse(description).success).toBe(true);
  const scene = createANARIJSONScene(device, description);
  try {
    scene.update(0);
    const initial = getChartLabelPositions(scene, 640, 480);
    const identities = Array.from(scene.instanceIdentifiers.values());
    scene.update(1);
    const moved = getChartLabelPositions(scene, 640, 480);
    expect(Array.from(moved)).not.toEqual(Array.from(initial));
    expect(Array.from(scene.instanceIdentifiers.values())).toEqual(identities);
    expect(initial).toHaveLength(24);
    for (let index = 0; index < 6; index++) {
      expect(initial[index * 4 + 3]).toBeGreaterThan(0);
      const depth = initial[index * 4 + 2] / initial[index * 4 + 3];
      expect(depth).toBeGreaterThan(0);
      expect(depth).toBeLessThan(1);
    }
  } finally {
    scene.destroy();
    device.destroy();
  }
});

it('quality changes retain the inspected camera, world and placement identities', () => {
  const device = new ANARIDevice(new NullDevice({}));
  const scene = createANARIJSONScene(device, makeChartMotionScene());
  try {
    const camera = scene.frame.getParameter('camera')!;
    camera.setParameter('position', [2, 3, 4]).commitParameters();
    const world = scene.frame.getParameter('world');
    const identities = Array.from(scene.instanceIdentifiers);
    const renderer = scene.frame.getParameter('renderer')!;
    renderer.setParameters({samplingSeed: 17, exposure: 2}).commitParameters();
    for (const preset of ['interactive', 'still'] as const) {
      applyPlaygroundQualityPreset(device, scene.frame, preset);
      expect(scene.frame.getParameter('camera')).toBe(camera);
      expect(camera.getParameter('position')).toEqual([2, 3, 4]);
      expect(scene.frame.getParameter('world')).toBe(world);
      expect(Array.from(scene.instanceIdentifiers)).toEqual(identities);
      expect(scene.frame.getParameter('renderer')).toBe(renderer);
      expect(renderer.getParameter('samplingSeed')).toBe(17);
      expect(renderer.getParameter('exposure')).toBe(2);
    }
    scene.frame
      .setParameter('renderer', device.newRenderer('default', {exposure: 3}))
      .commitParameters();
    const cleanup = vi.spyOn(device, 'destroyFrame');
    applyPlaygroundQualityPreset(device, scene.frame, 'still');
    expect(cleanup).toHaveBeenCalledWith(scene.frame);
    cleanup.mockRestore();
    expect(scene.frame.getParameter('camera')).toBe(camera);
    expect(scene.frame.getParameter('world')).toBe(world);
    expect(scene.frame.getParameter('renderer')?.getParameter('exposure')).toBe(3);
  } finally {
    scene.destroy();
    device.destroy();
  }
});

it('material acceptance scene preserves data and offers a monotonic roughness sweep', () => {
  const baseline = makeChartBaseline('raytrace');
  const materials = makeChartMaterialsScene();
  expect(ANARISceneSchema.safeParse(materials).success).toBe(true);
  expect(materials.camera).toEqual(baseline.camera);
  expect(materials.instances?.map(instance => instance['@@id'])).toEqual(
    baseline.instances?.map(instance => instance['@@id'])
  );
  expect(materials.renderer?.transportMode).toBe('pbr');
  expect(materials.renderer?.maxBounces).toBe(3);
  expect(
    CHART_BASELINE_DATA.map(datum => materials.materials?.[`column-${datum.identifier}`]?.roughness)
  ).toEqual([0.04, 0.12, 0.25, 0.45, 0.7, 1]);
  for (const datum of CHART_BASELINE_DATA) {
    const identifier = `column-${datum.identifier}`;
    expect(materials.instances?.find(instance => instance['@@id'] === identifier)?.surface).toBe(
      identifier
    );
    expect(materials.surfaces?.[identifier]?.material).toBe(identifier);
    expect(materials.materials?.[identifier]?.metallic).toBe(1);
  }
});
