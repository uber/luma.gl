// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Undistorted pinhole intrinsics as [horizontal focal length, vertical focal length, principal x, principal y], in pixels. */
export type PinholeIntrinsics = readonly [number, number, number, number];
/** Horizontal and vertical pixel coordinates, with the first pixel centered at [0.5, 0.5]. */
export type ImageLocation = [number, number];
/** Calibrated image and its pose in the common reconstruction frame. */
export type SparseCamera = {
  /** Identifier used by observations and separately supplied photographs. */
  imageId: string;
  /** Calibration at the observation image resolution. */
  intrinsics: PinholeIntrinsics;
  /** Three row-major affine rows. Camera axes point right, down, forward. */
  worldToCamera: number[];
};
/** Renderer-independent reconstruction. Source images are supplied separately by ID. */
export type SparseReconstruction = {
  /** Registered images in a common coordinate system. */
  cameras: SparseCamera[];
  /** Triangulated landmarks and their measured image locations. */
  points: {
    /** Cartesian position in reconstruction units. */
    position: [number, number, number];
    /** Measurements of this landmark in registered photographs. */
    observations: {imageId: string; pixel: ImageLocation}[];
  }[];
};
/** Corresponding image locations, ordered like the input cameras. */
export type FeatureMatch = [ImageLocation, ImageLocation];
