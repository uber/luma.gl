// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import type {GPUCommandGraphNode} from '../gpu-core/gpu-command-node';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import {assert} from '@luma.gl/core/api';
import {lowerDispatchCommand} from '../gpu-core/gpu-declarative-command';
import {
  GPUGraphVectorView,
  type GPUCommandGraph,
  type GPUGraphDataView
} from '../gpu-core/gpu-command-graph';
import {
  createTransientView,
  getViewElementOffset,
  validatePackedView
} from '../gpu-core/graph-data-view-utils';
import {
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource
} from '../gpu-core/gpu-dispatch-utils';
import {getModularityNodes} from './gpu-graph-modularity-internals';

/** Existing CSR views and destinations for a modularity score inside a command graph. */
export type GPUGraphAlgorithmsModularityViews = {
  /** Optional prefix for graph scratch and command IDs. */
  id?: string;
  /** CSR row starts and terminal offset. Requires one more entry than the vertex count. */
  offsets: GPUGraphDataView<'uint32'>;
  /** Neighbor vertex IDs indexed by CSR adjacency slot. */
  neighbors: GPUGraphDataView<'uint32'>;
  /** One input community label per vertex. */
  communities: GPUGraphDataView<'uint32'>;
  /** One float32 destination for the total modularity score. */
  output: GPUGraphDataView<'float32'>;
  /** Optional edge weights aligned with the adjacency slots. Omit for unit weights. */
  weights?: GPUGraphDataView<'float32'>;
  /** Optional inclusion flags indexed by vertex, with zero excluding the vertex. */
  vertexMask?: GPUGraphDataView<'uint32'>;
  /** Optional inclusion flags indexed by adjacency slot, with zero excluding the slot. */
  adjacencyMask?: GPUGraphDataView<'uint32'>;
  /** Whether to use directed modularity. Defaults to true. */
  directed?: boolean;
  /** Finite non-negative modularity resolution parameter. Defaults to one. */
  resolution?: number;
  /** Optional output for the contribution of each community label, indexed by label. */
  communityContributions?: GPUGraphDataView<'float32'>;
  /** Optional single uint32 destination reporting whether the inputs yielded a valid score. */
  valid?: GPUGraphDataView<'uint32'>;
};

/** Scores caller-owned CSR slots. Each accepted slot represents one edge, including self-loops. */
export function addGPUGraphAlgorithmsModularity<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  views: GPUGraphAlgorithmsModularityViews
): void {
  graph.add(getCSRModularityNodes(graph, views));
}

function getCSRModularityNodes<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  views: GPUGraphAlgorithmsModularityViews
): GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  // The first scratch buffer reserves this prefix, including for repeated control-flow bodies.
  const id = graph.getUniqueResourceId((views.id ?? 'gpu-csr-modularity') + '-sources');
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
  const sources = createTransientView(graph, id, 'uint32', views.neighbors.length);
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
    nodes.push(
      lowerDispatchCommand<Parameters>({
        command: 'dispatch',
        id: `${id}-expand-csr`,
        source,
        workgroups: [dispatch.x, dispatch.y, dispatch.z],
        bindings: [
          ...entries.map(([name, buffer]) => ({name, buffer, usage: 'storage-read' as const})),
          {name: 'sources', buffer: sources, usage: 'storage-write'}
        ]
      })
    );
  }
  const vector = <Format extends 'uint32' | 'float32'>(view: GPUGraphDataView<Format>) =>
    new GPUGraphVectorView({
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
  nodes.push(
    ...getModularityNodes(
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
    )
  );
  return nodes;
}

/** Logical names of packed CSR columns and modularity results. Each accepted slot is one edge. */
export type GPUModularityProps = {
  id?: string;
  offsets: string;
  neighbors: string;
  communities: string;
  output: string;
  weights?: string;
  vertexMask?: string;
  adjacencyMask?: string;
  directed?: boolean;
  resolution?: number;
  communityContributions?: string;
  valid?: string;
};

export const namedModularity = {
  type: 'command-operation',
  [gpuGraphOperationConfiguration]({
    id,
    directed,
    resolution,
    offsets,
    neighbors,
    communities,
    output,
    weights,
    vertexMask,
    adjacencyMask,
    communityContributions,
    valid
  }: GPUModularityProps) {
    const inputs = {
      offsets,
      neighbors,
      communities,
      ...(weights !== undefined && {weights}),
      ...(vertexMask !== undefined && {vertexMask}),
      ...(adjacencyMask !== undefined && {adjacencyMask})
    };
    const outputs = {
      output,
      ...(valid !== undefined && {valid}),
      ...(communityContributions !== undefined && {communityContributions})
    };
    const inputNames = Object.values(inputs);
    const outputNames = Object.values(outputs);
    // Each writable port needs independent storage.
    assert(
      new Set(outputNames).size === outputNames.length &&
        outputNames.every(name => !inputNames.includes(name))
    );
    const operationId = id ?? output + '-modularity';
    return gpuCommand[gpuGraphOperationConfiguration]({
      id: operationId,
      ports: {...inputs, ...outputs},
      contract: {
        values: [
          ...inputNames.map(value => ({value, access: 'read' as const})),
          ...Object.entries(outputs).map(([port, value]) => ({
            value,
            access: 'write' as const,
            shape: port === 'communityContributions' ? {like: communities} : {length: 1}
          }))
        ],
        outputs: ({getValue}) => {
          for (const [port, name] of Object.entries(inputs)) {
            const input = getValue(name);
            assert(
              input.type === 'vector' &&
                input.format === (port === 'weights' ? 'float32' : 'uint32')
            );
          }
          return {
            [output]: {type: 'vector', format: 'float32', length: 1},
            ...(valid !== undefined && {[valid]: {type: 'vector', format: 'uint32', length: 1}}),
            ...(communityContributions !== undefined && {
              [communityContributions]: {type: 'vector', format: 'float32'}
            })
          };
        }
      },
      createNodes: ({graph, resolveVector}) => {
        const packed = <Format extends 'uint32' | 'float32'>(port: string) => {
          const vector = resolveVector<Format>(port);
          assert(vector.data.length === 1);
          return vector.data[0];
        };
        return getCSRModularityNodes(graph, {
          id: operationId,
          directed,
          resolution,
          offsets: packed<'uint32'>('offsets'),
          neighbors: packed<'uint32'>('neighbors'),
          communities: packed<'uint32'>('communities'),
          output: packed<'float32'>('output'),
          weights: weights === undefined ? undefined : packed<'float32'>('weights'),
          vertexMask: vertexMask === undefined ? undefined : packed<'uint32'>('vertexMask'),
          adjacencyMask:
            adjacencyMask === undefined ? undefined : packed<'uint32'>('adjacencyMask'),
          communityContributions:
            communityContributions === undefined
              ? undefined
              : packed<'float32'>('communityContributions'),
          valid: valid === undefined ? undefined : packed<'uint32'>('valid')
        });
      }
    });
  }
} as const satisfies GPUGraphOperation;
