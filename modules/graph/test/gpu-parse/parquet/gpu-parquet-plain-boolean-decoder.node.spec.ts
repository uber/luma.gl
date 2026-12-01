// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {
  GPUParquetPlainBooleanDecoder,
  getGPUParquetPlainBooleanShaderSource
} from '@luma.gl/graph/gpu-parse';
import {GPUCommandGraph} from '../../../src/gpu-core/gpu-command-graph';
import {expect, it} from 'vitest';
import {WgslReflect} from 'wgsl_reflect';

it('GPUParquetPlainBooleanDecoder emits LSB-first boolean unpacking WGSL', () => {
  const graph = new GPUCommandGraph(makeSupportDevice());
  const inputHandle = graph.importBuffer({id: 'input', byteLength: 8, usage: Buffer.STORAGE});
  const outputHandle = graph.importBuffer({id: 'output', byteLength: 160, usage: Buffer.STORAGE});
  const decoder = new GPUParquetPlainBooleanDecoder({
    input: graph.createDataView(inputHandle, {format: 'uint32', length: 2}),
    output: graph.createDataView(outputHandle, {format: 'uint32', length: 40}),
    valueCount: 40
  });
  const source = getGPUParquetPlainBooleanShaderSource(decoder, {x: 1, y: 1, z: 1});
  expect(new WgslReflect(source).entry.compute.map(entry => entry.name)).toEqual(['main']);
  expect(source).toMatch(/valueIndex \/ 32u/);
  expect(source).toMatch(/valueIndex & 31u/);
  expect(() => decoder.addToGraph(graph)).not.toThrow();
});

function makeSupportDevice(): Device {
  return {
    type: 'webgpu',
    isLost: false,
    features: new Set(),
    wgslLanguageFeatures: new Set(),
    info: {},
    limits: {
      maxBufferSize: 256 * 1024 * 1024,
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxComputeInvocationsPerWorkgroup: 256,
      maxComputeWorkgroupSizeX: 256,
      maxComputeWorkgroupSizeY: 256,
      maxComputeWorkgroupsPerDimension: 65_535
    }
  } as Device;
}
