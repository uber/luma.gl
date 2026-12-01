// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {describe, expect, it} from 'vitest';
import {GPUCommandGraph, GPUGraphDataView} from '@luma.gl/graph/gpu-graph';
import {GPUCommandGraphInspector} from '@luma.gl/graph/gpu-graph/diagnostics';
import {
  GPUCommandGraph as CoreGPUGraph,
  GPUGraphDataView as CoreGraphDataView
} from '../src/gpu-core/gpu-command-graph';
import {GPUCommandGraphInspector as CoreInspector} from '../src/gpu-core/gpu-command-graph-inspector';
import * as graph from '@luma.gl/graph/gpu-graph';
import * as coreGraph from '../src/gpu-core';

describe('GPU Graph package entry points', () => {
  it('shares scheduler, resource handles, and diagnostics across entry points', () => {
    expect(GPUCommandGraph).toBe(CoreGPUGraph);
    expect(GPUGraphDataView).toBe(CoreGraphDataView);
    expect(GPUCommandGraphInspector).toBe(CoreInspector);
  });

  it('shares semantic authoring constructors and distinguishes command execution', () => {
    expect(graph.GPUGraph).toBe(coreGraph.GPUGraph);
    expect(graph.GPUGraphCompiler).toBe(coreGraph.GPUGraphCompiler);
    expect(graph.GPUGraphVector).toBe(coreGraph.GPUGraphVector);
    expect(graph.GPUGraphTexture).toBe(coreGraph.GPUGraphTexture);
    expect(graph.GPUGraph).not.toBe(graph.GPUCommandGraph);
    const authoredGraph = new graph.GPUGraph({id: 'authored'});
    expect(authoredGraph.compiler.vector('positions', 'float32', 3)).toBeInstanceOf(
      graph.GPUGraphVector
    );
    expect(authoredGraph.id).toBe('authored');
  });

  it('exports canonical graph resources and operation factories', () => {
    expect(graph.GPUGraphTextureView).toBe(coreGraph.GPUGraphTextureView);
    expect(graph.GPUGraphTextureViewRef).toBe(coreGraph.GPUGraphTextureViewRef);
    expect(graph.gpuCopy).toBe(coreGraph.gpuCopy);
    expect(graph.gpuScalarArithmetic).toBe(coreGraph.gpuScalarArithmetic);
    for (const entry of [graph, coreGraph]) {
      for (const name of [
        'GraphDataView',
        'GraphVectorView',
        'GraphTextureView',
        'GPUCopyOperation',
        'GPUExpressionOperation',
        'scalarArithmetic'
      ]) {
        expect(entry).not.toHaveProperty(name);
      }
    }
  });

  it('exposes built-in control flow on graph scopes', () => {
    expect(graph.GPUGraphScope).toBe(coreGraph.GPUGraphScope);
    expect(new graph.GPUGraph()).toBeInstanceOf(graph.GPUGraphScope);
    for (const entry of [graph, coreGraph]) {
      expect(entry).not.toHaveProperty('gpuIf');
      expect(entry).not.toHaveProperty('gpuLoop');
    }
  });

  it('retains the two Deck alpha.3 compatibility exports on the public entry point', () => {
    expect(graph.gpuGraph.scalar('uint32')).toEqual({type: 'scalar', format: 'uint32'});
    expect(graph.GPUGraphGroupAggregation).toBeTypeOf('function');
    expect(coreGraph).not.toHaveProperty('gpuGraph');
    expect(coreGraph).not.toHaveProperty('GPUGraphGroupAggregation');
  });

  it('keeps optional processing modules out of the authoring API', () => {
    expect('GPUDataFrame' in graph).toBe(false);
    expect('GPUVolume' in graph).toBe(false);
    expect('GPUScan' in graph).toBe(false);
  });
});
