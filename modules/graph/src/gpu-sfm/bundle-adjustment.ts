// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Matrix, inverse, solve} from 'ml-matrix';
import type {SparseCamera, SparseReconstruction} from './types';
import {projectMeasurement} from './camera-math';

/** Local calibrated bundle adjustment settings. Intrinsics stay fixed. */
export type BundleAdjustmentOptions = {
  /** Maximum number of damped Gauss–Newton trials. */
  iterations?: number;
  /** Pixel radius where the robust Huber loss becomes linear. */
  huberPixels?: number;
};

/** Camera and landmark derivatives of perspective projection under a left pose increment. */
export function projectionJacobian(camera: SparseCamera, position: number[]) {
  const [pixelX, pixelY, depth] = projectMeasurement(camera, position);
  const [focalX, focalY, principalX, principalY] = camera.intrinsics;
  const x = (pixelX - principalX) / focalX,
    y = (pixelY - principalY) / focalY;
  const translation = [
    [focalX / depth, 0, (-focalX * x) / depth],
    [0, focalY / depth, (-focalY * y) / depth]
  ];
  const rotation = [
    [-focalX * x * y, focalX * (1 + x * x), -focalX * y],
    [-focalY * (1 + y * y), focalY * x * y, focalY * x]
  ];
  return {
    pixel: [pixelX, pixelY],
    depth,
    camera: new Matrix(rotation.map((row, axis) => [...row, ...translation[axis]])),
    point: new Matrix(
      translation.map(row =>
        [0, 1, 2].map(column =>
          row.reduce((sum, value, axis) => sum + value * camera.worldToCamera[4 * axis + column], 0)
        )
      )
    )
  };
}

/** Left-compose one Rodrigues rotation and translation increment. */
export function applyPoseIncrement(camera: SparseCamera, step: number[]): SparseCamera {
  const [x, y, z] = step;
  const skew = new Matrix([
    [0, -z, y],
    [z, 0, -x],
    [-y, x, 0]
  ]);
  const angle = Math.hypot(x, y, z);
  const rotation = Matrix.eye(3)
    .add(skew.clone().mul(angle > 1e-8 ? Math.sin(angle) / angle : 1))
    .add(skew.mmul(skew).mul(angle > 1e-6 ? (1 - Math.cos(angle)) / (angle * angle) : 0.5));
  const pose = rotation.mmul(Matrix.from1DArray(3, 4, camera.worldToCamera));
  for (let row = 0; row < 3; row++) pose.set(row, 3, pose.get(row, 3) + step[3 + row]);
  return {...camera, worldToCamera: pose.to1DArray()};
}

/** World-space camera center under a rigid world-to-camera transform. */
function cameraCenter(camera: SparseCamera): number[] {
  const pose = camera.worldToCamera;
  return [0, 1, 2].map(
    axis => -[0, 1, 2].reduce((sum, row) => sum + pose[4 * row + axis] * pose[4 * row + 3], 0)
  );
}

/** Sum robust pixel losses over the same observations for every trial. */
function reprojectionCost(
  scene: SparseReconstruction,
  indices: Map<string, number>,
  radius: number
): number {
  let sum = 0;
  for (const point of scene.points)
    for (const observation of point.observations) {
      const camera = scene.cameras[indices.get(observation.imageId)!];
      const [x, y, depth] = projectMeasurement(camera, point.position);
      if (!(depth > 0)) return Infinity;
      const distance = Math.hypot(x - observation.pixel[0], y - observation.pixel[1]);
      sum += distance <= radius ? 0.5 * distance * distance : radius * (distance - 0.5 * radius);
    }
  return sum;
}

/** Add a small matrix block into a dense local-camera Schur system. */
function addBlock(destination: Matrix, row: number, column: number, block: Matrix, sign = 1) {
  for (let i = 0; i < block.rows; i++)
    for (let j = 0; j < block.columns; j++) {
      destination.set(
        row + i,
        column + j,
        destination.get(row + i, column + j) + sign * block.get(i, j)
      );
    }
}

/** Refine calibrated cameras and landmarks jointly, fixing the first pose and initial seed baseline. */
export function refineSparseReconstruction(
  input: SparseReconstruction,
  options: BundleAdjustmentOptions = {}
) {
  const solver = solveBundleAdjustment(input, options);
  let result = solver.next();
  while (!result.done) result = solver.next(undefined);
  return result.value;
}

/** Solver protocol shared by the double-precision reference and WebGPU projection backend. */
export function* solveBundleAdjustment(
  input: SparseReconstruction,
  options: BundleAdjustmentOptions
): Generator<
  SparseReconstruction,
  {
    reconstruction: SparseReconstruction;
    initialCost: number;
    finalCost: number;
    acceptedSteps: number;
  },
  Float32Array | undefined
