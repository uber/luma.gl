// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUCommandGraphExecutionBudgetController} from '@luma.gl/graph/gpu-graph/diagnostics';
import type {Device} from '@luma.gl/core/api';
import {trainSplatScene, type SplatTrainingPhoto} from '@luma.gl/engine/splats/training';
import {
  reconstructImages,
  type SparseCamera,
  type SparseReconstruction
} from '@luma.gl/graph/gpu-sfm';

/** Calibration at the feature-matching resolution, without a supplied pose. */
type CameraInput = Pick<SparseCamera, 'imageId' | 'intrinsics'>;

/** Convert matching-resolution calibration and observations to the training raster. */
function resizeReconstruction(
  scene: SparseReconstruction,
  scaleX: number,
  scaleY: number
): SparseReconstruction {
  return {
    cameras: scene.cameras.map(camera => {
      const [focalX, focalY, principalX, principalY] = camera.intrinsics;
      return {
        ...camera,
        intrinsics: [scaleX * focalX, scaleY * focalY, scaleX * principalX, scaleY * principalY]
      };
    }),
    points: scene.points.map(point => ({
      ...point,
      observations: point.observations.map(({imageId, pixel}) => ({
        imageId,
        pixel: [scaleX * pixel[0], scaleY * pixel[1]]
      }))
    }))
  };
}

/** Map a COLMAP camera to the first estimated camera and express its translation in seed baselines. */
export function alignReferenceCamera(
  first: SparseCamera,
  target: SparseCamera,
  scale: number
): SparseCamera {
  const rotation = [0, 1, 2].map(row =>
    [0, 1, 2].map(column =>
      [0, 1, 2].reduce(
        (sum, axis) =>
          sum + target.worldToCamera[4 * row + axis] * first.worldToCamera[4 * column + axis],
        0
      )
    )
  );
  return {
    ...target,
    worldToCamera: rotation.flatMap((row, index) => [
      ...row,
      (target.worldToCamera[4 * index + 3] -
        row.reduce((sum, value, axis) => sum + value * first.worldToCamera[4 * axis + 3], 0)) /
        scale
    ])
  };
}

/** Match calibrated grayscale views, report each completed pair, and rescale recovered observations to the training raster. */
export async function recoverScene(
  device: Device,
  photos: SplatTrainingPhoto[],
  calibration: CameraInput[],
  width: number,
  height: number,
  onPairMatched?: (completed: number, total: number) => void
) {
  const views = photos.map((photo, index) => ({
    ...calibration[index],
    gray: Float32Array.from(
      {length: photo.width * photo.height},
      (_, offset) =>
        0.2126 * photo.rgba[4 * offset] +
        0.7152 * photo.rgba[4 * offset + 1] +
        0.0722 * photo.rgba[4 * offset + 2]
    )
  }));
  const {unregisteredImageIds, ...scene} = await reconstructImages(
    device,
    photos[0].width,
    photos[0].height,
    views,
    {
      onPairMatched,
      pixelTolerance: 1,
      imagePairs:
        views.length > 8
          ? views.flatMap((_, first) =>
              views
                .slice(first + 1, first + 4)
                .map((__, offset) => [first, first + 1 + offset] as const)
            )
          : undefined
    }
  );
  return {
    scene: resizeReconstruction(scene, width / photos[0].width, height / photos[0].height),
    unregisteredImageIds
  };
}

/** Fit against registered photos at the training resolution and report each completed optimizer update. */
export function fitScene(
  device: Device,
  scene: SparseReconstruction,
  photos: SplatTrainingPhoto[],
  trainingImageIds: string[],
  maxSplats = 48,
  iterations = 100,
  progress: Pick<
    Parameters<typeof trainSplatScene>[3],
    'onIteration' | 'onEvaluationProgress'
  > = {},
  pixelVariance = 0
) {
  const registered = new Set(scene.cameras.map(camera => camera.imageId));
  return trainSplatScene(
    device,
    scene,
    photos.filter(photo => registered.has(photo.imageId)),
    {
      executionBudgetController: new GPUCommandGraphExecutionBudgetController({
        latencyPriority: 'interactive',
        initialBudget: {maximumInvocationCount: 65536, maximumNodeCount: 3},
        maximumScale: 2
      }),
      ...progress,
      trainingImageIds,
      maxSplats,
      iterations,
      pixelVariance,
      learningRates: {position: 0.001, scale: 0.001, rotation: 0.003},
      seed: 73
    }
  );
}

/** Build a column-major WebGPU projection from COLMAP-convention affine rows. */
export function getViewProjection(camera: SparseCamera, width: number, height: number) {
  const [focalX, focalY, principalX, principalY] = camera.intrinsics;
  const pose = camera.worldToCamera;
  return [0, 1, 2, 3].flatMap(column => [
    ((2 * focalX) / width) * pose[column] + ((2 * principalX) / width - 1) * pose[8 + column],
    ((-2 * focalY) / height) * pose[4 + column] +
      (1 - (2 * principalY) / height) * pose[8 + column],
    column === 3 ? 0.001 : 0,
    pose[8 + column]
  ]);
}
