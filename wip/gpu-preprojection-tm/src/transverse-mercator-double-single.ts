// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Spike code. Origin-relative double-single evaluation of the Krueger series
// (Karney 2011, eqs. 10-11, 35). This file is the CPU reference for the WGSL and GLSL shaders
// in this directory: each line here has one counterpart in the shaders.

import {
  addDoubleSingle,
  addFloat,
  divideDoubleSingle,
  type DoubleSingle,
  multiplyDoubleSingle,
  subtractDoubleSingle,
  toDoubleSingle
} from './double-single.ts';
import {
  DEGREES_TO_RADIANS,
  getConformalLatitude,
  getTransverseMercatorConstants,
  type TransverseMercatorConstants,
  type TransverseMercatorParameters
} from './transverse-mercator-reference.ts';

const f = Math.fround;

/** Number of f32 words in the packed uniform block (ten vec4 values). */
export const TRANSVERSE_MERCATOR_UNIFORM_LENGTH = 40;

/**
 * Projection origin computed on the CPU in binary64. GPU outputs are offsets from
 * `easting` / `northing`.
 */
export type TransverseMercatorOrigin = {
  /** Origin longitude in degrees. */
  longitude: number;
  /** Origin latitude in degrees. */
  latitude: number;
  /** Absolute easting of the origin in metres (binary64). */
  easting: number;
  /** Absolute northing of the origin in metres (binary64). */
  northing: number;
  /** Packed f32 uniform block for the shaders, TRANSVERSE_MERCATOR_UNIFORM_LENGTH words. */
  uniforms: Float32Array;
};

/** Switches that replace one double-single stage by plain f32, to measure where precision matters. */
export type PrecisionPlan = {
  /** Input minus origin and degree-to-radian conversion. */
  inputDifference: boolean;
  /** Conformal latitude offset from the origin. */
  conformalLatitude: boolean;
  /** sin and cos of the conformal latitude. */
  latitudeTrigonometry: boolean;
  /** sin and cos of the longitude from the central meridian. */
  longitudeTrigonometry: boolean;
  /** xi' offset from the origin (rotated atan). */
  sphericalNorthing: boolean;
  /** eta' offset from the origin (atanh series). */
  sphericalEasting: boolean;
  /** 'identity' evaluates the Krueger series difference directly; 'direct' subtracts two f32 sums. */
  seriesDifference: 'identity' | 'direct';
  /** k0 A times the offsets. */
  finalScale: boolean;
};

/** All stages in double-single; this plan matches the shaders. */
export const FULL_PRECISION_PLAN: PrecisionPlan = {
  inputDifference: true,
  conformalLatitude: true,
  latitudeTrigonometry: true,
  longitudeTrigonometry: true,
  sphericalNorthing: true,
  sphericalEasting: true,
  seriesDifference: 'identity',
  finalScale: true
};

/** Builds the binary64 origin and the packed f32 uniforms of one projection and origin. */
export function getTransverseMercatorOrigin(
  parameters: TransverseMercatorParameters,
  longitude: number,
  latitude: number,
  constants: TransverseMercatorConstants = getTransverseMercatorConstants(parameters)
): TransverseMercatorOrigin {
  const latitudeRadians = latitude * DEGREES_TO_RADIANS;
  const conformalLatitude = getConformalLatitude(latitudeRadians, constants);
  const deltaLongitude = (longitude - parameters.centralMeridian) * DEGREES_TO_RADIANS;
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
  const uniforms = new Float32Array(TRANSVERSE_MERCATOR_UNIFORM_LENGTH);
  uniforms.set([
    ...toDoubleSingle(parameters.centralMeridian),
    ...toDoubleSingle(latitude),
    ...toDoubleSingle(DEGREES_TO_RADIANS),
    ...toDoubleSingle(constants.scaledRectifyingRadius),
    ...toDoubleSingle(Math.sin(conformalLatitude)),
    ...toDoubleSingle(Math.cos(conformalLatitude)),
    ...toDoubleSingle(Math.sin(sphericalNorthing)),
    ...toDoubleSingle(Math.cos(sphericalNorthing)),
    ...toDoubleSingle(sphericalEasting),
    sphericalNorthing,
    latitudeRadians,
    ...constants.conformalCoefficients.slice(0, 4),
    ...constants.conformalCoefficients.slice(4, 6),
    1,
    0,
    ...constants.kruegerCoefficients.slice(0, 4),
    ...constants.kruegerCoefficients.slice(4, 6),
    0,
    0,
    Math.cos(2 * latitudeRadians),
    Math.sin(2 * latitudeRadians),
    Math.cos(2 * sphericalNorthing),
    Math.sin(2 * sphericalNorthing)
  ]);
  return {
    longitude,
    latitude,
    easting: constants.scaledRectifyingRadius * easting + parameters.falseEasting,
    northing: constants.scaledRectifyingRadius * northing + parameters.falseNorthing,
    uniforms
  };
}

