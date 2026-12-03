// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';
import type {FeatureMatch, ImageLocation, SparseCamera, SparseReconstruction} from './types';
import {matchImagePair, type ImageMatchingOptions} from './match-images';
import {estimateTwoViewReconstruction} from './reconstruct';
import {estimateRegisteredCamera, measurementError, triangulateMeasurements} from './camera-math';

/** Pairwise observations in the order of the two image IDs. */
export type ImagePairMatches = {imageIds: readonly [string, string]; matches: FeatureMatch[]};
/** Camera identity and known calibration at the input image resolution. */
type CameraInput = Pick<SparseCamera, 'imageId' | 'intrinsics'>;
/** One correspondence track permits at most one location per photograph. */
type Track = {pixels: Map<string, ImageLocation>; position?: [number, number, number]};

/** Identify a detector observation shared by independent calls matching the same image. */
function featureKey(imageId: string, pixel: ImageLocation): string {
  return JSON.stringify([imageId, ...pixel]);
}

/** Join verified correspondences without aliasing different pixels from the same photograph. */
function assembleTracks(models: SparseReconstruction[]) {
  const lookup = new Map<string, Track>();
  for (const model of models) {
    for (const {observations} of model.points) {
      const [first, second] = observations;
      const keys = [
        featureKey(first.imageId, first.pixel),
        featureKey(second.imageId, second.pixel)
      ];
      const left = lookup.get(keys[0]),
        right = lookup.get(keys[1]);
      if (left && left === right) continue;
      const target = left ?? right ?? {pixels: new Map<string, ImageLocation>()};
      const candidates =
        left && right ? [...right.pixels] : observations.map(o => [o.imageId, o.pixel] as const);
      if (
        candidates.some(([id, pixel]) => {
          const existing = target.pixels.get(id);
          return existing && (pixel[0] !== existing[0] || pixel[1] !== existing[1]);
        })
      )
        continue;
      for (const [id, pixel] of candidates) {
        target.pixels.set(id, pixel);
        lookup.set(featureKey(id, pixel), target);
      }
    }
  }
  return lookup;
}

/** Recover a connected calibrated component from geometrically verified pairwise matches. */
export function estimateMultiViewReconstruction(
  cameras: readonly CameraInput[],
  pairs: readonly ImagePairMatches[],
  pixelTolerance = 1.5
): SparseReconstruction & {unregisteredImageIds: string[]} {
  const inputs = new Map(cameras.map(camera => [camera.imageId, camera]));
  if (
    inputs.size !== cameras.length ||
    !(pixelTolerance > 0 && Number.isFinite(pixelTolerance)) ||
    cameras.some(
      camera =>
        !camera.intrinsics.every(Number.isFinite) ||
        camera.intrinsics[0] <= 0 ||
        camera.intrinsics[1] <= 0
    )
  )
    throw new Error('Invalid multi-view camera inputs');
  const models: SparseReconstruction[] = [];
  for (const pair of pairs) {
    const first = inputs.get(pair.imageIds[0]),
      second = inputs.get(pair.imageIds[1]);
    if (!first || !second || first === second) throw new Error('Invalid image pair');
    try {
      models.push(estimateTwoViewReconstruction([first, second], pair.matches, pixelTolerance));
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('Insufficient')) throw error;
    }
  }
  models.sort((first, second) => second.points.length - first.points.length);
  const seed = models[0];
  if (!seed) throw new Error('Insufficient verified image pairs');
  const lookup = assembleTracks(models);
  for (const point of seed.points) {
    const first = point.observations[0];
    const track = lookup.get(featureKey(first.imageId, first.pixel));
    if (track) track.position = point.position;
  }
  const tracks = [...new Set(lookup.values())];
  const registered = new Map(seed.cameras.map(camera => [camera.imageId, camera]));
  const tolerance = 2 * pixelTolerance;
  for (;;) {
    for (const track of tracks) {
      if (track.position) continue;
      const views = [...track.pixels].flatMap(([id, pixel]) => {
        const camera = registered.get(id);
        return camera ? [{camera, pixel}] : [];
      });
      if (views.length < 2) continue;
      const position = triangulateMeasurements(views);
      if (
        position &&
        views.every(
          ({camera, pixel}) => measurementError(camera, {position, pixel}) <= tolerance ** 2
        )
      )
        track.position = position;
    }
    const candidates = cameras
      .filter(camera => !registered.has(camera.imageId))
      .map(camera => ({
        camera,
        measurements: tracks.flatMap(track => {
          const pixel = track.pixels.get(camera.imageId);
          return pixel && track.position ? [{pixel, position: track.position}] : [];
        })
      }))
      .sort((first, second) => second.measurements.length - first.measurements.length);
    let next: SparseCamera | null = null;
    for (const candidate of candidates) {
      next = estimateRegisteredCamera(candidate.camera, candidate.measurements, tolerance);
      if (next) break;
    }
    if (!next) break;
    registered.set(next.imageId, next);
  }
  const points: SparseReconstruction['points'] = [];
  for (const {position, pixels} of tracks) {
    if (!position) continue;
    const observations = [...pixels].flatMap(([imageId, pixel]) => {
      const camera = registered.get(imageId);
      return camera && measurementError(camera, {position, pixel}) <= tolerance ** 2
        ? [{imageId, pixel}]
        : [];
    });
    if (observations.length >= 2) points.push({position, observations});
  }
  return {
    cameras: [...registered.values()],
    points,
    unregisteredImageIds: cameras
      .filter(camera => !registered.has(camera.imageId))
      .map(camera => camera.imageId)
  };
}

/** Match each candidate image pair on WebGPU, then register cameras in a common seed-baseline frame. */
export async function reconstructImages(
  device: Device,
  width: number,
  height: number,
  views: readonly (CameraInput & {gray: Float32Array})[],
  options: ImageMatchingOptions & {
    pixelTolerance?: number;
    onPairMatched?: (completed: number, total: number) => void;
    imagePairs?: readonly (readonly [number, number])[];
  } = {}
) {
  const imagePairs =
    options.imagePairs ??
    views.flatMap((_, first) =>
      views.slice(first + 1).map((__, offset) => [first, first + 1 + offset] as const)
    );
  const pairs: ImagePairMatches[] = [];
  options.onPairMatched?.(0, imagePairs.length);
  for (const [first, second] of imagePairs) {
    if (!views[first] || !views[second] || first === second)
      throw new Error('Invalid image pair index');
    const matches = await matchImagePair(
      device,
      width,
      height,
      [views[first].gray, views[second].gray],
      options
    );
    pairs.push({imageIds: [views[first].imageId, views[second].imageId], matches});
    options.onPairMatched?.(pairs.length, imagePairs.length);
  }
  return estimateMultiViewReconstruction(views, pairs, options.pixelTolerance);
}
