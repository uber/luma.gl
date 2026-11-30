// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import type {Buffer} from '@luma.gl/core';
import {GPUGraph, type GraphDataView} from '@luma.gl/graph/gpu-core';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {
  GPUMeshNormals,
  GPUMeshVertexNormals,
  GPUMeshSmoothing,
  GPUMeshTangents,
  gpuMeshFaceNormals,
  gpuMeshVertexNormals
} from '@luma.gl/graph/gpu-geometry';
import {makeSpatialFixture, readFloats} from '../spatial-test-utils';

it('GPU geometry composes area-weighted face and vertex normals with offset views', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 3]),
      4
    );
    const indices = fixture.view(
      'uint32',
      new Uint32Array([0, 1, 2, 0, 3, 1, 0, 0, 0, 0, 1, 99]),
      12
    );
    const faces = fixture.view('float32x3', new Float32Array(12), 4);
    const offsets = fixture.view('uint32', new Uint32Array([0, 2, 4, 5, 6, 6]));
    const incidence = fixture.view('uint32', new Uint32Array([0, 1, 0, 1, 0, 1]));
    const normals = fixture.view('float32x3', new Float32Array(15), 8);
    fixture.graph.add(
      new GPUMeshNormals({
        positions: positions.view,
        indices: indices.view,
        normals: faces.view,
        areaWeighted: true
      })
    );
    fixture.graph.add(
      new GPUMeshVertexNormals({
        faceNormals: faces.view,
        offsets: offsets.view,
        faceIndices: incidence.view,
        normals: normals.view
      })
    );
    await fixture.run();
    expect(await readFloats(faces.buffer, 4)).toEqual([0, 0, 2, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
    const result = await readFloats(normals.buffer, 8);
    const expected = [
      0,
      6 / Math.sqrt(40),
      2 / Math.sqrt(40),
      0,
      6 / Math.sqrt(40),
      2 / Math.sqrt(40),
      0,
      0,
      1,
      0,
      1,
      0,
      0,
      0,
      0
    ];
    result.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 5));

    const graph = new GPUGraph();
    graph.addInput('positions', {type: 'vector', format: 'float32x3'});
    graph.addInput('indices', {type: 'vector', format: 'uint32'});
    graph.addInput('offsets', {type: 'vector', format: 'uint32'});
    graph.addInput('incidence', {type: 'vector', format: 'uint32'});
    graph.add(gpuMeshFaceNormals, {
      positions: 'positions',
      indices: 'indices',
      output: 'faces',
      areaWeighted: true
    });
    graph.add(gpuMeshVertexNormals, {
      faceNormals: 'faces',
      offsets: 'offsets',
      faceIndices: 'incidence',
      output: 'normals'
    });
    const compiled = graph.compile(device, {
      outputs: {normals: {type: 'vector', format: 'float32x3'}}
    });
    const borrow = <Format extends 'float32x3' | 'uint32'>(
      {buffer, view}: {buffer: Buffer; view: GraphDataView<Format>},
      length = view.length
    ) =>
      new GPUVector({
        type: 'data',
        format: view.format,
        data: [new GPUData({buffer, format: view.format, length, byteOffset: view.byteOffset})]
      });
    const inputs = {
      positions: borrow(positions),
      indices: borrow(indices),
      offsets: borrow(offsets),
      incidence: borrow(incidence)
    };
    try {
      expect(() => compiled.prepare({inputs: {...inputs, indices: borrow(indices, 11)}})).toThrow(
        'Invalid derived operation output length'
      );
      const output = await compiled.run({inputs});
      try {
        expect(Object.keys(output)).toEqual(['normals']);
        expect(output.normals.length).toBe(5);
        const namedNormals = await readFloats(output.normals.data[0].buffer as Buffer);
        namedNormals.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 5));
      } finally {
        output.normals.destroy();
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    fixture.destroy();
  }
});

it('GPU geometry normalizes winding and handles empty triangle lists', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view('float32x3', new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0]));
    const indices = fixture.view('uint32', new Uint32Array([0, 2, 1]));
    const normals = fixture.view('float32x3', new Float32Array(3));
    fixture.graph.add(
      new GPUMeshNormals({positions: positions.view, indices: indices.view, normals: normals.view})
    );
    const emptyIndices = fixture.view('uint32', new Uint32Array());
    const emptyNormals = fixture.view('float32x3', new Float32Array());
    expect(
      new GPUMeshNormals({
        positions: positions.view,
        indices: emptyIndices.view,
        normals: emptyNormals.view
      }).getCommandNodes(fixture.graph)
    ).toEqual([]);
    await fixture.run();
    expect(await readFloats(normals.buffer)).toEqual([0, 0, -1]);
  } finally {
    fixture.destroy();
  }
});