/** f32 tail of sin(x) - x for |x| < 0.5. */
export function getSineTail(x: number): number {
  const squared = f(x * x);
  const polynomial = f(
    -1 / 6 + f(squared * f(1 / 120 + f(squared * f(-1 / 5040 + f(squared * f(1 / 362880))))))
  );
  return f(f(x * squared) * polynomial);
}

/** f32 tail of cos(x) - 1 + x^2 / 2 for |x| < 0.5. */
export function getCosineTail(x: number): number {
  const squared = f(x * x);
  const polynomial = f(1 / 24 + f(squared * f(-1 / 720 + f(squared * f(1 / 40320)))));
  return f(f(squared * squared) * polynomial);
}

/** f32 tail of atan(x) - x for |x| < 0.3. */
export function getArctangentTail(x: number): number {
  const squared = f(x * x);
  const polynomial = f(
    -1 / 3 + f(squared * f(1 / 5 + f(squared * f(-1 / 7 + f(squared * f(1 / 9 - squared / 11))))))
  );
  return f(f(x * squared) * polynomial);
}

/** f32 tail of atanh(x) - x for |x| < 0.3. */
export function getHyperbolicArctangentTail(x: number): number {
  const squared = f(x * x);
  const polynomial = f(
    1 / 3 + f(squared * f(1 / 5 + f(squared * f(1 / 7 + f(squared * f(1 / 9 + squared / 11))))))
  );
  return f(f(x * squared) * polynomial);
}

/** f32 sin(x) for |x| < 1 without builtin range reduction or cancellation. */
export function getSmallSine(x: number): number {
  return f(x + getSineTail(x));
}

/** f32 sinh(x) for |x| < 1 without the exp(x) - exp(-x) cancellation. */
export function getSmallHyperbolicSine(x: number): number {
  const squared = f(x * x);
  const polynomial = f(
    1 / 6 +
      f(
        squared *
          f(1 / 120 + f(squared * f(1 / 5040 + f(squared * f(1 / 362880 + squared / 39916800)))))
      )
  );
  return f(x + f(f(x * squared) * polynomial));
}

/** Rounds a double-single stage result to f32 when the plan switches that stage off. */
function applyStage(value: DoubleSingle, doubleSingle: boolean): DoubleSingle {
  return doubleSingle ? value : [f(value[0] + value[1]), 0];
}

/** Returns 1 - x^2 / 2 + tail(x) in double-single. */
function getDoubleSingleCosine(x: DoubleSingle): DoubleSingle {
  const square = multiplyDoubleSingle(x, x);
  const half: DoubleSingle = [f(square[0] * 0.5), f(square[1] * 0.5)];
  return addFloat(subtractDoubleSingle([1, 0], half), getCosineTail(x[0]));
}

/** f32 cos(x) for |x| < 1 without builtin range reduction. */
export function getSmallCosine(x: number): number {
  return f(f(1 - f(f(x * x) * 0.5)) + getCosineTail(x));
}

/** cos and sin of base + delta in f32 from the CPU values of cos(base), sin(base); |delta| < 1. */
export function addAngle(baseCosine: number, baseSine: number, delta: number): [number, number] {
  const cosine = getSmallCosine(delta);
  const sine = getSmallSine(delta);
  return [
    f(f(baseCosine * cosine) - f(baseSine * sine)),
    f(f(baseSine * cosine) + f(baseCosine * sine))
  ];
}

