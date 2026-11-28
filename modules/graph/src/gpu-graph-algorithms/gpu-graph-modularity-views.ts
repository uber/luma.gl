// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import {assert, type Binding} from '@luma.gl/core';
import {Kernel} from '../execution/compute/kernel';
import {
  GraphVectorView,
  type GPUCommandGraph,
  type GraphDataView
} from '../gpu-core/gpu-command-graph';
import {
  createTransientView,
  getViewBinding,
  getViewElementOffset,
  validatePackedView
} from '../gpu-core/graph-data-view-utils';
import {
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource
} from '../gpu-core/gpu-dispatch-utils';
import {addModularityViews} from './gpu-graph-modularity-internals';

export type GPUGraphAlgorithmsModularityViews = {
  id?: string;
  offsets: GraphDataView<'uint32'>;
  neighbors: GraphDataView<'uint32'>;
  communities: GraphDataView<'uint32'>;
  output: GraphDataView<'float32'>;
  weights?: GraphDataView<'float32'>;
  vertexMask?: GraphDataView<'uint32'>;
  adjacencyMask?: GraphDataView<'uint32'>;
  directed?: boolean;
  resolution?: number;
  communityContributions?: GraphDataView<'float32'>;
  valid?: GraphDataView<'uint32'>;
};

/** Scores caller-owned CSR slots. Each accepted slot represents one edge, including self-loops. */
export function addGPUGraphAlgorithmsModularity<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  views: GPUGraphAlgorithmsModularityViews
): void {
  const id = views.id ?? 'gpu-csr-modularity';
  const vertexCount = views.communities.length;
  const resolution = views.resolution ?? 1;
  assert(Number.isFinite(Math.fround(resolution)) && resolution >= 0);
  assert(views.offsets.length === vertexCount + 1 && views.output.length === 1);
  if (views.vertexMask) assert(views.vertexMask.length === vertexCount);
  if (views.adjacencyMask) assert(views.adjacencyMask.length === views.neighbors.length);
  if (views.weights) assert(views.weights.length === views.neighbors.length);
  if (views.communityContributions) assert(views.communityContributions.length === vertexCount);
  if (views.valid) assert(views.valid.length === 1);
  const outputs = [views.output, views.communityContributions, views.valid].filter(
    view => view !== undefined
  );
  for (const [name, view] of Object.entries(views)) {
    if (typeof view !== 'object') continue;
    validatePackedView(
      view,
      name === 'weights' || name === 'output' || name === 'communityContributions'
        ? ['float32']
        : ['uint32'],
      name
    );
    assert(view.buffer.graph === graph);
    // Output writes cannot alias any input or another output allocation.
    for (const output of outputs) if (view !== output) assert(view.buffer !== output.buffer);
  }
  const sources = createTransientView(graph, id + '-sources', 'uint32', views.neighbors.length);
  if (sources.length) {
    const inputs = {
      offsets: views.offsets,
      neighbors: views.neighbors,
      ...(views.vertexMask ? {vertexMask: views.vertexMask} : {}),
      ...(views.adjacencyMask ? {adjacencyMask: views.adjacencyMask} : {})
    };
    const entries = Object.entries(inputs);
    const dispatch = getBoundedDispatchLayout(
      id,
      sources.length,
      256,
      graph.device.limits.maxComputeWorkgroupsPerDimension
    );
    const read = (name: keyof typeof inputs, index: string) =>
      `${name}[${getViewElementOffset(inputs[name]!)}u + ${index}]`;
    const source = `${entries.map(([name], location) => `@group(0) @binding(${location}) var<storage, read> ${name}: array<u32>;`).join('\n')}
@group(0) @binding(${entries.length}) var<storage, read_write> sources: array<u32>;
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) workgroupId: vec3u, @builtin(local_invocation_index) localInvocationIndex: u32) {
  ${getBoundedInvocationIndexSource(dispatch, 256)}
  if (index >= ${sources.length}u) { return; }
  var first = 0u;
  var last = ${vertexCount}u;
  loop {
    if (first >= last) { break; }
    let middle = first + (last - first) / 2u;
    if (${read('offsets', 'middle + 1u')} <= index) { first = middle + 1u; }
    else { last = middle; }
  }
  let neighborVertex = ${read('neighbors', 'index')};
  var accepted = first < ${vertexCount}u && neighborVertex < ${vertexCount}u && index >= ${read('offsets', '0u')};
  ${views.adjacencyMask ? `accepted = accepted && ${read('adjacencyMask', 'index')} != 0u;` : ''}
  ${views.vertexMask ? `if (accepted) { accepted = ${read('vertexMask', 'first')} != 0u && ${read('vertexMask', 'neighborVertex')} != 0u; }` : ''}
  sources[index] = select(0xffffffffu, first, accepted);
}`;
    graph.addComputePass({
      id: id + '-expand-csr',
      resources: [
        ...entries.map(([, buffer]) => ({buffer, usage: 'storage-read' as const})),
        {buffer: sources, usage: 'storage-write'}
      ],
      compile: ({device}) => {
        const kernel = new Kernel(device, {
          id,
          source,
          shaderLayout: {
            bindings: [
              ...entries.map(([name], location) => ({
                name,
                location,
                group: 0,
                type: 'read-only-storage' as const
              })),
              {name: 'sources', location: entries.length, group: 0, type: 'storage'}
            ]
          }
        });
        return {
          encode: ({computePass, getBuffer}) => {
            const bindings: Record<string, Binding> = Object.fromEntries(
              entries.map(([name, view]) => [name, getViewBinding(view, getBuffer)])
            );
            bindings['sources'] = getViewBinding(sources, getBuffer);
            kernel.dispatch(computePass, {bindings, ...dispatch});
          },
          destroy: () => kernel.destroy()
        };
      }
    });
  }
  const vector = <Format extends 'uint32' | 'float32'>(view: GraphDataView<Format>) =>
    new GraphVectorView({
      id: view.buffer.id,
      name: view.buffer.id,
      valueLength: view.length,
      stride: 1,
      byteStride: 4,
      rowByteLength: 4,
      format: view.format,
      length: view.length,
      data: [view]
    });
  addModularityViews(
    graph,
    {
      id,
      vertexCount,
      directed: views.directed ?? true,
      resolution: Math.fround(resolution),
      sourceVertices: vector(sources),
      targetVertices: vector(views.neighbors),
      edgeWeights: views.weights ? vector(views.weights) : undefined,
      communities: views.communities,
      vertexMask: views.vertexMask,
      output: views.output,
      valid: views.valid,
      contributions: views.communityContributions
    },
    graph.device.limits.maxComputeWorkgroupsPerDimension
  );
}
