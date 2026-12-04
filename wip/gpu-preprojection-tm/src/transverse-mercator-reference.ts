// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Spike code, not for merge. Written from the published series in
// C. F. F. Karney, "Transverse Mercator with an accuracy of a few nanometers",
// J. Geodesy 85 (2011) 475-485, https://doi.org/10.1007/s00190-011-0445-3 (eqs. 7-11, 35)
// and the geodetic-to-conformal latitude series in n (same coefficient values as the
// PROJ tmerc documentation). No code is copied from PROJ or cuGeo.

/** Degrees-to-radians factor in binary64. */
export const DEGREES_TO_RADIANS = Math.PI / 180;

/** WGS84 semi-major axis in metres. */
export const WGS84_SEMI_MAJOR_AXIS = 6378137;

/** WGS84 flattening. */
export const WGS84_FLATTENING = 1 / 298.257223563;

/** UTM scale factor on the central meridian. */
export const UTM_SCALE_FACTOR = 0.9996;

/** UTM false easting in metres. */
export const UTM_FALSE_EASTING = 500000;

/** UTM false northing for southern zones in metres. */
export const UTM_SOUTH_FALSE_NORTHING = 10000000;

/** Rows of n-power coefficients; row j holds the n^(j+1) .. n^6 factors of term j+1. */
type SeriesMatrix = readonly (readonly number[])[];

/** Geodetic latitude to conformal latitude, chi - phi = sum c_j sin(2 j phi). */
const GEODETIC_TO_CONFORMAL: SeriesMatrix = [
  [-2, 2 / 3, 4 / 3, -82 / 45, 32 / 45, 4642 / 4725],
  [5 / 3, -16 / 15, -13 / 9, 904 / 315, -1522 / 945],
  [-26 / 15, 34 / 21, 8 / 5, -12686 / 2835],
  [1237 / 630, -12 / 5, -24832 / 14175],
  [-734 / 315, 109598 / 31185],
  [444337 / 155925]
];

/** Krueger alpha coefficients, Karney (2011) eq. 35. */
const KRUEGER_ALPHA: SeriesMatrix = [
  [1 / 2, -2 / 3, 5 / 16, 41 / 180, -127 / 288, 7891 / 37800],
  [13 / 48, -3 / 5, 557 / 1440, 281 / 630, -1983433 / 1935360],
  [61 / 240, -103 / 140, 15061 / 26880, 167603 / 181440],
  [49561 / 161280, -179 / 168, 6601661 / 7257600],
  [34729 / 80640, -3418889 / 1995840],
  [212378941 / 319334400]
];

/** Ellipsoid and scale constants of one transverse Mercator projection. */
export type TransverseMercatorConstants = {
  /** Third flattening n = f / (2 - f). */
  thirdFlattening: number;
  /** First eccentricity e. */
  eccentricity: number;
  /** k0 * A, where A is the rectifying radius (Karney 2011 eq. 14). */
  scaledRectifyingRadius: number;
  /** Six coefficients of the geodetic-to-conformal latitude series. */
  conformalCoefficients: number[];
  /** Six Krueger alpha coefficients. */
  kruegerCoefficients: number[];
};

/** Parameters of one UTM-style transverse Mercator projection. */
export type TransverseMercatorParameters = {
  /** Central meridian in degrees. */
  centralMeridian: number;
  /** False easting in metres. */
  falseEasting: number;
  /** False northing in metres. */
  falseNorthing: number;
  /** Scale on the central meridian. */
  scaleFactor?: number;
  /** Semi-major axis in metres. */
  semiMajorAxis?: number;
  /** Flattening. */
  flattening?: number;
};

/** Returns the central meridian in degrees of a UTM zone. */
export function getUTMCentralMeridian(zone: number): number {
  return -183 + 6 * zone;
}

/** Returns the parameters of a WGS84 UTM zone. */
export function getUTMParameters(zone: number, south = false): TransverseMercatorParameters {
  return {
    centralMeridian: getUTMCentralMeridian(zone),
    falseEasting: UTM_FALSE_EASTING,
    falseNorthing: south ? UTM_SOUTH_FALSE_NORTHING : 0
  };
}

/** Computes the series constants of a transverse Mercator projection in binary64. */
export function getTransverseMercatorConstants(
  parameters: TransverseMercatorParameters
): TransverseMercatorConstants {
  const semiMajorAxis = parameters.semiMajorAxis ?? WGS84_SEMI_MAJOR_AXIS;
  const flattening = parameters.flattening ?? WGS84_FLATTENING;
  const scaleFactor = parameters.scaleFactor ?? UTM_SCALE_FACTOR;
  const thirdFlattening = flattening / (2 - flattening);
  const squared = thirdFlattening * thirdFlattening;
  const rectifyingRadius =
    (semiMajorAxis / (1 + thirdFlattening)) *
    (1 + squared / 4 + (squared * squared) / 64 + (squared * squared * squared) / 256);
  return {
    thirdFlattening,
    eccentricity: Math.sqrt(flattening * (2 - flattening)),
    scaledRectifyingRadius: scaleFactor * rectifyingRadius,
    conformalCoefficients: evaluateSeriesMatrix(GEODETIC_TO_CONFORMAL, thirdFlattening),
    kruegerCoefficients: evaluateSeriesMatrix(KRUEGER_ALPHA, thirdFlattening)
  };
}