/**
 * Krueger series difference S(z) - S(z0), z = z0 + delta, in f32 via the product identity
 * sin(2 j z) - sin(2 j z0) = 2 cos(j (z + z0)) sin(j (z - z0)). The harmonics of z + z0 use
 * Chebyshev recurrences from one angle addition, so no builtin sin/cos with a large argument.
 */
function getSeriesDifference(
  uniforms: Float32Array,
  deltaNorthing: number,
  deltaEasting: number
): [number, number] {
  const originEasting = f(uniforms[16] + uniforms[17]);
  const [baseCosine, baseSine] = addAngle(uniforms[38], uniforms[39], deltaNorthing);
  const baseImaginary = f(f(2 * originEasting) + deltaEasting);
  const baseHyperbolicCosine = f(Math.cosh(baseImaginary));
  const baseHyperbolicSine = getSmallHyperbolicSine(baseImaginary);
  const twiceBaseCosine = f(2 * baseCosine);
  const twiceBaseHyperbolicCosine = f(2 * baseHyperbolicCosine);
  let cosine = baseCosine;
  let sine = baseSine;
  let hyperbolicCosine = baseHyperbolicCosine;
  let hyperbolicSine = baseHyperbolicSine;
  let previousCosine = 1;
  let previousSine = 0;
  let previousHyperbolicCosine = 1;
  let previousHyperbolicSine = 0;
  let real = 0;
  let imaginary = 0;
  for (let index = 0; index < 6; index++) {
    const harmonic = index + 1;
    const coefficient = uniforms[28 + index];
    const differenceReal = f(harmonic * deltaNorthing);
    const differenceImaginary = f(harmonic * deltaEasting);
    const cosineReal = f(cosine * hyperbolicCosine);
    const cosineImaginary = f(-f(sine * hyperbolicSine));
    const sineReal = f(getSmallSine(differenceReal) * f(Math.cosh(differenceImaginary)));
    const sineImaginary = f(
      getSmallCosine(differenceReal) * getSmallHyperbolicSine(differenceImaginary)
    );
    const productReal = f(f(cosineReal * sineReal) - f(cosineImaginary * sineImaginary));
    const productImaginary = f(f(cosineReal * sineImaginary) + f(cosineImaginary * sineReal));
    real = f(real + f(f(2 * coefficient) * productReal));
    imaginary = f(imaginary + f(f(2 * coefficient) * productImaginary));
    const nextCosine = f(f(twiceBaseCosine * cosine) - previousCosine);
    const nextSine = f(f(twiceBaseCosine * sine) - previousSine);
    const nextHyperbolicCosine = f(
      f(twiceBaseHyperbolicCosine * hyperbolicCosine) - previousHyperbolicCosine
    );
    const nextHyperbolicSine = f(
      f(twiceBaseHyperbolicCosine * hyperbolicSine) - previousHyperbolicSine
    );
    previousCosine = cosine;
    previousSine = sine;
    previousHyperbolicCosine = hyperbolicCosine;
    previousHyperbolicSine = hyperbolicSine;
    cosine = nextCosine;
    sine = nextSine;
    hyperbolicCosine = nextHyperbolicCosine;
    hyperbolicSine = nextHyperbolicSine;
  }
  return [real, imaginary];
}

/** Krueger series S(z) evaluated directly in f32 (used only by the 'direct' precision plan). */
function getSeriesDirect(uniforms: Float32Array, northing: number, easting: number): number[] {
  let real = 0;
  let imaginary = 0;
  for (let index = 0; index < 6; index++) {
    const harmonic = 2 * (index + 1);
    const coefficient = uniforms[28 + index];
    real = f(
      real +
        f(
          coefficient * f(f(Math.sin(f(harmonic * northing))) * f(Math.cosh(f(harmonic * easting))))
        )
    );
    imaginary = f(
      imaginary +
        f(
          coefficient * f(f(Math.cos(f(harmonic * northing))) * f(Math.sinh(f(harmonic * easting))))
        )
    );
  }
  return [real, imaginary];
}

/**
 * Emulates the GPU kernel for one point. Inputs are degrees split into f32 high and low parts.
 * @returns [eastingHigh, eastingLow, northingHigh, northingLow], offsets from the origin in metres
 */
