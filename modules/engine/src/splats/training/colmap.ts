// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Matrix4, Quaternion} from '@math.gl/core/matrix';
import type {PinholeIntrinsics, SparseReconstruction} from '@luma.gl/graph/gpu-sfm';
import type {SplatTrainingPhoto} from './train-splat-scene';

/** Subset of the COLMAP camera calibration consumed by the training adapter. */
type CameraCalibration = {
  model: string;
  width: number;
  height: number;
  parameters: readonly number[];
};

/** Structural input implemented by loaders.gl COLMAPSource. */
type TrainingImageSource = {
  model: {
    cameras: ReadonlyMap<number, CameraCalibration>;
    images: ReadonlyMap<
      number,
      {
        cameraId: number;
        quaternion: readonly [number, number, number, number];
        translation: readonly [number, number, number];
        imagePoints: Float64Array;
        point3DIds: BigUint64Array;
      }
    >;
    points3D: ReadonlyMap<bigint, {position: readonly [number, number, number]}>;
  };
  loadImage(imageId: number, options: {signal?: AbortSignal}): Promise<ImageBitmap>;
};

/** Selected registered images and common output raster size. */
export type COLMAPTrainingOptions = {
  /** Numeric COLMAP image IDs, in training photo order. */
  imageIds: readonly number[];
  /** Output width in pixels. */
  width: number;
  /** Output height in pixels. */
  height: number;
  /** Reports the number of photos decoded to the requested raster. */
  onPhotoDecoded?: (completed: number) => void;
  /** Cancels outstanding photograph requests. */
  signal?: AbortSignal;
};

/** Convert an undistorted COLMAP calibration to the training raster. */
function getIntrinsics(
  camera: CameraCalibration,
  scaleX: number,
  scaleY: number
): PinholeIntrinsics {
  const parameters = camera.parameters;
  if (camera.model === 'SIMPLE_PINHOLE') {
    return [
      parameters[0] * scaleX,
      parameters[0] * scaleY,
      parameters[1] * scaleX,
      parameters[2] * scaleY
    ];
  }
  if (camera.model === 'PINHOLE') {
    return [
      parameters[0] * scaleX,
      parameters[1] * scaleY,
      parameters[2] * scaleX,
      parameters[3] * scaleY
    ];
  }
  throw new Error(`Undistort COLMAP camera model ${camera.model} before training`);
}

/** Decode one sRGB byte into linear light. */
function linearizeChannel(byte: number): number {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** Load selected full-frame photographs and convert their COLMAP reconstruction for trainSplatScene. */
export async function loadCOLMAPTrainingInputs(
  source: TrainingImageSource,
  options: COLMAPTrainingOptions
): Promise<{
  reconstruction: SparseReconstruction;
  photos: SplatTrainingPhoto[];
}> {
  const {imageIds, width, height, signal} = options;
  signal?.throwIfAborted();
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    !imageIds.length ||
    new Set(imageIds).size !== imageIds.length
  ) {
    throw new Error('Invalid COLMAP training selection');
  }
  const cameras: SparseReconstruction['cameras'] = [];
  const points = new Map<bigint, SparseReconstruction['points'][number]>();
  for (const id of imageIds) {
    const image = source.model.images.get(id);
    const camera = image && source.model.cameras.get(image.cameraId);
    if (!image || !camera) throw new Error(`Missing COLMAP image or calibration for ${id}`);
    const imageId = String(id);
    const scaleX = width / camera.width,
      scaleY = height / camera.height;
    const intrinsics = getIntrinsics(camera, scaleX, scaleY);
    const [real, x, y, z] = image.quaternion;
    const rotation = new Matrix4().fromQuaternion(new Quaternion(x, y, z, real).normalize());
    const worldToCamera = [0, 1, 2].flatMap(row => [
      rotation[row],
      rotation[4 + row],
      rotation[8 + row],
      image.translation[row]
    ]);
    cameras.push({imageId, intrinsics, worldToCamera});
    for (const [index, pointId] of image.point3DIds.entries()) {
      const landmark = source.model.points3D.get(pointId);
      if (!landmark) continue;
      const pixelX = image.imagePoints[2 * index] * scaleX,
        pixelY = image.imagePoints[2 * index + 1] * scaleY;
      const [worldX, worldY, worldZ] = landmark.position;
      const depth =
        worldToCamera[8] * worldX +
        worldToCamera[9] * worldY +
        worldToCamera[10] * worldZ +
        worldToCamera[11];
      if (!(pixelX >= 0 && pixelX < width && pixelY >= 0 && pixelY < height && depth > 0)) continue;
      let point = points.get(pointId);
      if (!point) {
        point = {position: [...landmark.position], observations: []};
        points.set(pointId, point);
      }
      point.observations.push({imageId, pixel: [pixelX, pixelY]});
    }
  }
  const context = new OffscreenCanvas(width, height).getContext('2d', {
    colorSpace: 'srgb',
    willReadFrequently: true
  });
  if (!context) throw new Error('Training photos require a 2D canvas');
  const photos: SplatTrainingPhoto[] = [];
  for (const id of imageIds) {
    signal?.throwIfAborted();
    const bitmap = await source.loadImage(id, {signal});
    try {
      context.clearRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      const {data} = context.getImageData(0, 0, width, height);
      const rgba = Float32Array.from(data, (byte, index) =>
        index % 4 === 3 ? byte / 255 : linearizeChannel(byte)
      );
      photos.push({imageId: String(id), width, height, rgba});
      options.onPhotoDecoded?.(photos.length);
    } finally {
      bitmap.close();
    }
  }
  return {reconstruction: {cameras, points: Array.from(points.values())}, photos};
}