/** Evaluates each row of a coefficient matrix as a polynomial in n. */
function evaluateSeriesMatrix(matrix: SeriesMatrix, thirdFlattening: number): number[] {
  return matrix.map(
    (row, index) =>
      row.reduceRight((sum, coefficient) => sum * thirdFlattening + coefficient, 0) *
      thirdFlattening ** (index + 1)
  );
}

/** Returns the conformal latitude in radians from the six-term series in n. */
export function getConformalLatitude(
  latitude: number,
  constants: TransverseMercatorConstants
): number {
  let correction = 0;
  for (let index = 0; index < 6; index++) {
    correction += constants.conformalCoefficients[index] * Math.sin(2 * (index + 1) * latitude);
  }
  return latitude + correction;
}

/** Returns the exact conformal latitude in radians (Karney 2011 eqs. 7-9). */
export function getExactConformalLatitude(
  latitude: number,
  constants: TransverseMercatorConstants
): number {
  const tangent = Math.tan(latitude);
  const eccentricity = constants.eccentricity;
  const sigma = Math.sinh(
    eccentricity * Math.atanh((eccentricity * tangent) / Math.sqrt(1 + tangent * tangent))
  );
  const conformalTangent =
    tangent * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tangent * tangent);
  return Math.atan(conformalTangent);
}

/**
 * Projects one geographic position in degrees with the sixth-order Krueger series in binary64.
 * @returns easting and northing in metres, including false easting and false northing
 */
export function projectTransverseMercator(
  longitude: number,
  latitude: number,
  parameters: TransverseMercatorParameters,
  constants: TransverseMercatorConstants = getTransverseMercatorConstants(parameters),
  target: [number, number] = [0, 0]
): [number, number] {
  const deltaLongitude = (longitude - parameters.centralMeridian) * DEGREES_TO_RADIANS;
  const conformalLatitude = getConformalLatitude(latitude * DEGREES_TO_RADIANS, constants);
  const sphericalNorthing = Math.atan2(
    Math.sin(conformalLatitude),
    Math.cos(conformalLatitude) * Math.cos(deltaLongitude)
  );
  const sphericalEasting = Math.atanh(Math.cos(conformalLatitude) * Math.sin(deltaLongitude));
  let northing = sphericalNorthing;
  let easting = sphericalEasting;
  for (let index = 0; index < 6; index++) {
    const harmonic = 2 * (index + 1);
    const coefficient = constants.kruegerCoefficients[index];
    northing +=
      coefficient * Math.sin(harmonic * sphericalNorthing) * Math.cosh(harmonic * sphericalEasting);
    easting +=
      coefficient * Math.cos(harmonic * sphericalNorthing) * Math.sinh(harmonic * sphericalEasting);
  }
  target[0] = constants.scaledRectifyingRadius * easting + parameters.falseEasting;
  target[1] = constants.scaledRectifyingRadius * northing + parameters.falseNorthing;
  return target;
}

/** Spherical (conformal-sphere) transverse Mercator coordinates of a position, in radians. */
export type SphericalTransverseMercator = {
  /** Conformal latitude chi. */
  conformalLatitude: number;
  /** Longitude relative to the central meridian. */
  deltaLongitude: number;
  /** xi' (Karney 2011 eq. 10). */
  sphericalNorthing: number;
  /** eta' (Karney 2011 eq. 10). */
  sphericalEasting: number;
};

/** Returns the intermediate spherical coordinates of a position in degrees. */
export function getSphericalTransverseMercator(
  longitude: number,
  latitude: number,
  parameters: TransverseMercatorParameters,
  constants: TransverseMercatorConstants
): SphericalTransverseMercator {
  const deltaLongitude = (longitude - parameters.centralMeridian) * DEGREES_TO_RADIANS;
  const conformalLatitude = getConformalLatitude(latitude * DEGREES_TO_RADIANS, constants);
  return {
    conformalLatitude,
    deltaLongitude,
    sphericalNorthing: Math.atan2(
      Math.sin(conformalLatitude),
      Math.cos(conformalLatitude) * Math.cos(deltaLongitude)
    ),
    sphericalEasting: Math.atanh(Math.cos(conformalLatitude) * Math.sin(deltaLongitude))
  };
}