it('GPU smoothing preserves pins and isolated vertices across two composed iterations', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 0, 2, 0, 0, 8, 0, 0, 12, 0, 0])
    );
    const offsets = fixture.view('uint32', new Uint32Array([0, 1, 3, 4, 4]));
    const neighbors = fixture.view('uint32', new Uint32Array([1, 0, 2, 1]));
    const pinned = fixture.view('uint32', new Uint32Array([1, 0, 0, 0]));
    const intermediate = fixture.view('float32x3', new Float32Array(12));
    const output = fixture.view('float32x3', new Float32Array(12));
    const common = {
      offsets: offsets.view,
      neighbors: neighbors.view,
      pinned: pinned.view,
      factor: 0.5
    };
    fixture.graph.add(
      new GPUMeshSmoothing({
        ...common,
        id: 'first',
        positions: positions.view,
        output: intermediate.view
      })
    );
    fixture.graph.add(
      new GPUMeshSmoothing({
        ...common,
        id: 'second',
        positions: intermediate.view,
        output: output.view
      })
    );
    await fixture.run();
    expect(await readFloats(intermediate.buffer)).toEqual([0, 0, 0, 3, 0, 0, 5, 0, 0, 12, 0, 0]);
    expect(await readFloats(output.buffer)).toEqual([0, 0, 0, 2.75, 0, 0, 4, 0, 0, 12, 0, 0]);
  } finally {
    fixture.destroy();
  }
});

it('GPU geometry normalizes finite cross products at very large and small scales', async context => {
  const device = await getWebGPUTestDevice('core');
  if (!device) {
    context.skip();
    return;
  }
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 0, 1e10, 0, 0, 0, 1e10, 0, 0, 0, 0, 1e-10, 0, 0, 0, 1e-10, 0])
    );
    const indices = fixture.view('uint32', new Uint32Array([0, 1, 2, 3, 4, 5]));
    const normals = fixture.view('float32x3', new Float32Array(6));
    fixture.graph.add(
      new GPUMeshNormals({positions: positions.view, indices: indices.view, normals: normals.view})
    );
    await fixture.run();
    expect(await readFloats(normals.buffer)).toEqual([0, 0, 1, 0, 0, 1]);
  } finally {
    fixture.destroy();
  }
});

it('GPU tangents compute mirrored frames for offset unindexed views', async context => {
  const device = await getWebGPUTestDevice('core');
  if (!device) {
    context.skip();
    return;
  }
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view('float32x3', new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 4);
    const normals = fixture.view('float32x3', new Float32Array([0, 0, 2, 0, 0, 2, 0, 0, 2]), 8);
    const textureCoordinates = fixture.view('float32x2', new Float32Array([0, 0, -1, 0, 0, 1]), 4);
    const tangents = fixture.view('float32x4', new Float32Array(12), 12);
    fixture.graph.add(
      new GPUMeshTangents({
        positions: positions.view,
        normals: normals.view,
        textureCoordinates: textureCoordinates.view,
        tangents: tangents.view
      })
    );
    await fixture.run();
    expect(await readFloats(tangents.buffer, 12)).toEqual([
      -1, 0, 0, -1, -1, 0, 0, -1, -1, 0, 0, -1
    ]);
  } finally {
    fixture.destroy();
  }
});

it('GPU tangents mark indexed vertices shared across mirrored charts', async context => {
  const device = await getWebGPUTestDevice('core');
  if (!device) {
    context.skip();
    return;
  }
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0])
    );
    const normals = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])
    );
    const textureCoordinates = fixture.view(
      'float32x2',
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 1])
    );
    const tangents = fixture.view('float32x4', new Float32Array(16));
    const indices = fixture.view('uint32', new Uint32Array([0, 1, 2, 1, 0, 3]));
    const offsets = fixture.view('uint32', new Uint32Array([0, 2, 4, 5, 6]));
    const faceIndices = fixture.view('uint32', new Uint32Array([0, 1, 0, 1, 0, 1]));
    fixture.graph.add(
      new GPUMeshTangents({
        positions: positions.view,
        normals: normals.view,
        textureCoordinates: textureCoordinates.view,
        tangents: tangents.view,
        topology: {indices: indices.view, offsets: offsets.view, faceIndices: faceIndices.view}
      })
    );
    await fixture.run();
    expect(await readFloats(tangents.buffer)).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, -1
    ]);
  } finally {
    fixture.destroy();
  }
});
