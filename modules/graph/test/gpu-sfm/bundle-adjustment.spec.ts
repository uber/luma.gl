// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  refineSparseReconstruction,
  refineSparseReconstructionOnGPU,
  type SparseCamera,
  type SparseReconstruction
} from '@luma.gl/graph/gpu-sfm';
import {applyPoseIncrement, projectionJacobian} from '../../src/gpu-sfm/bundle-adjustment';
import {projectMeasurement} from '../../src/gpu-sfm/camera-math';

const anchor: SparseCamera = {
  imageId: '0',
  intrinsics: [450, 400, 320, 240],
  worldToCamera: [1, 0, 0, -1, 0, 1, 0, 0.2, 0, 0, 1, 0]
};

it('matches camera and landmark Jacobians to central finite differences', () => {
  const camera = applyPoseIncrement(anchor, [0.03, 0.07, -0.04, 0.1, -0.05, 0.02]);
  const position = [0.8, -0.5, 4.2];
  const jacobian = projectionJacobian(camera, position);
  for (let component = 0; component < 9; component++) {
    const sample = (delta: number) => {
      const point = position.slice(),
        step = Array(6).fill(0);
      if (component < 6) step[component] = delta;
      else point[component - 6] += delta;
      return projectMeasurement(applyPoseIncrement(camera, step), point);
    };
    const plus = sample(1e-6),
      minus = sample(-1e-6);
    for (let axis = 0; axis < 2; axis++) {
      expect((plus[axis] - minus[axis]) / 2e-6).toBeCloseTo(
        component < 6
          ? jacobian.camera.get(axis, component)
          : jacobian.point.get(axis, component - 6),
        5
      );
    }
  }
});

function makeNoisyScene() {
  const cameras = [0, 1, 2, 3, 4].map(index => ({
    ...anchor,
    imageId: String(index),
    worldToCamera: anchor.worldToCamera.map((v, component) =>
      component === 3 ? v - index * 0.4 : v
    )
  }));
  const points: SparseReconstruction['points'] = Array.from({length: 50}, (_, index) => {
    const position: [number, number, number] = [
      0.4 + Math.sin(index * 0.7),
      Math.cos(index * 1.4),
      3 + (index % 11) * 0.3
    ];
    return {
      position,
      observations: cameras.map(camera => {
        const [x, y] = projectMeasurement(camera, position);
        return {imageId: camera.imageId, pixel: [x, y]};
      })
    };
  });
  const noisy: SparseReconstruction = {
    cameras: cameras.map((camera, index) =>
      index < 2 ? camera : applyPoseIncrement(camera, [0.007, -0.013, 0.01, 0.025, -0.01, 0.02])
    ),
    points: points.map((point, index) => ({
      ...point,
      position: [
        point.position[0] + 0.04 * Math.sin(index),
        point.position[1] - 0.03,
        point.position[2] + 0.09
      ]
    }))
  };
  return noisy;
}
it('reduces multi-view reprojection error while fixing the first pose and baseline', () => {
  const noisy = makeNoisyScene();
  const original = JSON.stringify(noisy);
  const result = refineSparseReconstruction(noisy);
  expect(result.acceptedSteps).toBeGreaterThan(0);
  expect(result.finalCost).toBeLessThan(result.initialCost * 0.0001);
  expect(result.reconstruction.cameras[0]).toEqual(noisy.cameras[0]);
  const center = (camera: SparseCamera) =>
    [0, 1, 2].map(
      axis =>
        -[0, 1, 2].reduce(
          (sum, row) =>
            sum + camera.worldToCamera[4 * row + axis] * camera.worldToCamera[4 * row + 3],
          0
        )
    );
  const origin = center(anchor);
  expect(
    Math.hypot(
      ...center(result.reconstruction.cameras[1]).map((value, index) => value - origin[index])
    )
  ).toBeCloseTo(0.4, 9);
  expect(JSON.stringify(noisy)).toBe(original);
});

it('fits the same camera poses with WebGPU and CPU Jacobians', async () => {
  const device = await getWebGPUTestDevice('core-max');
  if (!device) return;
  const scene = makeNoisyScene();
  const cpu = refineSparseReconstruction(scene, {iterations: 8});
  const gpu = await refineSparseReconstructionOnGPU(device, scene, {iterations: 8});
  expect(gpu.finalCost).toBeLessThan(gpu.initialCost * 0.0001);
  gpu.reconstruction.cameras.forEach((camera, index) =>
    camera.worldToCamera.forEach((component, axis) =>
      expect(component).toBeCloseTo(cpu.reconstruction.cameras[index].worldToCamera[axis], 4)
    )
  );
});
