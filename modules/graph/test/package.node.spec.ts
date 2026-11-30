// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {describe, expect, it} from 'vitest';
import {GPUCommandGraph, GraphDataView} from '@luma.gl/graph/gpu-graph';
import {GPUCommandGraphInspector} from '@luma.gl/graph/gpu-graph/diagnostics';
import {
  GPUCommandGraph as CoreGPUGraph,
  GraphDataView as CoreGraphDataView
} from '../src/gpu-core/gpu-command-graph';
import {GPUCommandGraphInspector as CoreInspector} from '../src/gpu-core/gpu-command-graph-inspector';
import * as graph from '@luma.gl/graph/gpu-graph';
import * as coreGraph from '../src/gpu-core';

describe('GPU Graph package entry points', () => {
  it('shares scheduler, resource handles, and diagnostics across entry points', () => {
    expect(GPUCommandGraph).toBe(CoreGPUGraph);
    expect(GraphDataView).toBe(CoreGraphDataView);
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

  it('keeps optional processing modules out of the authoring API', () => {
    for (const entry of [graph, coreGraph]) expect('gpuGraph' in entry).toBe(false);
    expect('GPUDataFrame' in graph).toBe(false);
    expect('GPUVolume' in graph).toBe(false);
    expect('GPUScan' in graph).toBe(false);
  });
});
