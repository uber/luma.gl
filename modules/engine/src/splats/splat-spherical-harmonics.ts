// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Highest non-DC spherical-harmonic band retained by a Gaussian splat source. */
export type SplatSphericalHarmonicsDegree = 0 | 1 | 2 | 3 | 4;

const FIRST_ORDER_SCALE = 0.4886025119029199;

/** Returns the number of non-DC RGB coefficients stored for one Gaussian splat. */
export function getSplatSphericalHarmonicCoefficientCount(
  degree: SplatSphericalHarmonicsDegree
): number {
  return ((degree + 1) ** 2 - 1) * 3;
}

/** Infers the spherical-harmonic degree from one row's non-DC RGB scalar count. */
export function getSplatSphericalHarmonicsDegree(
  coefficientCount: number
): SplatSphericalHarmonicsDegree {
  switch (coefficientCount) {
    case 0:
      return 0;
    case 9:
      return 1;
    case 24:
      return 2;
    case 45:
      return 3;
    case 72:
      return 4;
    default:
      throw new Error('Unsupported spherical-harmonic coefficient count');
  }
}

/**
 * Evaluates GraphDECO's real spherical-harmonic bands against a world-space view direction.
 *
 * The DC term is already reconstructed in `baseColor`; higher-order coefficients are packed as
 * consecutive RGB triplets, one triplet for each non-DC basis function.
 */
export function evaluateSplatSphericalHarmonics(
  baseColor: ArrayLike<number>,
  coefficients: ArrayLike<number>,
  viewDirection: ArrayLike<number>,
  degree: SplatSphericalHarmonicsDegree = getSplatSphericalHarmonicsDegree(coefficients.length)
): [number, number, number] {
  const directionLength = Math.hypot(
    viewDirection[0] ?? 0,
    viewDirection[1] ?? 0,
    viewDirection[2] ?? 0
  );
  const color: [number, number, number] = [baseColor[0] ?? 0, baseColor[1] ?? 0, baseColor[2] ?? 0];
  if (degree === 0 || directionLength === 0) {
    return color;
  }

  const directionX = (viewDirection[0] ?? 0) / directionLength;
  const directionY = (viewDirection[1] ?? 0) / directionLength;
  const directionZ = (viewDirection[2] ?? 0) / directionLength;
  const directionXX = directionX * directionX;
  const directionYY = directionY * directionY;
  const directionZZ = directionZ * directionZ;
  const basisValues = [
    -FIRST_ORDER_SCALE * directionY,
    FIRST_ORDER_SCALE * directionZ,
    -FIRST_ORDER_SCALE * directionX
  ];

  if (degree >= 2) {
    basisValues.push(
      1.0925484305920792 * directionX * directionY,
      -1.0925484305920792 * directionY * directionZ,
      0.31539156525252005 * (2 * directionZZ - directionXX - directionYY),
      -1.0925484305920792 * directionX * directionZ,
      0.5462742152960396 * (directionXX - directionYY)
    );
  }
  if (degree >= 3) {
    basisValues.push(
      -0.5900435899266435 * directionY * (3 * directionXX - directionYY),
      2.890611442640554 * directionX * directionY * directionZ,
      -0.4570457994644658 * directionY * (4 * directionZZ - directionXX - directionYY),
      0.3731763325901154 * directionZ * (2 * directionZZ - 3 * directionXX - 3 * directionYY),
      -0.4570457994644658 * directionX * (4 * directionZZ - directionXX - directionYY),
      1.445305721320277 * directionZ * (directionXX - directionYY),
      -0.5900435899266435 * directionX * (directionXX - 3 * directionYY)
    );
  }

  if (degree >= 4) {
    const directionXY = directionX * directionY;
    const directionYZ = directionY * directionZ;
    const directionXZ = directionX * directionZ;
    basisValues.push(
      2.5033429417967046 * directionXY * (directionXX - directionYY),
      -1.7701307697799304 * directionYZ * (3 * directionXX - directionYY),
      0.9461746957575601 * directionXY * (7 * directionZZ - 1),
      -0.6690465435572892 * directionYZ * (7 * directionZZ - 3),
      0.10578554691520431 * (directionZZ * (35 * directionZZ - 30) + 3),
      -0.6690465435572892 * directionXZ * (7 * directionZZ - 3),
      0.47308734787878004 * (directionXX - directionYY) * (7 * directionZZ - 1),
      -1.7701307697799304 * directionXZ * (directionXX - 3 * directionYY),
      0.6258357354491761 *
        (directionXX * (directionXX - 3 * directionYY) -
          directionYY * (3 * directionXX - directionYY))
    );
  }

  for (let coefficientIndex = 0; coefficientIndex < basisValues.length; coefficientIndex++) {
    const basisValue = basisValues[coefficientIndex];
    for (let colorComponentIndex = 0; colorComponentIndex < 3; colorComponentIndex++) {
      color[colorComponentIndex] +=
        (coefficients[coefficientIndex * 3 + colorComponentIndex] ?? 0) * basisValue;
    }
  }

  return color;
}

