// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Matrix, SingularValueDecomposition, determinant, solve} from 'ml-matrix';
import type {Device} from '@luma.gl/core/api';
import {matchImagePair, type ImageMatchingOptions} from './match-images';
import type {FeatureMatch, PinholeIntrinsics, SparseReconstruction} from './types';

/** Calibrated image identifier before pose estimation. */
type CameraInput = {imageId: string; intrinsics: PinholeIntrinsics};
/** Two normalized viewing rays with unit Z components. */
type RayPair = [number[], number[]];
/** Compute a Euclidean dot product. */
const dot = (left: number[], right: number[]) =>
  left.reduce((sum, value, index) => sum + value * right[index], 0);
/** Normalize a direction to unit length. */
const unit = (vector: number[]) => vector.map(value => value / Math.hypot(...vector));
/** Build the matrix representing a cross product with the supplied vector. */
function crossMatrix([x, y, z]: number[]) {
  return new Matrix([
    [0, -z, y],
    [z, 0, -x],
    [-y, x, 0]
  ]);
}
/** Apply a three-row matrix to a Cartesian vector. */
function multiply(matrix: Matrix, vector: number[]) {
  return [0, 1, 2].map(row => dot(matrix.getRow(row), vector));
}

/** Fit the linear eight-point constraint on normalized observations. */
function fitEpipolarMatrix(pairs: RayPair[], indices: number[]): Matrix {
  const design = indices.map(index =>
    pairs[index][1].flatMap(y => pairs[index][0].map(x => x * y))
  );
  // The ninth right singular vector is the null-space solution for a minimal eight-point sample.
  if (design.length === 8) design.push(Array(9).fill(0));
  const singular = new SingularValueDecomposition(new Matrix(design), {
    computeLeftSingularVectors: false
  });
  return Matrix.from1DArray(3, 3, singular.rightSingularVectors.getColumn(8));
}

/** Measure signed first-order geometric error in pixels for both calibrated views. */
function sampsonResidual(
  matrix: Matrix,
  [first, second]: RayPair,
  cameras: readonly [CameraInput, CameraInput]
): number {
  const line = multiply(matrix, first);
  const reverseX = second[0] * matrix.get(0, 0) + second[1] * matrix.get(1, 0) + matrix.get(2, 0);
  const reverseY = second[0] * matrix.get(0, 1) + second[1] * matrix.get(1, 1) + matrix.get(2, 1);
  return (
    dot(line, second) /
    Math.hypot(
      line[0] / cameras[1].intrinsics[0],
      line[1] / cameras[1].intrinsics[1],
      reverseX / cameras[0].intrinsics[0],
      reverseY / cameras[0].intrinsics[1]
    )
  );
}

/** Relative rigid transform from the first camera to the second. */
type Pose = {rotation: Matrix; translation: number[]};
/** Intersect viewing rays and reject points with insufficient depth or parallax. */
function triangulate({rotation, translation}: Pose, [first, second]: RayPair) {
  const ray = multiply(rotation, first);
  const firstRaySquaredLength = dot(ray, ray),
    rayDotProduct = dot(ray, second),
    secondRaySquaredLength = dot(second, second);
  const denominator =
    firstRaySquaredLength * secondRaySquaredLength - rayDotProduct * rayDotProduct;
  const firstRayOffset = -dot(ray, translation),
    secondRayOffset = dot(second, translation);
  const firstDepth =
    (firstRayOffset * secondRaySquaredLength + rayDotProduct * secondRayOffset) / denominator;
  const secondDepth =
    (firstRaySquaredLength * secondRayOffset + rayDotProduct * firstRayOffset) / denominator;
  const parallax = denominator / (firstRaySquaredLength * secondRaySquaredLength);
  if (!(firstDepth > 0 && secondDepth > 0 && parallax > 0.000075)) return null;
  // Midpoint of the closest points on the two viewing rays, in the first camera frame.
  const back = multiply(
    rotation.transpose(),
    second.map((value, index) => value * secondDepth - translation[index])
  );
  return first.map((value, index) => (value * firstDepth + back[index]) / 2) as [
    number,
    number,
    number
  ];
}