export function projectTransverseMercatorDoubleSingle(
  longitudeHigh: number,
  longitudeLow: number,
  latitudeHigh: number,
  latitudeLow: number,
  uniforms: Float32Array,
  plan: PrecisionPlan = FULL_PRECISION_PLAN,
  target: Float64Array = new Float64Array(4)
): Float64Array {
  const u = uniforms;
  const degreesToRadians: DoubleSingle = [u[4], u[5]];

  // 1. Offsets from the origin latitude and from the central meridian, in radians.
  let latitudeOffset: DoubleSingle;
  let longitude: DoubleSingle;
  if (plan.inputDifference) {
    latitudeOffset = multiplyDoubleSingle(
      subtractDoubleSingle([latitudeHigh, latitudeLow], [u[2], u[3]]),
      degreesToRadians
    );
    longitude = multiplyDoubleSingle(
      subtractDoubleSingle([longitudeHigh, longitudeLow], [u[0], u[1]]),
      degreesToRadians
    );
  } else {
    latitudeOffset = [f(f(latitudeHigh - u[2]) * u[4]), 0];
    longitude = [f(f(longitudeHigh - u[0]) * u[4]), 0];
  }

  // 2. Conformal latitude offset: chi - chi0 = dphi + sum c_j (sin 2j phi - sin 2j phi0),
  // with sin a - sin b = 2 cos((a + b) / 2) sin((a - b) / 2). cos(j (2 phi0 + dphi)) comes from
  // the CPU value of 2 phi0 by angle addition and the Chebyshev recurrence, not a builtin cos.
  const offset = latitudeOffset[0];
  const [baseCosine] = addAngle(u[36], u[37], offset);
  const twiceBaseCosine = f(2 * baseCosine);
  let cosine = baseCosine;
  let previousCosine = 1;
  let conformalCorrection = 0;
  for (let index = 0; index < 6; index++) {
    const coefficient = u[20 + index];
    const difference = f((index + 1) * offset);
    conformalCorrection = f(
      conformalCorrection + f(f(2 * coefficient) * f(cosine * getSmallSine(difference)))
    );
    const nextCosine = f(f(twiceBaseCosine * cosine) - previousCosine);
    previousCosine = cosine;
    cosine = nextCosine;
  }
  const conformalOffset = applyStage(
    addFloat(latitudeOffset, conformalCorrection),
    plan.conformalLatitude
  );

  // 3. sin chi, cos chi by the angle-sum formulas around the origin.
  const sineOffset = addFloat(conformalOffset, getSineTail(conformalOffset[0]));
  const cosineOffset = getDoubleSingleCosine(conformalOffset);
  const sineOrigin: DoubleSingle = [u[8], u[9]];
  const cosineOrigin: DoubleSingle = [u[10], u[11]];
  const sineConformal = applyStage(
    addDoubleSingle(
      multiplyDoubleSingle(sineOrigin, cosineOffset),
      multiplyDoubleSingle(cosineOrigin, sineOffset)
    ),
    plan.latitudeTrigonometry
  );
  const cosineConformal = applyStage(
    subtractDoubleSingle(
      multiplyDoubleSingle(cosineOrigin, cosineOffset),
      multiplyDoubleSingle(sineOrigin, sineOffset)
    ),
    plan.latitudeTrigonometry
  );

  // 4. sin and cos of the longitude from the central meridian (|lambda| < 0.3 rad).
  const sineLongitude = applyStage(
    addFloat(longitude, getSineTail(longitude[0])),
    plan.longitudeTrigonometry
  );
  const cosineLongitude = applyStage(getDoubleSingleCosine(longitude), plan.longitudeTrigonometry);

  // 5. xi' - xi0' = atan of the point vector rotated by -xi0'.
  const x = multiplyDoubleSingle(cosineConformal, cosineLongitude);
  const y = sineConformal;
  const sineRotation: DoubleSingle = [u[12], u[13]];
  const cosineRotation: DoubleSingle = [u[14], u[15]];
  const rotatedX = addDoubleSingle(
    multiplyDoubleSingle(x, cosineRotation),
    multiplyDoubleSingle(y, sineRotation)
  );
  const rotatedY = subtractDoubleSingle(
    multiplyDoubleSingle(y, cosineRotation),
    multiplyDoubleSingle(x, sineRotation)
  );
  const tangent = divideDoubleSingle(rotatedY, rotatedX);
  const northingOffset = applyStage(
    addFloat(tangent, getArctangentTail(tangent[0])),
    plan.sphericalNorthing
  );

  // 6. eta' - eta0' = atanh(cos chi sin lambda) - eta0'.
  const argument = multiplyDoubleSingle(cosineConformal, sineLongitude);
  const easting = addFloat(argument, getHyperbolicArctangentTail(argument[0]));
  const eastingOffset = applyStage(
    subtractDoubleSingle(easting, [u[16], u[17]]),
    plan.sphericalEasting
  );

  // 7. Krueger series difference.
  let series: number[];
  if (plan.seriesDifference === 'identity') {
    series = getSeriesDifference(u, northingOffset[0], eastingOffset[0]);
  } else {
    const originEasting = f(u[16] + u[17]);
    const current = getSeriesDirect(
      u,
      f(u[18] + northingOffset[0]),
      f(originEasting + eastingOffset[0])
    );
    const origin = getSeriesDirect(u, u[18], originEasting);
    series = [f(current[0] - origin[0]), f(current[1] - origin[1])];
  }
  const totalNorthing = addFloat(northingOffset, series[0]);
  const totalEasting = addFloat(eastingOffset, series[1]);

  // 8. Scale by k0 A.
  const scale: DoubleSingle = [u[6], u[7]];
  let eastingMetres: DoubleSingle;
  let northingMetres: DoubleSingle;
  if (plan.finalScale) {
    eastingMetres = multiplyDoubleSingle(scale, totalEasting);
    northingMetres = multiplyDoubleSingle(scale, totalNorthing);
  } else {
    eastingMetres = [f(u[6] * f(totalEasting[0] + totalEasting[1])), 0];
    northingMetres = [f(u[6] * f(totalNorthing[0] + totalNorthing[1])), 0];
  }
  target[0] = eastingMetres[0];
  target[1] = eastingMetres[1];
  target[2] = northingMetres[0];
  target[3] = northingMetres[1];
  return target;
}