/** GraphDECO real spherical-harmonic basis shared by the storage and compute shaders. */
export const SPLAT_SPHERICAL_HARMONIC_BASIS_WGSL = `
fn getSplatSphericalHarmonicBasis(basisIndex: u32, direction: vec3<f32>) -> f32 {
  let directionXX = direction.x * direction.x;
  let directionYY = direction.y * direction.y;
  let directionZZ = direction.z * direction.z;
  let directionXY = direction.x * direction.y;
  let directionYZ = direction.y * direction.z;
  let directionXZ = direction.x * direction.z;
  switch basisIndex {
    case 0u: { return -0.4886025119029199 * direction.y; }
    case 1u: { return 0.4886025119029199 * direction.z; }
    case 2u: { return -0.4886025119029199 * direction.x; }
    case 3u: { return 1.0925484305920792 * direction.x * direction.y; }
    case 4u: { return -1.0925484305920792 * direction.y * direction.z; }
    case 5u: { return 0.31539156525252005 * (2.0 * directionZZ - directionXX - directionYY); }
    case 6u: { return -1.0925484305920792 * direction.x * direction.z; }
    case 7u: { return 0.5462742152960396 * (directionXX - directionYY); }
    case 8u: { return -0.5900435899266435 * direction.y * (3.0 * directionXX - directionYY); }
    case 9u: { return 2.890611442640554 * direction.x * direction.y * direction.z; }
    case 10u: { return -0.4570457994644658 * direction.y * (4.0 * directionZZ - directionXX - directionYY); }
    case 11u: { return 0.3731763325901154 * direction.z * (2.0 * directionZZ - 3.0 * directionXX - 3.0 * directionYY); }
    case 12u: { return -0.4570457994644658 * direction.x * (4.0 * directionZZ - directionXX - directionYY); }
    case 13u: { return 1.445305721320277 * direction.z * (directionXX - directionYY); }
    case 14u: { return -0.5900435899266435 * direction.x * (directionXX - 3.0 * directionYY); }
    case 15u: { return 2.5033429417967046 * directionXY * (directionXX - directionYY); }
    case 16u: { return -1.7701307697799304 * directionYZ * (3.0 * directionXX - directionYY); }
    case 17u: { return 0.9461746957575601 * directionXY * (7.0 * directionZZ - 1.0); }
    case 18u: { return -0.6690465435572892 * directionYZ * (7.0 * directionZZ - 3.0); }
    case 19u: { return 0.10578554691520431 * (directionZZ * (35.0 * directionZZ - 30.0) + 3.0); }
    case 20u: { return -0.6690465435572892 * directionXZ * (7.0 * directionZZ - 3.0); }
    case 21u: { return 0.47308734787878004 * (directionXX - directionYY) * (7.0 * directionZZ - 1.0); }
    case 22u: { return -1.7701307697799304 * directionXZ * (directionXX - 3.0 * directionYY); }
    case 23u: { return 0.6258357354491761 * (directionXX * (directionXX - 3.0 * directionYY) - directionYY * (3.0 * directionXX - directionYY)); }
    default: { return 0.0; }
  }
}
`;
