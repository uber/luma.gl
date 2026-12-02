// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Spike code. Fallback check of the design sketch: project a few fixed points
// on the GPU and compare them with the binary64 JS series. A driver that removes the
// error-free-transform terms gives decimetre errors here, a correct driver about 1 mm.

import {toDoubleSingle} from './double-single.ts';
import {
  getTransverseMercatorOrigin,
  type TransverseMercatorOrigin
} from './transverse-mercator-double-single.ts';
import {getUTMParameters, projectTransverseMercator} from './transverse-mercator-reference.ts';

/** UTM zone of the self-test points. */
export const SELF_TEST_ZONE = 20;

/** Origin of the self-test points, [longitude, latitude] in degrees. */
export const SELF_TEST_ORIGIN: readonly [number, number] = [-64, 18];

/**
 * Pass limit of the self-test in metres. Correct double-single kernels stay near 1 mm; kernels
 * with collapsed low parts give 0.6-2.6 m, like a float32-only kernel.
 */
export const SELF_TEST_TOLERANCE_METRES = 0.01;

/** Longitude offsets from the origin in degrees: far west, near, near, far east (3 deg out of zone). */
const LONGITUDE_OFFSETS = [-5.37, -0.0123, 0.731, 5.89];

/** Latitude offsets from the origin in degrees. */
const LATITUDE_OFFSETS = [-2.93, -0.0071, 0.457, 2.81];

/** Fixed self-test points with their kernel inputs and binary64 reference results. */
export type SelfTestPoints = {
  /** Projection origin with packed uniforms. */
  origin: TransverseMercatorOrigin;
  /** Longitudes in degrees (binary64). */
  longitudes: Float64Array;
  /** Latitudes in degrees (binary64). */
  latitudes: Float64Array;
  /** Kernel inputs: lonHigh, lonLow, latHigh, latLow per point. */
  inputs: Float32Array;
  /** Reference easting offsets from the origin in metres (binary64 JS series). */
  eastingOffsets: Float64Array;
  /** Reference northing offsets from the origin in metres (binary64 JS series). */
  northingOffsets: Float64Array;
};

/** Result of a self-test comparison. */
export type SelfTestErrors = {
  /** Max error of origin + high + low parts against binary64, in metres. */
  maxErrorMetres: number;
  /** Max error of the f32 high parts alone against binary64 offsets, in metres. */
  maxOffsetErrorMetres: number;
  /** Number of non-finite outputs. */
  nonFinite: number;
  /** True when maxErrorMetres is below SELF_TEST_TOLERANCE_METRES and all outputs are finite. */
  passed: boolean;
};

/** Builds the 16 fixed self-test points (a 4 x 4 grid around the origin). */
export function getSelfTestPoints(): SelfTestPoints {
  const parameters = getUTMParameters(SELF_TEST_ZONE);
  const origin = getTransverseMercatorOrigin(parameters, ...SELF_TEST_ORIGIN);
  const count = LONGITUDE_OFFSETS.length * LATITUDE_OFFSETS.length;
  const longitudes = new Float64Array(count);
  const latitudes = new Float64Array(count);
  const inputs = new Float32Array(4 * count);
  const eastingOffsets = new Float64Array(count);
  const northingOffsets = new Float64Array(count);
  let index = 0;
  for (const longitudeOffset of LONGITUDE_OFFSETS) {
    for (const latitudeOffset of LATITUDE_OFFSETS) {
      const longitude = SELF_TEST_ORIGIN[0] + longitudeOffset;
      const latitude = SELF_TEST_ORIGIN[1] + latitudeOffset;
      const [easting, northing] = projectTransverseMercator(longitude, latitude, parameters);
      longitudes[index] = longitude;
      latitudes[index] = latitude;
      inputs.set([...toDoubleSingle(longitude), ...toDoubleSingle(latitude)], 4 * index);
      eastingOffsets[index] = easting - origin.easting;
      northingOffsets[index] = northing - origin.northing;
      index++;
    }
  }
  return {origin, longitudes, latitudes, inputs, eastingOffsets, northingOffsets};
}

/**
 * Compares kernel outputs with the binary64 reference.
 * @param offsets eastingHigh, eastingLow, northingHigh, northingLow per point
 */
export function measureSelfTestErrors(
  points: SelfTestPoints,
  offsets: ArrayLike<number>
): SelfTestErrors {
  let maxErrorMetres = 0;
  let maxOffsetErrorMetres = 0;
  let nonFinite = 0;
  for (let index = 0; index < points.longitudes.length; index++) {
    const eastingHigh = offsets[4 * index];
    const northingHigh = offsets[4 * index + 2];
    const error = Math.hypot(
      eastingHigh + offsets[4 * index + 1] - points.eastingOffsets[index],
      northingHigh + offsets[4 * index + 3] - points.northingOffsets[index]
    );
    if (!Number.isFinite(error)) {
      nonFinite++;
      continue;
    }
    maxErrorMetres = Math.max(maxErrorMetres, error);
    maxOffsetErrorMetres = Math.max(
      maxOffsetErrorMetres,
      Math.hypot(
        eastingHigh - points.eastingOffsets[index],
        northingHigh - points.northingOffsets[index]
      )
    );
  }
  return {
    maxErrorMetres,
    maxOffsetErrorMetres,
    nonFinite,
    passed: nonFinite === 0 && maxErrorMetres < SELF_TEST_TOLERANCE_METRES
  };
}