/**
 * Naive f32 baseline: the whole series in absolute f32, then minus the f32 origin.
 * This models a float32-only kernel such as the `arithmetic: 'float32'` path on master.
 */
export function projectTransverseMercatorFloat32(
  longitude: number,
  latitude: number,
  parameters: TransverseMercatorParameters,
  constants: TransverseMercatorConstants,
  origin: TransverseMercatorOrigin,
  target: Float64Array = new Float64Array(2)
): Float64Array {
  const degreesToRadians = f(DEGREES_TO_RADIANS);
  const latitudeRadians = f(f(latitude) * degreesToRadians);
  const deltaLongitude = f(f(f(longitude) - f(parameters.centralMeridian)) * degreesToRadians);
  let conformal = latitudeRadians;
  for (let index = 0; index < 6; index++) {
    conformal = f(
      conformal +
        f(
          f(constants.conformalCoefficients[index]) *
            f(Math.sin(f(2 * (index + 1) * latitudeRadians)))
        )
    );
  }
  const cosineConformal = f(Math.cos(conformal));
  const northing0 = f(
    Math.atan2(f(Math.sin(conformal)), f(cosineConformal * f(Math.cos(deltaLongitude))))
  );
  const easting0 = f(Math.atanh(f(cosineConformal * f(Math.sin(deltaLongitude)))));
  let northing = northing0;
  let easting = easting0;
  for (let index = 0; index < 6; index++) {
    const harmonic = 2 * (index + 1);
    const coefficient = f(constants.kruegerCoefficients[index]);
    northing = f(
      northing +
        f(
          coefficient *
            f(f(Math.sin(f(harmonic * northing0))) * f(Math.cosh(f(harmonic * easting0))))
        )
    );
    easting = f(
      easting +
        f(
          coefficient *
            f(f(Math.cos(f(harmonic * northing0))) * f(Math.sinh(f(harmonic * easting0))))
        )
    );
  }
  const scale = f(constants.scaledRectifyingRadius);
  const absoluteEasting = f(f(scale * easting) + f(parameters.falseEasting));
  const absoluteNorthing = f(f(scale * northing) + f(parameters.falseNorthing));
  target[0] = f(absoluteEasting - f(origin.easting));
  target[1] = f(absoluteNorthing - f(origin.northing));
  return target;
}
