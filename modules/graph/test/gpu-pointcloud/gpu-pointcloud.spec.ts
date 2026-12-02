// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {gpuCompact} from '../../src/gpu-core/gpu-compaction-operation';
import {type GPUGraphDataView} from '../../src/gpu-core/gpu-command-graph';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {
  GPUPointCloudVoxelDownsample,
  gpuPointCloudRadiusFilter,
  gpuPointCloudVoxelDownsample
} from '@luma.gl/graph/gpu-pointcloud';
import {makeSpatialFixture, readFloats, readIntegers} from '../spatial-test-utils';

it('GPU voxel sampling selects stable IDs, ignores outside points, and resets each encoding', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([
        0.2,
        0,
        0,
        0.8,
        0,
        0,
        1.1,
        0,
        0,
        2,
        0,
        0,
        -1,
        0,
        0,
        NaN,
        0,
        0,
        Infinity,
        0,
        0
      ]),
      4
    );
    const representatives = fixture.view('uint32', new Uint32Array(3), 8);
    const counts = fixture.view('uint32', new Uint32Array(3), 4);
    const output = fixture.view('float32x3', new Float32Array(9), 12);
    fixture.graph.add(
      gpuPointCloudVoxelDownsample.commands({
        positions: positions.view,
        representatives: representatives.view,
        counts: counts.view,
        output: output.view,
        origin: [0, 0, 0],
        voxelSize: 1,
        gridSize: [3, 1, 1]
      })
    );
    await fixture.run(2);
    expect(await readIntegers(representatives.buffer, 8)).toEqual([0, 2, 3]);
    expect(await readIntegers(counts.buffer, 4)).toEqual([2, 1, 1]);
    const result = await readFloats(output.buffer, 12);
    [0.2, 0, 0, 1.1, 0, 0, 2, 0, 0].forEach((value, index) =>
      expect(result[index]).toBeCloseTo(value)
    );
    positions.buffer.write(
      new Float32Array([3, 0, 0, 3, 0, 0, 3, 0, 0, 3, 0, 0, -1, 0, 0, NaN, 0, 0, Infinity, 0, 0]),
      4
    );
    await fixture.run();
    expect(await readIntegers(representatives.buffer, 8)).toEqual([
      0xffffffff, 0xffffffff, 0xffffffff
    ]);
    expect(await readIntegers(counts.buffer, 4)).toEqual([0, 0, 0]);
    expect(await readFloats(output.buffer, 12)).toEqual(new Array(9).fill(0));
  } finally {
    fixture.destroy();
  }
});

