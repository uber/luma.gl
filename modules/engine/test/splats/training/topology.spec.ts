// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {adaptSplatTopology} from '../../../src/splats/training/splat-topology';
import {trainSplatScene} from '@luma.gl/engine/splats/training';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';

it('compacts surviving Adam histories and splits along the rotated major axis within capacity', () => {
  const parameters = new Float32Array(3 * 14);
  const moments = Float32Array.from({length: 3 * 28}, (_, index) => index + 1);
  const surviving = moments.slice(28, 56);
  const rotation = Math.sqrt(0.5);
  for (let index = 0; index < 3; index++)
    parameters.set(
      [index, 0, 4, 2, 1, 1, rotation, 0, 0, rotation, index === 1 ? 0.6 : 0.01, 1, 0, 0],
      index * 14
    );
  const options = {initialSplats: 3, interval: 1, pruneOpacity: 0.1, splitGradient: 0};
  const update = adaptSplatTopology(parameters, moments, 3, options);
  expect(update).toMatchObject({activeCount: 2, pruned: 2, split: 1});
  expect(parameters[0]).toBeCloseTo(1);
  expect(parameters[1]).toBeCloseTo(-1);
  expect(parameters[14]).toBeCloseTo(1);
  expect(parameters[15]).toBeCloseTo(1);
  expect(1 - (1 - parameters[10]) * (1 - parameters[24])).toBeCloseTo(0.6);
  expect(moments.slice(0, 28)).toEqual(surviving);
  expect(moments.slice(28, 56)).toEqual(surviving);
  expect(adaptSplatTopology(parameters, moments, 2, options).activeCount).toBe(3);
  expect(adaptSplatTopology(parameters, moments, 3, options).split).toBe(0);
});

it('keeps one seed when all opacities fall below the pruning threshold', () => {
  const parameters = new Float32Array(28);
  parameters[10] = 0.02;
  parameters[24] = 0.05;
  const result = adaptSplatTopology(parameters, new Float32Array(56), 2, {
    initialSplats: 2,
    interval: 1,
    pruneOpacity: 1,
    splitGradient: 0
  });
  expect(result.activeCount).toBe(1);
  expect(result.split).toBe(0);
  expect(parameters[10]).toBeCloseTo(0.05);
});

it('trains with spare rows, empty tiles and an exhausted population budget', async () => {
  const device = await getWebGPUTestDevice('core-max');
  if (!device) return;
  const camera = {
    imageId: 'one',
    intrinsics: [12, 12, 2, 2] as const,
    worldToCamera: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
  };
  const reconstruction = {
    cameras: [camera],
    points: [
      {
        position: [0, 0, 4] as [number, number, number],
        observations: [{imageId: 'one', pixel: [2, 2] as [number, number]}]
      }
    ]
  };
  const photos = [
    {imageId: 'one', width: 32, height: 16, rgba: new Float32Array(32 * 16 * 4).fill(0.3)}
  ];
  const result = await trainSplatScene(device, reconstruction, photos, {
    iterations: 5,
    maxSplats: 3,
    adaptation: {initialSplats: 1, interval: 1, pruneOpacity: 0, splitGradient: 0}
  });
  expect(result.splats.positions).toHaveLength(9);
  expect(result.splitCount).toBe(2);
  expect(result.prunedCount).toBe(0);
  expect(Number.isFinite(result.finalMeanSquaredError.one)).toBe(true);
});
