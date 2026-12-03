// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraphExecutionBudgetController} from '@luma.gl/graph/gpu-graph/diagnostics';
import {trainSplatScene} from '@luma.gl/engine/splats/training';
import {trainingViews} from '../../../src/splats/training/training-order';

it('visits each training view once per seeded epoch', () => {
  const ids = ['first', 'second', 'third', 'fourth'];
  const sample = (seed: number) => {
    const views = trainingViews(ids, seed);
    return Array.from({length: 12}, () => views.next().value);
  };
  const order = sample(23);
  expect(order).toEqual(sample(23));
  expect(order).not.toEqual(sample(78));
  for (let start = 0; start < 12; start += 4)
    expect(new Set(order.slice(start, start + 4))).toEqual(new Set(ids));
  expect(ids).toEqual(['first', 'second', 'third', 'fourth']);
});

it('keeps evaluation pixels out of initialization and updates, and freezes parameter groups', async () => {
  const device = await getWebGPUTestDevice('core-max');
  if (!device) throw new Error('WebGPU required');
  const images = ['left', 'right', 'held'];
  const cameras = images.map((imageId, index) => ({
    imageId,
    intrinsics: [8, 8, 4, 4] as const,
    worldToCamera: [1, 0, 0, 0.1 * index, 0, 1, 0, 0, 0, 0, 1, 0]
  }));
  const reconstruction = {
    cameras,
    points: [
      {
        position: [0, 0, 4] as [number, number, number],
        observations: images.map(imageId => ({imageId, pixel: [4, 4] as [number, number]}))
      }
    ]
  };
  const photos = images.map((imageId, index) => ({
    imageId,
    width: 8,
    height: 8,
    rgba: new Float32Array(8 * 8 * 4).fill(0.2 + 0.2 * index)
  }));
  const options = {
    iterations: 6,
    trainingImageIds: images.slice(0, 2),
    seed: 73,
    learningRates: {position: 0, scale: 0, rotation: 0},
    profile: true
  };
  const first = await trainSplatScene(device, reconstruction, photos, options);
  const completedIterations: number[] = [];
  const split = await trainSplatScene(device, reconstruction, photos, {
    ...options,
    executionBudgetController: new GPUCommandGraphExecutionBudgetController({
      initialBudget: {maximumInvocationCount: 64, maximumNodeCount: 1},
      maximumScale: 1
    }),
    onIteration(iteration) {
      completedIterations.push(iteration);
    }
  });
  expect(split.splats).toEqual(first.splats);
  expect(split.finalMeanSquaredError).toEqual(first.finalMeanSquaredError);
  expect(split.measuredSubmissions).toBeGreaterThan(2 * (options.iterations + 2 * photos.length));
  expect(split.peakQueueMilliseconds).toBeGreaterThan(0);
  expect(completedIterations).toEqual([1, 2, 3, 4, 5, 6]);
  const initial = await trainSplatScene(device, reconstruction, photos, {
    ...options,
    iterations: 0
  });
  expect(first.splats.colors).not.toEqual(initial.splats.colors);
  expect(first.splats.opacities).not.toEqual(initial.splats.opacities);
  const slowColor = await trainSplatScene(device, reconstruction, photos, {
    ...options,
    iterations: 1,
    learningRates: {...options.learningRates, color: 0.001, opacity: 0}
  });
  const fastColor = await trainSplatScene(device, reconstruction, photos, {
    ...options,
    iterations: 1,
    learningRates: {...options.learningRates, color: 0.01, opacity: 0}
  });
  expect(slowColor.splats.opacities).toEqual(initial.splats.opacities);
  expect(Math.abs(fastColor.splats.colors[0] - initial.splats.colors[0])).toBeCloseTo(
    10 * Math.abs(slowColor.splats.colors[0] - initial.splats.colors[0]),
    5
  );
  expect(fastColor.splats.colors).not.toEqual(slowColor.splats.colors);
  const opacityOnly = await trainSplatScene(device, reconstruction, photos, {
    ...options,
    learningRates: {...options.learningRates, color: 0, opacity: 0.01}
  });
  expect(opacityOnly.splats.colors).toEqual(initial.splats.colors);
  expect(opacityOnly.splats.opacities).not.toEqual(initial.splats.opacities);
  photos[2].rgba.fill(0);
  const second = await trainSplatScene(device, reconstruction, photos, options);
  expect(first.splats).toEqual(second.splats);
  expect(Array.from(first.splats.positions)).toEqual([0, 0, 4]);
  expect(Array.from(first.splats.scales)).toEqual([0.75, 0.75, 0.75]);
  expect(Object.keys(first.heldOutPSNR)).toEqual(['held']);
  expect(first.heldOutPSNR.held).toBeCloseTo(-10 * Math.log10(first.finalMeanSquaredError.held));
  expect(first.heldOutPSNR.held).not.toBe(second.heldOutPSNR.held);
  expect(first.peakBufferBytes).toBeGreaterThan(first.peakPairScratchBytes);
  if (device.features.has('timestamp-query'))
    expect(Object.keys(first.trainingGpuMilliseconds)).toContain('adam-update');
});
