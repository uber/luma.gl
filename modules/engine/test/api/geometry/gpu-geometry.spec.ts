// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {expect, it} from 'vitest';
import {
  ConeGeometry,
  CubeGeometry,
  CylinderGeometry,
  IcoSphereGeometry,
  PlaneGeometry,
  SphereGeometry,
  TruncatedConeGeometry
} from '@luma.gl/engine/api';
import {makeGPUGeometry} from '../../../src/api/geometry/gpu-geometry';
import {getWebGLTestDevice} from '@luma.gl/core/test-utils';

const BUILT_IN_GEOMETRY_TESTS = [
  {name: 'ConeGeometry', Geometry: ConeGeometry},
  {name: 'CubeGeometry', Geometry: CubeGeometry},
  {name: 'CylinderGeometry', Geometry: CylinderGeometry},
  {name: 'IcoSphereGeometry', Geometry: IcoSphereGeometry},
  {name: 'PlaneGeometry', Geometry: PlaneGeometry},
  {name: 'SphereGeometry', Geometry: SphereGeometry},
  {name: 'TruncatedConeGeometry', Geometry: TruncatedConeGeometry}
];

it('makeGPUGeometry interleaves built-in geometry attributes', async () => {
  const device = await getWebGLTestDevice();

  for (const {name, Geometry} of BUILT_IN_GEOMETRY_TESTS) {
    const geometry = new Geometry();
    const gpuGeometry = makeGPUGeometry(device, geometry);
    const bufferLayout = gpuGeometry.bufferLayout[0];

    expect(Object.keys(gpuGeometry.attributes), `${name}: has one vertex buffer`).toEqual([
      'geometry'
    ]);
    expect(gpuGeometry.bufferLayout.length, `${name}: has one buffer layout`).toBe(1);
    expect(bufferLayout.name, `${name}: buffer layout is named geometry`).toBe('geometry');
    expect(
      bufferLayout.attributes?.length,
      `${name}: buffer layout maps geometry attributes`
    ).toBeTruthy();
    expect(Boolean(gpuGeometry.indices), `${name}: preserves indexed storage`).toBe(
      Boolean(geometry.indices)
    );

    gpuGeometry.destroy();
  }
});

it('makeGPUGeometry interleaves cube geometry into one vertex buffer', async () => {
  const device = await getWebGLTestDevice();
  const gpuGeometry = makeGPUGeometry(device, new CubeGeometry({indices: true}));

  expect(gpuGeometry.bufferLayout).toEqual([
    {
      name: 'geometry',
      stepMode: 'vertex',
      byteStride: 36,
      attributes: [
        {attribute: 'positions', format: 'float32x3', byteOffset: 0},
        {attribute: 'normals', format: 'float32x3', byteOffset: 12},
        {attribute: 'texCoords', format: 'float32x2', byteOffset: 24},
        {attribute: 'faceIndex', format: 'uint32', byteOffset: 32}
      ]
    }
  ]);
  expect(gpuGeometry.attributes.geometry.byteLength, 'cube has one interleaved vertex buffer').toBe(
    24 * 36
  );
  expect(gpuGeometry.vertexCount, 'indexed cube draw count is preserved').toBe(36);
  expect(gpuGeometry.indices, 'indexed cube keeps index buffer').toBeTruthy();

  gpuGeometry.destroy();
});

it('makeGPUVectorGeometry owns uploaded interleaved and index buffers', async () => {
  const {makeGPUVectorGeometry} = await import('@luma.gl/engine/api');
  const device = await getWebGLTestDevice();
  const source = new CubeGeometry({indices: true});
  const geometry = makeGPUVectorGeometry(device, source);
  const vector = geometry.attributes['geometry'];
  if (!vector || !('data' in vector)) throw new Error('Expected geometry vector');
  const vertexBuffer = vector.data[0]!.buffer;
  const indexBuffer = geometry.indices!.data[0]!.buffer;

  expect(Object.keys(geometry.attributes)).toEqual(['geometry']);
  expect(geometry.bufferLayout![0].attributes!.length).toBe(4);
  expect(geometry.vertexCount).toBe(source.vertexCount);
  expect(geometry.topology).toBe(source.topology);
  if (!(vertexBuffer instanceof Buffer) || !(indexBuffer instanceof Buffer))
    throw new Error('Expected buffers');
  expect(vertexBuffer.destroyed).toBe(false);
  geometry.destroy();
  expect(vertexBuffer.destroyed).toBe(true);
  expect(indexBuffer.destroyed).toBe(true);
});
