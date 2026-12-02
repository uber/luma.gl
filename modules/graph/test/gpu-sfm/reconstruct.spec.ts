// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  estimateTwoViewReconstruction,
  reconstructImagePair,
  type FeatureMatch
} from '@luma.gl/graph/gpu-sfm';

const width = 320,
  height = 240;
const intrinsics = [235, 240, 160, 120] as const;
const angle = 0.035;
function makeImages() {
  const views = [0, 1].map(index => ({
    imageId: String(index),
    intrinsics,
    gray: new Float32Array(width * height)
  })) as [
    {imageId: string; intrinsics: typeof intrinsics; gray: Float32Array},
    {imageId: string; intrinsics: typeof intrinsics; gray: Float32Array}
  ];
  const matches: FeatureMatch[] = [];
  let state = 73;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  for (let row = 0; row < 8; row++)
    for (let column = 0; column < 10; column++) {
      const x = 30 + column * 27,
        y = 20 + row * 28,
        depth = 3 + random() * 6;
      const horizontal = ((x + 0.5 - intrinsics[2]) * depth) / intrinsics[0],
        vertical = ((y + 0.5 - intrinsics[3]) * depth) / intrinsics[1];
      const secondDepth = -Math.sin(angle) * horizontal + Math.cos(angle) * depth;
      const secondX =
        (intrinsics[0] * (Math.cos(angle) * horizontal + Math.sin(angle) * depth - 0.42)) /
          secondDepth +
        intrinsics[2];
      const secondY = (intrinsics[1] * vertical) / secondDepth + intrinsics[3];
      matches.push([
        [x + 0.5, y + 0.5],
        [secondX, secondY]
      ]);
      for (let dy = -5; dy <= 5; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          const value = random();
          for (const [index, centerX, centerY] of [
            [0, x, y],
            [1, Math.floor(secondX), Math.floor(secondY)]
          ]) {
            const px = centerX + dx,
              py = centerY + dy;
            if (px >= 0 && px < width && py >= 0 && py < height)
              views[index].gray[py * width + px] = value;
          }
        }
    }
  return {views, matches};
}
it('recovers a calibrated camera and positive-depth points from image pixels', async () => {
  const device = await getWebGPUTestDevice('core');
  if (!device) throw new Error('WebGPU required');
  const {views} = makeImages();
  const result = await reconstructImagePair(device, width, height, views);
  const matrix = result.cameras[1].worldToCamera;
  expect(result.points.length).toBeGreaterThan(30);
  expect(matrix[3]).toBeLessThan(-0.97);
  expect(Math.abs(matrix[2] - Math.sin(angle))).toBeLessThan(0.02);
  expect(
    result.points.every(point => point.position[2] > 0 && point.observations.length === 2)
  ).toBe(true);
});
it('rejects an unobservable baseline and filters inconsistent feature pairs', () => {
  const {views, matches} = makeImages();
  expect(() =>
    estimateTwoViewReconstruction(
      views,
      matches.map(([first]) => [first, first])
    )
  ).toThrow();
  expect(() => estimateTwoViewReconstruction(views, [])).toThrow(/Insufficient/);
  const outliers = matches
    .slice(0, 25)
    .map(([first], index) => [first, matches[(index + 33) % matches.length][1]] as FeatureMatch);
  const result = estimateTwoViewReconstruction(views, [...matches, ...outliers], 0.35);
  expect(result.cameras[1].worldToCamera[3]).toBeCloseTo(-1, 3);
  expect(result.points.length).toBeGreaterThanOrEqual(78);
});
