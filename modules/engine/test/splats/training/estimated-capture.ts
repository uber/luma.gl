// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';
import {
  reconstructImagePair,
  type SparseCamera,
  type SparseReconstruction
} from '@luma.gl/graph/gpu-sfm';
import {loadCOLMAPTrainingInputs} from '@luma.gl/engine/splats/training/colmap';

/** Express a reference camera in the first camera frame, with translations in estimated baseline units. */
function relativePose(first: SparseCamera, second: SparseCamera, baseline: number) {
  const rotation = [0, 1, 2].map(row =>
    [0, 1, 2].map(column =>
      [0, 1, 2].reduce(
        (sum, axis) =>
          sum + second.worldToCamera[4 * row + axis] * first.worldToCamera[4 * column + axis],
        0
      )
    )
  );
  return rotation.flatMap((row, index) => [
    ...row,
    (second.worldToCamera[4 * index + 3] -
      row.reduce((sum, value, axis) => sum + value * first.worldToCamera[4 * axis + 3], 0)) /
      baseline
  ]);
}

/** Estimate a two-view scene from training pixels. Reference extrinsics only place evaluation cameras. */
export async function estimateTrainingPair(
  device: Device,
  source: Parameters<typeof loadCOLMAPTrainingInputs>[0],
  reference: SparseReconstruction,
  options: {
    trainingImageIds: number[];
    width: number;
    height: number;
    matchingWidth: number;
    matchingHeight: number;
  }
) {
  if (options.trainingImageIds.length !== 2)
    throw new Error('Two training images required for the pair benchmark');
  const {photos, reconstruction} = await loadCOLMAPTrainingInputs(source, {
    imageIds: options.trainingImageIds,
    width: options.matchingWidth,
    height: options.matchingHeight
  });
  const views = photos.map((photo, index) => ({
    imageId: photo.imageId,
    intrinsics: reconstruction.cameras[index].intrinsics,
    gray: Float32Array.from(
      {length: photo.width * photo.height},
      (_, index) =>
        0.2126 * photo.rgba[4 * index] +
        0.7152 * photo.rgba[4 * index + 1] +
        0.0722 * photo.rgba[4 * index + 2]
    )
  }));
  const estimate = await reconstructImagePair(
    device,
    options.matchingWidth,
    options.matchingHeight,
    [views[0], views[1]]
  );
  const estimatedById = new Map(estimate.cameras.map(camera => [camera.imageId, camera]));
  const [first, second] = views.map(
    view => reference.cameras.find(camera => camera.imageId === view.imageId)!
  );
  const relative = relativePose(first, second, 1);
  const baseline = Math.hypot(relative[3], relative[7], relative[11]);
  const result: SparseReconstruction = {
    cameras: reference.cameras.map(camera => ({
      ...camera,
      worldToCamera:
        estimatedById.get(camera.imageId)?.worldToCamera ?? relativePose(first, camera, baseline)
    })),
    points: estimate.points.map(point => ({
      ...point,
      observations: point.observations.map(observation => ({
        ...observation,
        pixel: [
          (observation.pixel[0] * options.width) / options.matchingWidth,
          (observation.pixel[1] * options.height) / options.matchingHeight
        ]
      }))
    }))
  };
  return result;
}
