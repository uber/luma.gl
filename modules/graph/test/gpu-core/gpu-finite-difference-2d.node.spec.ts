import {expect, it} from 'vitest';
// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {
  GPUFiniteDifference2D,
  makeGPUFiniteDifference2DStats
} from '../../src/gpu-core/gpu-finite-difference-2d';
import {getGraphVectorData} from '../../src/gpu-core/graph-vector-view-utils';
import {WgslReflect} from 'wgsl_reflect';
import {getGPUFiniteDifference2DShaderSource} from '../../src/gpu-core/gpu-finite-difference-2d';

it('GPUFiniteDifference2D plans explicit second-order numerical policies', () => {
  expect(
    makeGPUFiniteDifference2DStats({
      width: 12,
      height: 8,
      spacing: [0.25, 0.5],
      operator: 'gradient'
    })
  ).toEqual({
    width: 12,
    height: 8,
    elementCount: 96,
    spacing: [0.25, 0.5],
    operator: 'gradient',
    boundary: 'one-sided',
    stencilOrder: 2,
    inputComponentCount: 1,
    outputComponentCount: 2
  });
  expect(() =>
    makeGPUFiniteDifference2DStats({
      width: 3,
      height: 8,
      spacing: [1, 1],
      operator: 'curl'
    })
  ).toThrow(/at least 4/);
  expect(() =>
    makeGPUFiniteDifference2DStats({
      width: 8,
      height: 8,
      spacing: [0, 1],
      operator: 'laplacian'
    })
  ).toThrow(/positive finite/);
});

it('GPUFiniteDifference2D validates topology and generated WGSL', () => {
  const graph = new GPUCommandGraph(makeSupportDevice());
  const scalarInput = makeView(graph, 'scalar-input', 'float32', 64);
  const scalarOutput = makeView(graph, 'scalar-output', 'float32', 64);
  const vectorInput = makeView(graph, 'vector-input', 'float32x2', 64);
  const vectorOutput = makeView(graph, 'vector-output', 'float32x2', 64);
  const offsetScalarInput = makeView(graph, 'offset-scalar-input', 'float32', 64, 4);
  const offsetVectorInput = makeView(graph, 'offset-vector-input', 'float32x2', 64, 8);
  const offsetScalarOutput = makeView(graph, 'offset-scalar-output', 'float32', 64, 4);
  const offsetVectorOutput = makeView(graph, 'offset-vector-output', 'float32x2', 64, 8);
  const gradient = new GPUFiniteDifference2D({
    input: scalarInput,
    output: vectorOutput,
    width: 8,
    height: 8,
    spacing: [0.25, 0.25],
    operator: 'gradient'
  });
  const curl = new GPUFiniteDifference2D({
    input: vectorInput,
    output: scalarOutput,
    width: 8,
    height: 8,
    spacing: [0.25, 0.25],
    operator: 'curl',
    boundary: 'periodic'
  });
  for (const operation of [gradient, curl]) {
    const source = getGPUFiniteDifference2DShaderSource(
      {
        ...operation,
        input: getGraphVectorData(operation.input)[0],
        output: getGraphVectorData(operation.output)[0]
      },
      {x: 1, y: 1, z: 1}
    );
    expect(new WgslReflect(source).entry.compute.map(entry => entry.name)).toEqual(['main']);
  }
  expect(
    getGPUFiniteDifference2DShaderSource(
      {
        ...gradient,
        input: getGraphVectorData(gradient.input)[0],
        output: getGraphVectorData(gradient.output)[0]
      },
      {x: 1, y: 1, z: 1}
    ),
    'one-sided first derivative is explicit'
  ).toMatch(/-3\.0 \* sampleField/);
  expect(
    getGPUFiniteDifference2DShaderSource(
      {
        ...curl,
        input: getGraphVectorData(curl.input)[0],
        output: getGraphVectorData(curl.output)[0]
      },
      {x: 1, y: 1, z: 1}
    ),
    'periodic wrapping is explicit'
  ).toMatch(/% i32\(WIDTH\)/);
  const offsetGradient = new GPUFiniteDifference2D({
    input: offsetScalarInput,
    output: offsetVectorOutput,
    width: 8,
    height: 8,
    spacing: [0.25, 0.25],
    operator: 'gradient'
  });
  const offsetCurl = new GPUFiniteDifference2D({
    input: offsetVectorInput,
    output: offsetScalarOutput,
    width: 8,
    height: 8,
    spacing: [0.25, 0.25],
    operator: 'curl'
  });
  for (const operation of [offsetGradient, offsetCurl]) {
    const source = getGPUFiniteDifference2DShaderSource(
      {
        ...operation,
        input: getGraphVectorData(operation.input)[0],
        output: getGraphVectorData(operation.output)[0]
      },
      {x: 1, y: 1, z: 1}
    );
    expect(source, 'input offset uses WGSL array elements').toMatch(/INPUT_OFFSET: u32 = 1u/);
    expect(source, 'output offset uses WGSL array elements').toMatch(/OUTPUT_OFFSET: u32 = 1u/);
  }
  expect(
    () =>
      new GPUFiniteDifference2D({
        input: scalarInput,
        output: scalarOutput,
        width: 8,
        height: 8,
        spacing: [1, 1],
        operator: 'gradient'
      })
  ).toThrow(/output/);
});

function makeView(
  graph: GPUCommandGraph,
  id: string,
  format: 'float32' | 'float32x2',
  length: number,
  byteOffset = 0
) {
  const components = format === 'float32' ? 1 : 2;
  const handle = graph.importBuffer({
    id,
    byteLength: byteOffset + length * components * Float32Array.BYTES_PER_ELEMENT,
    usage: Buffer.STORAGE
  });
  return graph.createDataView(handle, {format, length, byteOffset});
}

function makeSupportDevice(): Device {
  return {
    type: 'webgpu',
    limits: {
      maxComputeInvocationsPerWorkgroup: 256,
      maxComputeWorkgroupSizeX: 256,
      maxComputeWorkgroupsPerDimension: 65535,
      maxStorageBufferBindingSize: 1 << 30,
      maxBufferSize: 1 << 30
    }
  } as Device;
}
