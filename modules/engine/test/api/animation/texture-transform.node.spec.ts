// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getTextureTransformMatrix, type PBRTextureTransform} from '@luma.gl/engine';

type TextureCoordinate = [number, number];

const TEXTURE_COORDINATES: TextureCoordinate[] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
  [0.25, 0.75]
];

/** Applies a column-major 3x3 UV matrix to one texture coordinate. */
function transformTextureCoordinate(
  matrix: number[],
  [u, v]: TextureCoordinate
): TextureCoordinate {
  return [matrix[0] * u + matrix[3] * v + matrix[6], matrix[1] * u + matrix[4] * v + matrix[7]];
}

/**
 * Applies KHR_texture_transform as the extension defines it. The scale applies first, then a
 * counter-clockwise rotation in glTF's V-down texture space, then the offset.
 */
function transformTextureCoordinateBySpecification(
  transform: PBRTextureTransform,
  [u, v]: TextureCoordinate
): TextureCoordinate {
  const scaledU = transform.scale[0] * u;
  const scaledV = transform.scale[1] * v;
  const cosine = Math.cos(transform.rotation);
  const sine = Math.sin(transform.rotation);
  return [
    cosine * scaledU + sine * scaledV + transform.offset[0],
    -sine * scaledU + cosine * scaledV + transform.offset[1]
  ];
}

/** Compares both components of a texture coordinate to six decimals. */
function expectTextureCoordinateCloseTo(
  actual: TextureCoordinate,
  expected: TextureCoordinate,
  message: string
): void {
  expect(actual[0], `${message} u`).toBeCloseTo(expected[0], 6);
  expect(actual[1], `${message} v`).toBeCloseTo(expected[1], 6);
}

it('getTextureTransformMatrix matches the KHR_texture_transform definition', () => {
  const transforms: PBRTextureTransform[] = [
    {offset: [0, 0], rotation: Math.PI / 8, scale: [1, 1]},
    {offset: [0, 0], rotation: -1.1, scale: [1, 1]},
    {offset: [0.25, 0.5], rotation: 0.3, scale: [1.5, 0.75]},
    {offset: [-0.1, 0.2], rotation: 2.5, scale: [2, 3]}
  ];
  for (const transform of transforms) {
    const matrix = getTextureTransformMatrix(transform);
    for (const coordinate of TEXTURE_COORDINATES) {
      expectTextureCoordinateCloseTo(
        transformTextureCoordinate(matrix, coordinate),
        transformTextureCoordinateBySpecification(transform, coordinate),
        `${JSON.stringify(transform)} maps ${JSON.stringify(coordinate)}`
      );
    }
  }
});

it('getTextureTransformMatrix maps the KHR_texture_transform example to the lower-left quadrant', () => {
  // The extension's example selects the lower-left quadrant of the image, turned 90 degrees
  // clockwise, so the UVs along v = 0 sample the left edge of that quadrant.
  const matrix = getTextureTransformMatrix({
    offset: [0, 1],
    rotation: Math.PI / 2,
    scale: [0.5, 0.5]
  });
  const expectedCorners: [TextureCoordinate, TextureCoordinate][] = [
    [
      [0, 0],
      [0, 1]
    ],
    [
      [1, 0],
      [0, 0.5]
    ],
    [
      [0, 1],
      [0.5, 1]
    ],
    [
      [1, 1],
      [0.5, 0.5]
    ]
  ];
  for (const [coordinate, expected] of expectedCorners) {
    expectTextureCoordinateCloseTo(
      transformTextureCoordinate(matrix, coordinate),
      expected,
      `corner ${JSON.stringify(coordinate)}`
    );
  }
});