/** Apply a local rotation and unit-baseline translation update. */
function perturbPose(pose: Pose, step: number[]): Pose {
  const rotationGenerator = crossMatrix(step.slice(0, 3));
  const angle = Math.hypot(...step.slice(0, 3));
  const delta = Matrix.eye(3)
    .add(rotationGenerator.clone().mul(angle ? Math.sin(angle) / angle : 1))
    .add(
      rotationGenerator
        .mmul(rotationGenerator)
        .mul(angle > 1e-6 ? (1 - Math.cos(angle)) / (angle * angle) : 0.5)
    );
  return {
    rotation: delta.mmul(pose.rotation),
    translation: unit(pose.translation.map((value, index) => value + step[index + 3]))
  };
}

/** Refine the constrained pose using damped least squares on signed Sampson residuals. */
function refinePose(
  initial: Pose,
  pairs: RayPair[],
  cameras: readonly [CameraInput, CameraInput]
): Pose {
  function residuals(pose: Pose) {
    const epipolar = crossMatrix(pose.translation).mmul(pose.rotation);
    return pairs.map(pair => sampsonResidual(epipolar, pair, cameras));
  }
  let pose = initial,
    damping = 1e-4;
  for (let iteration = 0; iteration < 20; iteration++) {
    const current = residuals(pose);
    const jacobian = Matrix.zeros(pairs.length, 6);
    for (let component = 0; component < 6; component++) {
      const step = Array(6).fill(0);
      step[component] = 1e-6;
      const shifted = residuals(perturbPose(pose, step));
      jacobian.setColumn(
        component,
        shifted.map((value, index) => (value - current[index]) / 1e-6)
      );
    }
    const transpose = jacobian.transpose();
    const normal = transpose.mmul(jacobian).add(Matrix.eye(6).mul(damping));
    const step = solve(normal, transpose.mmul(Matrix.columnVector(current)).mul(-1)).to1DArray();
    const trial = perturbPose(pose, step);
    const next = residuals(trial);
    if (dot(next, next) < dot(current, current)) {
      pose = trial;
      damping = Math.max(1e-10, damping / 3);
      if (Math.hypot(...step) < 1e-8) break;
    } else damping *= 10;
  }
  return pose;
}

