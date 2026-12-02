// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {
  estimateMultiViewReconstruction,
  type ImagePairMatches,
  type SparseCamera
} from '@luma.gl/graph/gpu-sfm';
import {projectMeasurement} from '../../src/gpu-sfm/camera-math';

it('registers five calibrated views, extends tracks and reports a disconnected camera', () => {
  const cameras: SparseCamera[] = Array.from({length: 6}, (_, index) => {
    const angle = index * 0.025,
      cosine = Math.cos(angle),
      sine = Math.sin(angle);
    const center = index * 0.4;
    return {
      imageId: String(index),
      intrinsics: [380, 365, 320, 240],
      worldToCamera: [
        cosine,
        0,
        sine,
        -cosine * center,
        0,
        1,
        0,
        0,
        -sine,
        0,
        cosine,
        sine * center
      ]
    };
  });
  let seed = 422;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const points = Array.from({length: 120}, () => [
    4 * random() - 1.5,
    2 * random() - 1,
    3 + 4 * random()
  ]);
  const pairs: ImagePairMatches[] = [];
  for (let index = 0; index < 4; index++) {
    const first = cameras[index],
      second = cameras[index + 1];
    // Later views reveal landmarks that were invisible in the seed pair.
    const visible = points.slice(index * 15, index * 15 + (index === 0 ? 65 : 55));
    const matches = visible.map(position => {
      const [firstX, firstY] = projectMeasurement(first, position);
      const [secondX, secondY] = projectMeasurement(second, position);
      return [
        [firstX, firstY],
        [secondX, secondY]
      ] as [[number, number], [number, number]];
    });
    pairs.push({imageIds: [first.imageId, second.imageId], matches});
  }
  // The seed cameras share these tracks indirectly through a third image only.
  const indirectPairs: ImagePairMatches[] = [
    [0, 2],
    [1, 2]
  ].map(([left, right]) => ({
    imageIds: [String(left), String(right)],
    matches: points.slice(70, 100).map(point => {
      const [firstX, firstY] = projectMeasurement(cameras[left], point);
      const [secondX, secondY] = projectMeasurement(cameras[right], point);
      return [
        [firstX, firstY],
        [secondX, secondY]
      ];
    })
  }));
  expect(
    estimateMultiViewReconstruction(cameras.slice(0, 3), [pairs[0], ...indirectPairs], 0.5)
      .unregisteredImageIds
  ).toEqual([]);
  const views = cameras.map(camera => ({...camera, gray: new Float32Array(1)}));
  const result = estimateMultiViewReconstruction(views, pairs, 0.5);
  for (const camera of result.cameras) expect(camera).not.toHaveProperty('gray');
  expect(result.unregisteredImageIds).toEqual(['5']);
  expect(result.cameras.map(camera => camera.imageId)).toEqual(['0', '1', '2', '3', '4']);
  expect(result.points.length).toBeGreaterThan(90);
  for (const estimated of result.cameras) {
    const truth = cameras[Number(estimated.imageId)].worldToCamera;
    estimated.worldToCamera.forEach((value, index) =>
      expect(value).toBeCloseTo(truth[index] * (index % 4 === 3 ? 2.5 : 1), 4)
    );
  }
  for (const point of result.points) {
    for (const observation of point.observations) {
      const camera = result.cameras.find(view => view.imageId === observation.imageId)!;
      const [x, y] = projectMeasurement(camera, point.position);
      expect(Math.hypot(x - observation.pixel[0], y - observation.pixel[1])).toBeLessThan(0.01);
    }
  }
});
