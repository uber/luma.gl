// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import * as engine from '@luma.gl/engine/api';
import * as execution from '@luma.gl/graph/gpu-graph';
import * as dynamic from '@luma.gl/core/dynamic';
import * as data from '@luma.gl/graph/gpu-data';

it('engine compatibility exports share execution constructors with graph', () => {
  for (const name of ['DynamicBuffer', 'DynamicTexture'] as const) {
    expect(engine[name]).toBe(dynamic[name]);
  }
  for (const name of ['Kernel', 'RenderKernel'] as const) {
    expect(execution[name]).toBeTypeOf('function');
    expect(name in engine).toBe(false);
  }
  expect(engine.Model.prototype).toBeInstanceOf(engine.GPUVectorModel);
});

it('TableTransform belongs to engine/tables without a graph re-export', async () => {
  const tables = await import('@luma.gl/engine/tables');
  const graphTables = await import('@luma.gl/graph/gpu-data');
  expect(tables.TableTransform.prototype).toBeInstanceOf(engine.BufferTransform);
  expect('TableTransform' in graphTables).toBe(false);
});

it('model-based transform adapters belong to engine', () => {
  for (const name of ['BufferTransform', 'TextureTransform'] as const) {
    expect(engine[name]).toBeTypeOf('function');
    expect(name in execution).toBe(false);
  }
});

it('vector rendering APIs belong to engine', () => {
  for (const name of [
    'GPUVectorModel',
    'GPUVectorGeometry',
    'getGPUVectorModelBatches',
    'validateGPUVectorBatchStructure'
  ] as const) {
    expect(engine[name]).toBeTypeOf('function');
    expect(name in execution).toBe(false);
    expect(name in data).toBe(false);
  }
});

it('shader-module convenience APIs belong to engine', () => {
  for (const name of ['Computation', 'ShaderInputs'] as const) {
    expect(engine[name]).toBeTypeOf('function');
    expect(name in execution).toBe(false);
  }
});
