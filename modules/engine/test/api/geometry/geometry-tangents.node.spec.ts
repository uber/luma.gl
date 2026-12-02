// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {
  CubeGeometry,
  Geometry,
  makeGeometryWithTangents,
  makeInterleavedGeometry
} from '@luma.gl/engine/api';

it('adds packed tangents before interleaving an indexed primitive', () => {
  const cube = new CubeGeometry();
  const result = makeGeometryWithTangents(cube);
  expect(cube.attributes['TANGENT']).toBeUndefined();
  expect(result.indices?.value).toBe(cube.indices?.value);
  expect(result.attributes['POSITION']?.value).toBe(cube.attributes['POSITION']?.value);
  expect(result.attributes['TANGENT']?.value.length).toBe(24 * 4);
  expect(result.vertexCount).toBe(cube.vertexCount);
  expect(makeGeometryWithTangents(result)).toBe(result);
  expect(
    makeInterleavedGeometry(result).bufferLayout[0].attributes?.some(
      attribute => attribute.attribute === 'TANGENT' && attribute.format === 'float32x4'
    )
  ).toBe(true);
});

it('preserves custom layouts and legacy names and computes mirrored handedness', () => {
  const geometry = new Geometry({
    topology: 'triangle-list',
    attributes: {
      positions: {size: 3, value: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0)},
      normals: {size: 3, value: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1)},
      texCoords: {size: 2, value: Float32Array.of(0, 0, -1, 0, 0, 1)},
      extra: {size: 1, constant: true, value: Float32Array.of(1)}
    },
    bufferLayout: [{name: 'positions', format: 'float32x3'}]
  });
  const result = makeGeometryWithTangents(geometry);
  expect(result.attributes['POSITION']).toBeUndefined();
  expect(result.bufferLayout[0]).toBe(geometry.bufferLayout[0]);
  expect(geometry.bufferLayout).toHaveLength(1);
  const tangent = result.attributes['TANGENT']!.value;
  for (let index = 0; index < 3; index++) {
    expect(tangent[index * 4]).toBe(-1);
    expect(Math.abs(tangent[index * 4 + 1]) + Math.abs(tangent[index * 4 + 2])).toBe(0);
    expect(tangent[index * 4 + 3]).toBe(-1);
  }
});

it('retains authored legacy tangents without requiring generation inputs', () => {
  const geometry = new Geometry({
    topology: 'triangle-list',
    attributes: {tangents: {size: 4, value: Float32Array.of(1, 0, 0, -1)}}
  });
  expect(makeGeometryWithTangents(geometry)).toBe(geometry);
});

it('uses the drawn triangles when index storage includes unused primitives', () => {
  const geometry = new Geometry({
    topology: 'triangle-list',
    vertexCount: 3,
    indices: Uint16Array.of(0, 1, 2, 0, 1, 3),
    attributes: {
      POSITION: {size: 3, value: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0)},
      NORMAL: {size: 3, value: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)},
      TEXCOORD_0: {size: 2, value: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 1)}
    }
  });
  const result = makeGeometryWithTangents(geometry);
  expect(result.attributes['TANGENT']!.value.slice(0, 4)).toEqual(Float32Array.of(1, 0, 0, 1));
  expect(result.indices?.value).toBe(geometry.indices?.value);
  expect(result.vertexCount).toBe(3);
});