it('GPU radius filtering matches a CPU oracle, including duplicates and inclusive boundaries', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const source = [4, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, NaN, 0, 0, 0.5, 0, 0];
    const valid = [1, 1, 1, 1, 1, 0];
    const positions = fixture.view('float32x3', new Float32Array(source), 8);
    const validity = fixture.view('uint32', new Uint32Array(valid));
    const counts = fixture.view('uint32', new Uint32Array(6));
    const mask = fixture.view('uint32', new Uint32Array(6));
    const sourceIds = fixture.view('uint32', Uint32Array.of(1, 12, 8, 90, 2, 3));
    fixture.graph.add(
      gpuPointCloudRadiusFilter.commands({
        positions: positions.view,
        validity: validity.view,
        radius: 1,
        minimumNeighbors: 2,
        counts: counts.view,
        mask: mask.view
      })
    );
    await fixture.run();
    const expected = valid.map((flag, row) => {
      let count = 0;
      for (let neighbor = 0; neighbor < valid.length; neighbor++) {
        const distance = Math.hypot(
          ...[0, 1, 2].map(axis => source[row * 3 + axis] - source[neighbor * 3 + axis])
        );
        if (flag && valid[neighbor] && row !== neighbor && distance <= 1) count++;
      }
      return count;
    });
    expect(await readIntegers(counts.buffer)).toEqual(expected);
    expect(await readIntegers(mask.buffer)).toEqual([0, 1, 1, 1, 0, 0]);

    const graph = new GPUGraph();
    graph.addInput('positions', {type: 'vector', format: 'float32x3'});
    graph.addInput('validity', {type: 'vector', format: 'uint32'});
    graph.addInput('sourceIds', {type: 'vector', format: 'uint32'});
    graph
      .add(gpuPointCloudRadiusFilter, {
        positions: 'positions',
        validity: 'validity',
        radius: 1,
        minimumNeighbors: 2,
        counts: 'counts',
        mask: 'mask'
      })
      .add(gpuCompact, {input: 'sourceIds', flags: 'mask', output: 'selected', count: 'count'})
      .add(gpuPointCloudVoxelDownsample, {
        positions: 'positions',
        mask: 'mask',
        origin: [0, 0, 0],
        gridSize: [5, 1, 1],
        voxelSize: 1,
        representatives: 'representatives',
        counts: 'populations',
        output: 'samples'
      });
    const compiled = graph.compile(device, {
      outputs: {
        counts: {type: 'vector', format: 'uint32'},
        selected: {type: 'vector', format: 'uint32'},
        representatives: {type: 'vector', format: 'uint32'},
        populations: {type: 'vector', format: 'uint32'},
        samples: {type: 'vector', format: 'float32x3'}
      }
    });
    const borrow = <Format extends 'float32x3' | 'uint32'>({
      buffer,
      view
    }: {
      buffer: Buffer;
      view: GPUGraphDataView<Format>;
    }) =>
      new GPUVector({
        type: 'data',
        format: view.format,
        data: [
          new GPUData({
            buffer,
            format: view.format,
            length: view.length,
            byteOffset: view.byteOffset
          })
        ]
      });
    try {
      const results = await compiled.run({
        inputs: {
          positions: borrow(positions),
          validity: borrow(validity),
          sourceIds: borrow(sourceIds)
        }
      });
      try {
        expect(Object.keys(results)).toEqual([
          'counts',
          'selected',
          'representatives',
          'populations',
          'samples'
        ]);
        const buffer = (vector: GPUVector) => vector.data[0].buffer as Buffer;
        expect(await readIntegers(buffer(results.counts))).toEqual(expected);
        expect((await readIntegers(buffer(results.selected))).slice(0, 3)).toEqual([12, 8, 90]);
        expect(await readIntegers(buffer(results.representatives))).toEqual([
          1, 2, 0xffffffff, 0xffffffff, 0xffffffff
        ]);
        expect(await readIntegers(buffer(results.populations))).toEqual([1, 2, 0, 0, 0]);
        expect((await readFloats(buffer(results.samples))).slice(0, 6)).toEqual([0, 0, 0, 1, 0, 0]);
      } finally {
        for (const result of Object.values(results)) result.destroy();
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    fixture.destroy();
  }
});

it('GPU empty clouds clear voxel outputs and compose into radius filtering', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view('float32x3', new Float32Array());
    const representatives = fixture.view('uint32', new Uint32Array([42]));
    const counts = fixture.view('uint32', new Uint32Array([42]));
    const output = fixture.view('float32x3', new Float32Array([9, 9, 9]));
    const mask = fixture.view('uint32', new Uint32Array(1));
    fixture.graph.add(
      new GPUPointCloudVoxelDownsample({
        positions: positions.view,
        representatives: representatives.view,
        counts: counts.view,
        output: output.view,
        origin: [0, 0, 0],
        voxelSize: 1,
        gridSize: [1, 1, 1]
      })
    );
    fixture.graph.add(gpuPointCloudRadiusFilter, {
      id: 'radius',
      positions: output.view,
      validity: counts.view,
      mask: mask.view,
      radius: 1,
      minimumNeighbors: 0
    });
    const filtered = fixture.graph.getContribution('radius', gpuPointCloudRadiusFilter);
    expect(filtered.mask).toBe(mask.view);
    expect(filtered.counts.buffer.transient).toBe(true);
    await fixture.run();
    expect(await readIntegers(counts.buffer)).toEqual([0]);
    expect(await readIntegers(representatives.buffer)).toEqual([0xffffffff]);
    expect(await readFloats(output.buffer)).toEqual([0, 0, 0]);
    expect(await readIntegers(mask.buffer)).toEqual([0]);
  } finally {
    fixture.destroy();
  }
});
