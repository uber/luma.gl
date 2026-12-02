// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Matrix, SingularValueDecomposition, determinant} from 'ml-matrix';
import type {ImageLocation, PinholeIntrinsics, SparseCamera} from './types';

/** Point and its measured image location for calibrated pose fitting. */
export type PoseMeasurement = {position: number[]; pixel: ImageLocation};

/** Project a world point through a row-major camera, returning its camera-space depth. */
export function projectMeasurement(
  camera: SparseCamera,
  position: number[]
): [number, number, number] {
  const pose = camera.worldToCamera;
  const horizontal =
    pose[0] * position[0] + pose[1] * position[1] + pose[2] * position[2] + pose[3];
  const vertical = pose[4] * position[0] + pose[5] * position[1] + pose[6] * position[2] + pose[7];
  const depth = pose[8] * position[0] + pose[9] * position[1] + pose[10] * position[2] + pose[11];
  return [
    (camera.intrinsics[0] * horizontal) / depth + camera.intrinsics[2],
    (camera.intrinsics[1] * vertical) / depth + camera.intrinsics[3],
    depth
  ];
}

/** Squared reprojection error in pixels with positive-depth enforcement. */
export function measurementError(camera: SparseCamera, measurement: PoseMeasurement): number {
  const [x, y, depth] = projectMeasurement(camera, measurement.position);
  return depth > 0 ? (x - measurement.pixel[0]) ** 2 + (y - measurement.pixel[1]) ** 2 : Infinity;
}

/** Normalized DLT followed by projection to the closest rotation. Requires noncoplanar support. */
function fitPose(intrinsics: PinholeIntrinsics, measurements: PoseMeasurement[]): number[] | null {
  const center = [0, 1, 2].map(
    axis => measurements.reduce((sum, m) => sum + m.position[axis], 0) / measurements.length
  );
  const radius = Math.sqrt(
    measurements.reduce(
      (sum, m) => sum + m.position.reduce((s, v, i) => s + (v - center[i]) ** 2, 0),
      0
    ) / measurements.length
  );
  if (!(radius > 0)) return null;
  const design = measurements.flatMap(({position, pixel}) => {
    const world = [...position.map((v, i) => (v - center[i]) / radius), 1],
      zero = [0, 0, 0, 0];
    const x = (pixel[0] - intrinsics[2]) / intrinsics[0],
      y = (pixel[1] - intrinsics[3]) / intrinsics[1];
    return [
      [...world, ...zero, ...world.map(v => -x * v)],
      [...zero, ...world, ...world.map(v => -y * v)]
    ];
  });
  const decomposition = new SingularValueDecomposition(new Matrix(design), {
    computeLeftSingularVectors: false
  });
  if (decomposition.diagonal[10] < decomposition.diagonal[0] * 1e-10) return null;
  const coefficients = decomposition.rightSingularVectors.getColumn(11);
  const raw = new Matrix([0, 1, 2].map(row => coefficients.slice(4 * row, 4 * row + 3)));
  const sign = Math.sign(determinant(raw));
  if (!sign) return null;
  raw.mul(sign);
  const polar = new SingularValueDecomposition(raw);
  const scale = polar.diagonal.reduce((a, b) => a + b) / 3;
  const rotation = polar.leftSingularVectors.mmul(polar.rightSingularVectors.transpose());
  return [0, 1, 2].flatMap(row => [
    ...rotation.getRow(row),
    (radius * sign * coefficients[4 * row + 3]) / scale -
      rotation.getRow(row).reduce((sum, v, i) => sum + v * center[i], 0)
  ]);
}

/** Deterministic six-point RANSAC for registering a camera against existing 3D landmarks. */
export function estimateRegisteredCamera(
  input: Pick<SparseCamera, 'imageId' | 'intrinsics'>,
  measurements: PoseMeasurement[],
  pixelTolerance: number
): SparseCamera | null {
  if (measurements.length < 6) return null;
  let state = 7543211,
    best: PoseMeasurement[] = [],
    cost = Infinity;
  let bestCamera: SparseCamera | null = null;
  for (let attempt = 0; attempt < 256; attempt++) {
    const sample = new Set<number>();
    while (sample.size < 6) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      sample.add(Math.floor((state / 4294967296) * measurements.length));
    }
    const pose = fitPose(
      input.intrinsics,
      [...sample].map(index => measurements[index])
    );
    if (!pose) continue;
    const camera = {imageId: input.imageId, intrinsics: input.intrinsics, worldToCamera: pose};
    const support: PoseMeasurement[] = [];
    let total = 0;
    for (const measurement of measurements) {
      const error = measurementError(camera, measurement);
      if (error <= pixelTolerance ** 2) {
        support.push(measurement);
        total += error;
      }
    }
    if (support.length > best.length || (support.length === best.length && total < cost)) {
      best = support;
      cost = total;
      bestCamera = camera;
    }
    if (best.length === measurements.length) break;
  }
  if (!bestCamera || best.length < 6) return null;
  const pose = fitPose(input.intrinsics, best);
  if (!pose) return bestCamera;
  const refined = {imageId: input.imageId, intrinsics: input.intrinsics, worldToCamera: pose};
  const inliers = measurements.filter(m => measurementError(refined, m) <= pixelTolerance ** 2);
  return inliers.length > best.length ||
    (inliers.length === best.length &&
      inliers.reduce((sum, m) => sum + measurementError(refined, m), 0) < cost)
    ? refined
    : bestCamera;
}

/** Triangulate from registered rays using normalized linear projection equations. */
export function triangulateMeasurements(
  views: {camera: SparseCamera; pixel: ImageLocation}[]
): [number, number, number] | null {
  const rows: number[][] = [],
    right: number[] = [];
  for (const {camera, pixel} of views) {
    const pose = camera.worldToCamera;
    for (const axis of [0, 1]) {
      const normalized = (pixel[axis] - camera.intrinsics[axis + 2]) / camera.intrinsics[axis];
      rows.push([0, 1, 2].map(column => pose[4 * axis + column] - normalized * pose[8 + column]));
      right.push(normalized * pose[11] - pose[4 * axis + 3]);
    }
  }
  const design = new Matrix(rows);
  const decomposition = new SingularValueDecomposition(design);
  if (decomposition.diagonal[2] < decomposition.diagonal[0] * 0.001) return null;
  const position = decomposition.solve(Matrix.columnVector(right)).to1DArray();
  return [position[0], position[1], position[2]];
}
