// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {load} from '@loaders.gl/core';
import {COLMAPSource} from '@loaders.gl/scene/colmap/source';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  estimateTwoViewReconstruction,
  matchImagePair,
  type SparseCamera
} from '@luma.gl/graph/gpu-sfm';
import {loadCOLMAPTrainingInputs} from '@luma.gl/engine/splat-training/colmap';
import {it, expect} from 'vitest';

/** External capture URLs and ordered image IDs supplied by the benchmark operator. */
type CaptureOptions = {
  camerasUrl: string;
  imageBaseUrl: string;
  imageIds: [number, number];
  width: number;
  height: number;
};
const configuration = import.meta.env.VITE_SFM_CAPTURE;

/** Reference relative pose, mapping first camera coordinates into second camera coordinates. */
function relativePose(first: number[], second: number[]) {
  const rotation = [0, 1, 2].flatMap(row =>
    [0, 1, 2].map(column =>
      [0, 1, 2].reduce((sum, axis) => sum + second[row * 4 + axis] * first[column * 4 + axis], 0)
    )
  );
  const translation = [0, 1, 2].map(
    row =>
      second[row * 4 + 3] -
      [0, 1, 2].reduce((sum, column) => sum + rotation[row * 3 + column] * first[column * 4 + 3], 0)
  );
  return {rotation, translation};
}

/** Convert a cosine to degrees, allowing roundoff at the domain boundaries. */
function angle(cosine: number) {
  return (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
}

/** Reproject a landmark into the registered camera's input raster. */
function project(camera: SparseCamera, point: number[]) {
  const coordinates = [0, 1, 2].map(row =>
    point.reduce(
      (sum, value, column) => sum + camera.worldToCamera[row * 4 + column] * value,
      camera.worldToCamera[row * 4 + 3]
    )
  );
  return [
    (camera.intrinsics[0] * coordinates[0]) / coordinates[2] + camera.intrinsics[2],
    (camera.intrinsics[1] * coordinates[1]) / coordinates[2] + camera.intrinsics[3]
  ];
}

it.skipIf(!configuration)(
  'evaluates two-view SfM on an external calibrated capture',
  async ({annotate}) => {
    const options: CaptureOptions = JSON.parse(configuration);
    const source = await COLMAPSource.open(
      options.camerasUrl,
      {imageBaseUrl: options.imageBaseUrl},
      {load}
    );
    const {photos, reconstruction: reference} = await loadCOLMAPTrainingInputs(source, options);
    const device = await getWebGPUTestDevice('core');
    if (!device) throw new Error('WebGPU required');
    const grayscale = photos.map(photo =>
      Float32Array.from({length: photo.width * photo.height}, (_, index) => {
        // The baseline descriptors use display-referred luma for corner detection.
        const srgb = (value: number) =>
          value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
        return (
          0.299 * srgb(photo.rgba[4 * index]) +
          0.587 * srgb(photo.rgba[4 * index + 1]) +
          0.114 * srgb(photo.rgba[4 * index + 2])
        );
      })
    );
    const calibrations = reference.cameras.map(({imageId, intrinsics}) => ({imageId, intrinsics}));
    const started = performance.now();
    const matches = await matchImagePair(device, options.width, options.height, [
      grayscale[0],
      grayscale[1]
    ]);
    const matched = performance.now();
    const estimate = estimateTwoViewReconstruction([calibrations[0], calibrations[1]], matches);
    const solved = performance.now();
    const expected = relativePose(
      reference.cameras[0].worldToCamera,
      reference.cameras[1].worldToCamera
    );
    const actual = relativePose(
      estimate.cameras[0].worldToCamera,
      estimate.cameras[1].worldToCamera
    );
    const dot = (first: number[], second: number[]) =>
      first.reduce((sum, value, index) => sum + value * second[index], 0);
    const cameras = new Map(estimate.cameras.map(camera => [camera.imageId, camera]));
    const residuals = estimate.points
      .flatMap(point =>
        point.observations.map(observation => {
          const pixel = project(cameras.get(observation.imageId)!, point.position);
          return Math.hypot(pixel[0] - observation.pixel[0], pixel[1] - observation.pixel[1]);
        })
      )
      .sort((a, b) => a - b);
    const result = {
      imageIds: options.imageIds,
      width: options.width,
      height: options.height,
      mutualMatches: matches.length,
      landmarks: estimate.points.length,
      rotationErrorDegrees: angle((dot(expected.rotation, actual.rotation) - 1) / 2),
      translationDirectionErrorDegrees: angle(
        dot(expected.translation, actual.translation) /
          (Math.hypot(...expected.translation) * Math.hypot(...actual.translation))
      ),
      medianReprojectionPixels: residuals[Math.floor(residuals.length / 2)],
      matchingElapsedMs: matched - started,
      solveElapsedMs: solved - matched
    };
    await annotate(JSON.stringify(result));
    expect(
      Object.values(result)
        .filter(value => typeof value === 'number')
        .every(Number.isFinite)
    ).toBe(true);
    expect(() =>
      estimateTwoViewReconstruction(
        [calibrations[0], {...calibrations[0], imageId: 'same-view'}],
        matches.map(([first]) => [first, first]),
        1
      )
    ).toThrow();
  },
  120000
);
