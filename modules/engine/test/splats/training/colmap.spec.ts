// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {COLMAPSource} from '@loaders.gl/scene/colmap/source';
import type {COLMAPSparseModel} from '@loaders.gl/scene/colmap';
import {loadCOLMAPTrainingInputs} from '@luma.gl/engine/splats/training/colmap';
import {expect, it} from 'vitest';

/** 90-degree rotation around Z, noncontiguous IDs, one untriangulated observation. */
function makeCapture(): COLMAPSparseModel {
  const pointId = 2n ** 60n + 1n;
  return {
    cameras: new Map([
      [5, {id: 5, modelId: 1, model: 'PINHOLE', width: 32, height: 24, parameters: [8, 12, 16, 12]}]
    ]),
    images: new Map([
      [
        27,
        {
          id: 27,
          cameraId: 5,
          name: 'registered.png',
          quaternion: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
          translation: [1, 0, 0],
          imagePoints: Float64Array.of(18, 18, 0, 0),
          point3DIds: BigUint64Array.of(pointId, 2n ** 64n - 1n)
        }
      ]
    ]),
    points3D: new Map([
      [
        pointId,
        {id: pointId, position: [2, 0, 4], color: [0, 0, 0], error: 0, track: Uint32Array.of(27, 0)}
      ]
    ])
  };
}

it('aligns selected camera, landmark measurements and linear photo samples', async () => {
  const raster = new OffscreenCanvas(16, 12);
  const context = raster.getContext('2d')!;
  context.fillStyle = 'rgb(128,64,255)';
  context.fillRect(0, 0, 16, 12);
  const encoded = await raster.convertToBlob();
  const requests: string[] = [];
  const source = new COLMAPSource(makeCapture(), {
    imageBaseUrl: 'https://capture.test/images',
    imageFetch: async url => {
      requests.push(String(url));
      return new Response(encoded);
    }
  });
  const {reconstruction, photos} = await loadCOLMAPTrainingInputs(source, {
    imageIds: [27],
    width: 16,
    height: 6
  });
  expect(requests).toEqual(['https://capture.test/images/registered.png']);
  expect(reconstruction.points).toEqual([
    {position: [2, 0, 4], observations: [{imageId: '27', pixel: [9, 4.5]}]}
  ]);
  const [camera] = reconstruction.cameras;
  expect(camera.imageId).toBe('27');
  expect(camera.intrinsics).toEqual([4, 3, 8, 3]);
  const expected = [0, -1, 0, 1, 1, 0, 0, 0, 0, 0, 1, 0];
  camera.worldToCamera.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 8));
  expect(photos[0].imageId).toBe('27');
  expect(photos[0].rgba.length).toBe(16 * 6 * 4);
  expect(photos[0].rgba[0]).toBeCloseTo(0.21586, 5);
  expect(photos[0].rgba[1]).toBeCloseTo(0.051269, 5);
  expect(Array.from(photos[0].rgba.slice(2, 4))).toEqual([1, 1]);
});

it('rejects unsupported distortion and unknown IDs before requesting photos', async () => {
  const model = makeCapture();
  model.cameras.get(5)!.model = 'OPENCV';
  const source = new COLMAPSource(model, {
    imageBaseUrl: 'https://capture.test',
    imageFetch: async () => {
      throw new Error('unexpected fetch');
    }
  });
  await expect(
    loadCOLMAPTrainingInputs(source, {imageIds: [27], width: 16, height: 6})
  ).rejects.toThrow(/Undistort/);
  await expect(
    loadCOLMAPTrainingInputs(source, {imageIds: [1], width: 16, height: 6})
  ).rejects.toThrow(/Missing COLMAP/);
});