/** Robust calibrated two-view reconstruction. World frame is camera one, camera separation is one. */
export function estimateTwoViewReconstruction(
  cameras: readonly [CameraInput, CameraInput],
  matches: FeatureMatch[],
  pixelTolerance = 1.5
): SparseReconstruction {
  if (
    cameras[0].imageId === cameras[1].imageId ||
    !Number.isFinite(pixelTolerance) ||
    pixelTolerance <= 0 ||
    cameras.some(
      camera =>
        camera.intrinsics.some(value => !Number.isFinite(value)) ||
        camera.intrinsics[0] <= 0 ||
        camera.intrinsics[1] <= 0
    )
  )
    throw new Error('Invalid two-view camera inputs');
  if (matches.length < 12) throw new Error('Insufficient two-view matches');
  if (matches.some(match => match.some(pixel => !pixel.every(Number.isFinite))))
    throw new Error('Invalid feature coordinates');
  const pairs: RayPair[] = matches.map(
    match =>
      match.map(([x, y], index) => {
        const [focalLengthX, focalLengthY, principalX, principalY] = cameras[index].intrinsics;
        return [(x - principalX) / focalLengthX, (y - principalY) / focalLengthY, 1];
      }) as RayPair
  );
  let state = 192837,
    best: number[] = [];
  let bestCost = Infinity;
  for (let attempt = 0; attempt < 600; attempt++) {
    const sample = new Set<number>();
    while (sample.size < 8) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      sample.add(Math.floor((state / 4294967296) * pairs.length));
    }
    const hypothesis = new SingularValueDecomposition(fitEpipolarMatrix(pairs, [...sample]));
    const matrix = hypothesis.leftSingularVectors
      .mmul(Matrix.diag([1, 1, 0]))
      .mmul(hypothesis.rightSingularVectors.transpose());
    const supported: number[] = [];
    let cost = 0;
    for (let index = 0; index < pairs.length; index++) {
      const residual = Math.abs(sampsonResidual(matrix, pairs[index], cameras));
      if (residual <= pixelTolerance) {
        supported.push(index);
        cost += residual * residual;
      }
    }
    if (supported.length > best.length || (supported.length === best.length && cost < bestCost)) {
      best = supported;
      bestCost = cost;
    }
    if (attempt >= 40 && (1 - (best.length / pairs.length) ** 8) ** (attempt + 1) < 0.001) break;
  }
  if (best.length < 12) throw new Error('Insufficient geometrically consistent matches');
  const decomposition = new SingularValueDecomposition(fitEpipolarMatrix(pairs, best));
  const left = decomposition.leftSingularVectors,
    right = decomposition.rightSingularVectors;
  if (determinant(left) < 0)
    left.setColumn(
      2,
      left.getColumn(2).map(x => -x)
    );
  if (determinant(right) < 0)
    right.setColumn(
      2,
      right.getColumn(2).map(x => -x)
    );
  const turn = new Matrix([
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1]
  ]);
  const candidates = [turn, turn.transpose()].flatMap(choice =>
    [1, -1].map(sign => ({
      rotation: left.mmul(choice).mmul(right.transpose()),
      translation: left.getColumn(2).map(x => x * sign)
    }))
  );
  const scored = candidates
    .map(pose => ({pose, count: best.filter(index => triangulate(pose, pairs[index])).length}))
    .sort((first, second) => second.count - first.count);
  let pose = refinePose(
    scored[0].pose,
    best.map(index => pairs[index]),
    cameras
  );
  for (let iteration = 0; iteration < 2; iteration++) {
    const essential = crossMatrix(pose.translation).mmul(pose.rotation);
    const consensus = pairs.flatMap((pair, index) =>
      Math.abs(sampsonResidual(essential, pair, cameras)) <= pixelTolerance ? [index] : []
    );
    if (consensus.length < 12) break;
    best = consensus;
    pose = refinePose(
      pose,
      best.map(index => pairs[index]),
      cameras
    );
  }
  const reversed = {rotation: pose.rotation, translation: pose.translation.map(value => -value)};
  if (
    best.filter(index => triangulate(reversed, pairs[index])).length >
    best.filter(index => triangulate(pose, pairs[index])).length
  )
    pose = reversed;
  const points: SparseReconstruction['points'] = [];
  for (const index of best) {
    const position = triangulate(pose, pairs[index]);
    if (!position) continue;
    const second = multiply(pose.rotation, position).map(
      (value, component) => value + pose.translation[component]
    );
    const acceptable = [position, second].every((projectedPoint, view) => {
      const [focalLengthX, focalLengthY, principalX, principalY] = cameras[view].intrinsics;
      return (
        projectedPoint[2] > 0 &&
        Math.hypot(
          (focalLengthX * projectedPoint[0]) / projectedPoint[2] +
            principalX -
            matches[index][view][0],
          (focalLengthY * projectedPoint[1]) / projectedPoint[2] +
            principalY -
            matches[index][view][1]
        ) <=
          2 * pixelTolerance
      );
    });
    if (acceptable)
      points.push({
        position,
        observations: cameras.map((camera, view) => ({
          imageId: camera.imageId,
          pixel: matches[index][view]
        }))
      });
  }
  if (points.length < 12 || points.length < best.length * 0.5)
    throw new Error(
      `Insufficient positive-depth points with measurable parallax (${points.length}/${best.length}; candidates ${scored.map(x => x.count)})`
    );
  return {
    cameras: [
      {
        imageId: cameras[0].imageId,
        intrinsics: cameras[0].intrinsics,
        worldToCamera: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
      },
      {
        imageId: cameras[1].imageId,
        intrinsics: cameras[1].intrinsics,
        worldToCamera: [0, 1, 2].flatMap(row => [
          ...pose.rotation.getRow(row),
          pose.translation[row]
        ])
      }
    ],
    points
  };
}

/** Extract matches from pixels on WebGPU and estimate a metric-up-to-scale reconstruction on the CPU. */
export async function reconstructImagePair(
  device: Device,
  width: number,
  height: number,
  views: readonly [CameraInput & {gray: Float32Array}, CameraInput & {gray: Float32Array}],
  options?: ImageMatchingOptions
): Promise<SparseReconstruction> {
  const matches = await matchImagePair(
    device,
    width,
    height,
    [views[0].gray, views[1].gray],
    options
  );
  return estimateTwoViewReconstruction(views, matches);
}
