// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Undistorted pinhole intrinsics in the input image's pixel coordinates. */
export type PinholeIntrinsics = readonly [number, number, number, number];
export type ImageLocation = [number, number];
export type SparseCamera = {
  imageId: string;
  intrinsics: PinholeIntrinsics;
  /** Three row-major affine rows. Camera axes point right, down, forward. */
  worldToCamera: number[];
};
/** Renderer-independent reconstruction. Source images are supplied separately by ID. */
export type SparseReconstruction = {
  cameras: SparseCamera[];
  points: {
    position: [number, number, number];
    observations: {imageId: string; pixel: ImageLocation}[];
  }[];
};
export type FeatureMatch = [ImageLocation, ImageLocation];
