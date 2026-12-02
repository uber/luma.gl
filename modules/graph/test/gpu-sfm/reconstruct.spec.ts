// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  estimateTwoViewReconstruction,
  matchImagePair,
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

it('recovers pose from noisy measurements with unequal focal lengths and outliers', () => {
  const {views, matches} = makeImages();
  const calibration = [940, 120, 160, 120] as const;
  const cameras = [
    {...views[0], intrinsics: calibration},
    {...views[1], intrinsics: calibration}
  ] as const;
  let seed = 231;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  }
  const noisy = matches.map(
    match =>
      match.map(([x, y]) => [
        160 + (x - 160) * 4 + noise(),
        120 + (y - 120) / 2 + noise()
      ]) as FeatureMatch
  );
  const outliers = noisy
    .slice(0, 16)
    .map(([first], index) => [first, noisy[index + 28][1]] as FeatureMatch);
  const result = estimateTwoViewReconstruction(cameras, [...noisy, ...outliers], 1);
  expect(result.points.length).toBeGreaterThan(65);
  const pose = result.cameras[1].worldToCamera;
  expect(Math.acos(Math.min(1, -pose[3]))).toBeLessThan(0.08);
  const trace =
    Math.cos(angle) * (pose[0] + pose[10]) + pose[5] + Math.sin(angle) * (pose[2] - pose[8]);
  expect(Math.acos(Math.min(1, (trace - 1) / 2))).toBeLessThan(0.025);
  for (const point of result.points) {
    for (const [index, camera] of result.cameras.entries()) {
      const projected = [0, 1, 2].map(row =>
        point.position.reduce(
          (sum, value, column) => sum + value * camera.worldToCamera[4 * row + column],
          camera.worldToCamera[4 * row + 3]
        )
      );
      const [x, y] = point.observations[index].pixel;
      expect(
        Math.hypot(
          (940 * projected[0]) / projected[2] + 160 - x,
          (120 * projected[1]) / projected[2] + 120 - y
        )
      ).toBeLessThanOrEqual(2);
    }
  }
});

it('matches pyramid levels in original coordinates within a bounded displacement', async () => {
  const device = await getWebGPUTestDevice('core');
  if (!device) throw new Error('WebGPU required');
  const {views} = makeImages();
  const imageWidth = 319,
    imageHeight = 237;
  const cropped = Float32Array.from(
    {length: imageWidth * imageHeight},
    (_, index) => views[0].gray[Math.floor(index / imageWidth) * width + (index % imageWidth)]
  );
  const shifted = new Float32Array(cropped.length);
  for (let row = 0; row < imageHeight; row++)
    shifted.set(
      cropped.subarray(row * imageWidth, row * imageWidth + imageWidth - 8),
      row * imageWidth + 8
    );
  const bounded = await matchImagePair(device, imageWidth, imageHeight, [cropped, shifted], {
    pyramidLevels: 3,
    maxDisplacementPixels: 12
  });
  expect(
    bounded.every(
      ([first, second]) =>
        Math.abs(first[0] - second[0]) <= 12 && Math.abs(first[1] - second[1]) <= 12
    )
  ).toBe(true);
  const correct = bounded.filter(
    ([first, second]) => second[0] - first[0] === 8 && first[1] === second[1]
  );
  expect(correct.length).toBeGreaterThan(40);
  expect(correct.some(([first]) => Number.isInteger(first[0]))).toBe(true);
});

it('matches fine features to a coarser level after a twofold zoom', async () => {
  const device = await getWebGPUTestDevice('core');
  if (!device) throw new Error('WebGPU required');
  const {views} = makeImages();
  const original = views[0].gray;
  const zoomed = Float32Array.from(
    {length: width * height},
    (_, index) =>
      original[Math.floor(Math.floor(index / width) / 2) * width + Math.floor((index % width) / 2)]
  );
  const matches = await matchImagePair(device, width, height, [original, zoomed], {
    pyramidLevels: 2,
    maxDisplacementPixels: 180
  });
  // Level zero has half-integer centers. Level one has odd integer centers.
  const crossLevel = matches.filter(
    ([[leftX, leftY], [rightX, rightY]]) =>
      !Number.isInteger(leftX) && rightX === 2 * leftX && rightY === 2 * leftY
  );
  expect(crossLevel.length).toBeGreaterThan(8);
});
