// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Geometry} from '@luma.gl/engine/api';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, it} from 'vitest';
import {
  makeEmitterDistribution,
  type EmitterAreaCache
} from '../../src/engine/ray-tracing-emitter-distribution';
import type {SceneSurface} from '../../src/engine/scene-renderer';

const geometry = new Geometry({
  topology: 'triangle-list',
  attributes: {POSITION: {size: 3, value: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])}}
});
const surface: SceneSurface = {
  id: 'light',
  geometry,
  material: {id: 'emissive', uniforms: {emissiveFactor: [1, 1, 1]}},
  transforms: [new Matrix4(), new Matrix4().scale([2, 3, 1])]
};

it('preserves empty and uniform selection without reading geometry', () => {
  expect(makeEmitterDistribution([])).toEqual([]);
  expect(makeEmitterDistribution([3, 7])).toEqual([
    {probability: 0.5, cumulative: 0.5},
    {probability: 0.5, cumulative: 1}
  ]);
});

it('weights transformed world area and compensates the estimator by selection probability', () => {
  const distribution = makeEmitterDistribution([0, 1], {
    surfaces: [surface],
    emitterSelection: 'power'
  });
  expect(distribution[0].probability).toBeCloseTo(0.99 / 7 + 0.005, 6);
  expect(distribution[1].probability).toBeCloseTo((0.99 * 6) / 7 + 0.005, 6);
  const contributions = [0.5, 3];
  const expectation = distribution.reduce(
    (total, entry, index) => total + (entry.probability * contributions[index]) / entry.probability,
    0
  );
  expect(expectation).toBeCloseTo(3.5, 8);
  const variance = distribution.reduce(
    (total, entry, index) =>
      total + entry.probability * (contributions[index] / entry.probability - expectation) ** 2,
    0
  );
  expect(variance).toBeLessThan(0.01);
});

it('uses luminance and emission strength, with nonzero probability for dim emitters', () => {
  const distribution = makeEmitterDistribution([0, 1], {
    emitterSelection: 'power',
    surfaces: [
      {...surface, transforms: [new Matrix4()]},
      {
        ...surface,
        id: 'dim',
        transforms: [new Matrix4()],
        material: {id: 'dim', uniforms: {emissiveFactor: [1, 1, 1], emissiveStrength: 0}}
      }
    ]
  });
  expect(distribution[0].probability).toBeCloseTo(0.995, 6);
  expect(distribution[1].probability).toBeCloseTo(0.005, 6);
  expect(distribution[1].cumulative).toBe(1);
});

it('weights uniform-scale analytic spheres by area and falls back for degenerate meshes', () => {
  const distribution = makeEmitterDistribution([0, 1], {
    surfaces: [{...surface, transforms: [new Matrix4(), new Matrix4().scale(2)]}],
    primitives: {light: {type: 'sphere', radius: 1}},
    emitterSelection: 'power'
  });
  expect(distribution[0].probability).toBeCloseTo(0.99 / 5 + 0.005, 6);
  const degenerate = new Geometry({
    topology: 'triangle-list',
    attributes: {POSITION: {size: 3, value: new Float32Array(9)}}
  });
  expect(
    makeEmitterDistribution([0, 1], {
      surfaces: [{...surface, geometry: degenerate}],
      emitterSelection: 'power'
    })
  ).toEqual(makeEmitterDistribution([0, 1]));
});

it('keeps large float32 CDFs monotone and probabilities equal to uploaded intervals', () => {
  const distribution = makeEmitterDistribution(Array.from({length: 100000}, (_, index) => index));
  let previous = 0;
  for (const entry of distribution) {
    expect(entry.probability).toBeGreaterThan(0);
    expect(entry.probability).toBe(entry.cumulative - previous);
    expect(entry.cumulative).toBeLessThanOrEqual(1);
    previous = entry.cumulative;
  }
  expect(previous).toBe(1);
});

it('protects dim intervals near one in a concentrated power distribution', () => {
  const transforms = Array.from({length: 100000}, (_, index) =>
    index === 0 ? new Matrix4().scale(100000) : new Matrix4()
  );
  const distribution = makeEmitterDistribution(
    transforms.map((_, index) => index),
    {surfaces: [{...surface, transforms}], emitterSelection: 'power'}
  );
  expect(distribution[0].probability).toBeGreaterThan(0.95);
  let previous = 0;
  for (const entry of distribution) {
    expect(entry.probability).toBeGreaterThan(0);
    expect(entry.probability).toBe(entry.cumulative - previous);
    expect(entry.cumulative).toBeLessThanOrEqual(1);
    previous = entry.cumulative;
  }
  expect(previous).toBe(1);
});

it('reuses areas for unchanged emitters, invalidates geometry/transforms and prunes removed placements', () => {
  const cache: EmitterAreaCache = new Map();
  const settings = {surfaces: [surface], emitterSelection: 'power' as const};
  makeEmitterDistribution([0, 1], settings, cache);
  const original = cache.get('light:0');
  makeEmitterDistribution(
    [0, 1],
    {
      ...settings,
      surfaces: [{...surface, material: {id: 'changed', uniforms: {emissiveFactor: [2, 1, 1]}}}]
    },
    cache
  );
  expect(cache.get('light:0')).toBe(original);
  makeEmitterDistribution(
    [0, 1],
    {
      ...settings,
      surfaces: [{...surface, transforms: [new Matrix4().scale(2), surface.transforms[1]]}]
    },
    cache
  );
  expect(cache.get('light:0')).not.toBe(original);
  expect(cache.get('light:0')?.area).toBe(2);
  const transformed = cache.get('light:0');
  makeEmitterDistribution(
    [0, 1],
    {...settings, surfaces: [{...surface, geometryVersion: 1}]},
    cache
  );
  expect(cache.get('light:0')).not.toBe(transformed);
  makeEmitterDistribution([1], settings, cache);
  expect(cache.has('light:0')).toBe(false);
  makeEmitterDistribution([], settings, cache);
  expect(cache.size).toBe(0);
});