> {
  const {iterations = 12, huberPixels = 2} = options;
  if (
    !Number.isSafeInteger(iterations) ||
    iterations < 0 ||
    !Number.isFinite(huberPixels) ||
    huberPixels <= 0 ||
    input.cameras.length < 2
  )
    throw new Error('Invalid bundle adjustment options');
  const indices = new Map(input.cameras.map((camera, index) => [camera.imageId, index]));
  if (
    indices.size !== input.cameras.length ||
    input.points.some(
      point =>
        point.observations.length < 2 || point.observations.some(o => !indices.has(o.imageId))
    )
  )
    throw new Error('Invalid bundle observations');
  const anchor = cameraCenter(input.cameras[0]);
  const baseline = (camera: SparseCamera) =>
    Math.hypot(...cameraCenter(camera).map((value, index) => value - anchor[index]));
  const initialBaseline = baseline(input.cameras[1]);
  if (!(initialBaseline > 0)) throw new Error('Bundle adjustment needs a nonzero seed baseline');
  let reconstruction = input;
  const initialCost = reprojectionCost(input, indices, huberPixels);
  if (!Number.isFinite(initialCost)) throw new Error('Invalid initial projections');
  let cost = initialCost,
    damping = 1e-3,
    acceptedSteps = 0;
  const dimensions = 6 * (input.cameras.length - 1);
  for (let iteration = 0; iteration < iterations; iteration++) {
    const system = Matrix.eye(dimensions).mul(damping),
      rhs = Matrix.zeros(dimensions, 1);
    const packed = yield reconstruction;
    let measurementIndex = 0;
    const blocks = reconstruction.points.map(point => {
      const pointSystem = Matrix.eye(3).mul(damping),
        pointRhs = Matrix.zeros(3, 1),
        crosses = new Map<number, Matrix>();
      for (const observation of point.observations) {
        const index = indices.get(observation.imageId)!;
        const offsetInBuffer = 20 * measurementIndex++;
        const jacobian = packed
          ? {
              pixel: [packed[offsetInBuffer], packed[offsetInBuffer + 1]],
              camera: Matrix.from1DArray(
                2,
                6,
                Array.from(packed.subarray(offsetInBuffer + 2, offsetInBuffer + 14))
              ),
              point: Matrix.from1DArray(
                2,
                3,
                Array.from(packed.subarray(offsetInBuffer + 14, offsetInBuffer + 20))
              )
            }
          : projectionJacobian(reconstruction.cameras[index], point.position);
        const residual = Matrix.columnVector(
          observation.pixel.map((actual, axis) => actual - jacobian.pixel[axis])
        );
        const weight = Math.min(1, huberPixels / (Math.hypot(...residual.to1DArray()) || 1));
        const pointTranspose = jacobian.point.transpose().mul(weight);
        pointSystem.add(pointTranspose.mmul(jacobian.point));
        pointRhs.add(pointTranspose.mmul(residual));
        if (index === 0) continue;
        const offset = 6 * (index - 1);
        const cameraTranspose = jacobian.camera.transpose().mul(weight);
        addBlock(system, offset, offset, cameraTranspose.mmul(jacobian.camera));
        addBlock(rhs, offset, 0, cameraTranspose.mmul(residual));
        const cross = cameraTranspose.mmul(jacobian.point);
        if (crosses.has(offset)) crosses.get(offset)!.add(cross);
        else crosses.set(offset, cross);
      }
      const pointInverse = inverse(pointSystem);
      for (const [firstOffset, first] of crosses) {
        const product = first.mmul(pointInverse);
        addBlock(rhs, firstOffset, 0, product.mmul(pointRhs), -1);
        for (const [secondOffset, second] of crosses)
          addBlock(system, firstOffset, secondOffset, product.mmul(second.transpose()), -1);
      }
      return {pointInverse, pointRhs, crosses};
    });
    const step = solve(system, rhs);
    const cameras = reconstruction.cameras.map((camera, index) =>
      index === 0
        ? camera
        : applyPoseIncrement(
            camera,
            step.subMatrix(6 * (index - 1), 6 * index - 1, 0, 0).to1DArray()
          )
    );
    const scale = initialBaseline / baseline(cameras[1]);
    if (!Number.isFinite(scale)) {
      damping *= 10;
      continue;
    }
    // Scale about the fixed first center; this similarity leaves every projected pixel unchanged.
    for (const camera of cameras.slice(1)) {
      const pose = camera.worldToCamera;
      for (let row = 0; row < 3; row++)
        pose[4 * row + 3] =
          scale * pose[4 * row + 3] +
          (scale - 1) * anchor.reduce((sum, v, i) => sum + pose[4 * row + i] * v, 0);
    }
    const points = reconstruction.points.map((point, index) => {
      const {pointInverse, pointRhs, crosses} = blocks[index];
      for (const [offset, cross] of crosses)
        pointRhs.sub(cross.transpose().mmul(step.subMatrix(offset, offset + 5, 0, 0)));
      const delta = pointInverse.mmul(pointRhs).to1DArray();
      const position = point.position.map(
        (v, i) => anchor[i] + scale * (v + delta[i] - anchor[i])
      ) as [number, number, number];
      return {...point, position};
    });
    const trial = {cameras, points};
    const trialCost = reprojectionCost(trial, indices, huberPixels);
    if (trialCost < cost) {
      const improvement = cost - trialCost;
      reconstruction = trial;
      cost = trialCost;
      acceptedSteps++;
      damping = Math.max(damping / 3, 1e-10);
      if (improvement < 1e-10 * (1 + cost)) break;
    } else damping *= 10;
  }
  return {reconstruction, initialCost, finalCost: cost, acceptedSteps};
}
