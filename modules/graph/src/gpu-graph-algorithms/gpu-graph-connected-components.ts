// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {assert, type Buffer} from '@luma.gl/core/api';
import {gpuCommand, type GPUCommandOperation} from '../gpu-core/gpu-command-operation';
import {DynamicBuffer} from '@luma.gl/core/dynamic';
import type {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {
  getConnectedComponentViewNodes,
  addGPUGraphAlgorithmsConnectedComponentsToGraphWithDispatchLimit
} from './gpu-graph-connected-components-internals';
import type {GPUGraphAlgorithmsAdjacency, GPUGraphAlgorithmsTopology} from './gpu-graph-topology';

const DEFAULT_COMPONENT_ITERATIONS = 32;
const MAXIMUM_COMPONENT_ITERATIONS = 1024;
const SCALAR_BYTE_LENGTH = 4;

/** Caller-owned CSR and label views for weak components. All views are packed uint32. */
export type GPUGraphAlgorithmsConnectedComponentsViews = {
  /** Prefix for generated command nodes. */
  id?: string;
  /** One row start per vertex plus a sentinel, indexed relative to the neighbor view. */
  offsets: GPUGraphDataView<'uint32'>;
  /** Neighbor vertex ID per CSR slot. The CSR can be forward-only. */
  neighbors: GPUGraphDataView<'uint32'>;
  /** One label per vertex. Excluded vertices use 0xffffffff. */
  output: GPUGraphDataView<'uint32'>;
  /** One nonzero inclusion flag per vertex. Includes only edges with both endpoints enabled. */
  vertexMask?: GPUGraphDataView<'uint32'>;
  /** One nonzero inclusion flag per adjacency slot. */
  adjacencyMask?: GPUGraphDataView<'uint32'>;
  /** Optional scalar indicating the last iteration reached a fixed point. */
  converged?: GPUGraphDataView<'uint32'>;
  /** Bounded relaxation budget. Defaults to 32. */
  iterations?: number;
};

/** Adds weak-component labeling over graph views without importing physical buffers. */
export function addGPUGraphAlgorithmsConnectedComponents<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  views: GPUGraphAlgorithmsConnectedComponentsViews
): void {
  const iterations = views.iterations ?? DEFAULT_COMPONENT_ITERATIONS;
  validateIterations(iterations, views.id ?? 'gpu-graph-connected-components');
  graph.add(
    getConnectedComponentViewNodes<Parameters>(
      views,
      iterations,
      graph.device.limits.maxComputeWorkgroupsPerDimension
    )
  );
}

/** Named, single-chunk uint32 CSR inputs and the operation-produced vertex labels. */
export type GPUConnectedComponentsProps = {
  /** Name of the packed uint32 CSR offset vector, including its sentinel. */
  offsets: string;
  /** Name of the packed uint32 neighbor vector indexed by the offsets. */
  neighbors: string;
  /** Name of the produced uint32 component-label vector, one row per vertex. */
  output: string;
  /** The offsets vector has vertexCount + 1 rows, including the final sentinel. */
  vertexCount: number;
  /** Bounded relaxation budget. Defaults to 32. */
  iterations?: number;
};

/** Describe bounded weak-component labeling for a WebGPU graph without allocating or submitting. */
export const namedConnectedComponents = {
  type: 'command-operation',
  [gpuGraphOperationConfiguration]({
    offsets,
    neighbors,
    output,
    vertexCount,
    iterations = DEFAULT_COMPONENT_ITERATIONS
  }: GPUConnectedComponentsProps): GPUCommandOperation {
    const id = output + '-connected-components';
    validateIterations(iterations, id);
    // CSR offsets include a uint32 sentinel after the last vertex.
    assert(Number.isSafeInteger(vertexCount) && vertexCount >= 0 && vertexCount < 0xffffffff);
    return gpuCommand[gpuGraphOperationConfiguration]({
      id,
      ports: {offsets, neighbors, output},
      contract: {
        values: [
          {value: offsets, access: 'read'},
          {value: neighbors, access: 'read'},
          {value: output, access: 'write', shape: {length: vertexCount}}
        ],
        outputs: ({getValue}) => {
          for (const name of [offsets, neighbors]) {
            const input = getValue(name);
            // The existing components kernel consumes contiguous uint32 CSR arrays.
            assert(input.type === 'vector' && input.format === 'uint32', name);
          }
          return {[output]: {type: 'vector', format: 'uint32', length: vertexCount}};
        }
      },
      createNodes: ({graph, resolveVector}) => {
        const singleChunk = (port: string) => {
          const vector = resolveVector<'uint32'>(port);
          // Preserve caller partitions. There is no implicit CSR repacking.
          assert(vector.data.length === 1, port);
          return vector.data[0];
        };
        return getConnectedComponentViewNodes(
          {
            id,
            offsets: singleChunk('offsets'),
            neighbors: singleChunk('neighbors'),
            output: singleChunk('output')
          },
          iterations,
          graph.device.limits.maxComputeWorkgroupsPerDimension
        );
      }
    });
  }
} as const satisfies GPUGraphOperation;

/** Caller-owned GPU graph topology, component labels, and optional convergence status. */
export type GPUGraphAlgorithmsConnectedComponentsProps = {
  /** Prefix for generated command-graph node and imported-resource identifiers. */
  id?: string;
  /** Existing forward graph adjacency; reverse adjacency is not required. */
  topology: GPUGraphAlgorithmsTopology;
  /** One caller-owned packed unsigned component label for every graph vertex. */
  output: GPUVector<'uint32'>;
  /** Bounded number of compiled relaxation and pointer-jumping iterations. Defaults to 32. */
  iterations?: number;
  /** Optional caller-owned scalar publishing whether the final iteration reached a fixed point. */
  converged?: GPUVector<'uint32'>;
};

/**
 * Publishes weak graph components directly from existing GPU-resident forward adjacency.
 *
 * Directed edges connect both endpoints, so reverse adjacency is unnecessary. Once converged, each
 * component receives its lowest stable vertex identifier, and isolated vertices label themselves.
 * The optional convergence scalar is one only when the last compiled iteration reaches a fixed
 * point. Forward-adjacency overflow instead publishes `0xffffffff` labels and zero convergence.
 */
export class GPUGraphAlgorithmsConnectedComponents {
  /** Prefix for generated command-graph node and imported-resource identifiers. */
  readonly id: string;
  /** Existing caller-owned GPU graph topology. */
  readonly topology: GPUGraphAlgorithmsTopology;
  /** Caller-owned vertex-aligned component labels. */
  readonly output: GPUVector<'uint32'>;
  /** Number of compiled, explicitly synchronized component-relaxation iterations. */
  readonly iterations: number;
  /** Optional caller-owned GPU-resident convergence status. */
  readonly converged?: GPUVector<'uint32'>;

  /**
   * Validates caller-owned graph metadata without allocating, submitting, or reading GPU work.
   *
   * @deprecated Use `graph.add(gpuConnectedComponents, props)` to contribute this operation.
   */
  constructor(props: GPUGraphAlgorithmsConnectedComponentsProps) {
    this.id = props.id ?? 'gpu-graph-connected-components';
    this.topology = props.topology;
    this.output = props.output;
    this.iterations = props.iterations ?? DEFAULT_COMPONENT_ITERATIONS;
    this.converged = props.converged;

    validateIterations(this.iterations, this.id);
    validateComponentVector(this.output, this.topology.graph.vertexCount, `${this.id} output`);
    if (this.converged) {
      validateComponentVector(this.converged, 1, `${this.id} converged`);
    }
    validateDistinctComponentOutputs(this);
  }

  /** Declares bounded weak-component passes without submitting commands or reading results. */
  addToGraph<Parameters>(commandGraph: GPUCommandGraph<Parameters>): void {
    addGPUGraphAlgorithmsConnectedComponentsToGraphWithDispatchLimit(
      this,
      commandGraph,
      commandGraph.device.limits.maxComputeWorkgroupsPerDimension
    );
  }
}

function validateIterations(iterations: number, id: string): void {
  if (
    !Number.isSafeInteger(iterations) ||
    iterations < 1 ||
    iterations > MAXIMUM_COMPONENT_ITERATIONS
  ) {
    throw new Error(`${id} iterations must be a safe integer between one and 1024`);
  }
}

/** Requires one packed, aligned unsigned output chunk with its exact logical row count. */
function validateComponentVector(vector: GPUVector<'uint32'>, length: number, name: string): void {
  if (
    vector.data.length !== 1 ||
    vector.format !== 'uint32' ||
    vector.stride !== 1 ||
    vector.byteStride !== SCALAR_BYTE_LENGTH ||
    vector.rowByteLength !== SCALAR_BYTE_LENGTH ||
    vector.valueLength !== vector.length ||
    vector.bufferLayout
  ) {
    throw new Error(`${name} must contain exactly one packed uint32 chunk`);
  }
  if (vector.length !== length) {
    throw new Error(`${name} must contain exactly ${length} uint32 rows`);
  }

  const chunk = vector.data[0];
  if (
    chunk.format !== 'uint32' ||
    chunk.length !== length ||
    chunk.stride !== 1 ||
    chunk.byteStride !== SCALAR_BYTE_LENGTH ||
    chunk.rowByteLength !== SCALAR_BYTE_LENGTH ||
    chunk.valueLength !== chunk.length ||
    !Number.isSafeInteger(chunk.byteOffset) ||
    chunk.byteOffset < 0 ||
    chunk.byteOffset % SCALAR_BYTE_LENGTH !== 0
  ) {
    throw new Error(`${name} must contain one packed, uint32-aligned chunk`);
  }
}

/** Keeps component labels and optional convergence status disjoint from all graph allocations. */
function validateDistinctComponentOutputs(components: GPUGraphAlgorithmsConnectedComponents): void {
  const topology = components.topology;
  const inputVectors = [
    topology.graph.sourceVertices,
    topology.graph.targetVertices,
    ...(topology.graph.edgeWeights ? [topology.graph.edgeWeights] : []),
    ...(topology.graph.edgeIds ? [topology.graph.edgeIds] : []),
    ...getAdjacencyVectors(topology.forward),
    ...(topology.reverse ? getAdjacencyVectors(topology.reverse) : []),
    topology.invalidEdgeCount
  ];
  const allocations = new Set<Buffer>();
  for (const vector of inputVectors) {
    for (const chunk of vector.data) {
      allocations.add(getPhysicalBuffer(chunk));
    }
  }

  const outputs = [
    {name: 'output', vector: components.output},
    ...(components.converged ? [{name: 'converged', vector: components.converged}] : [])
  ];
  for (const {name, vector} of outputs) {
    const buffer = getPhysicalBuffer(vector.data[0]);
    if (allocations.has(buffer)) {
      throw new Error(`${components.id} ${name} must use a distinct physical buffer allocation`);
    }
    allocations.add(buffer);
  }
}

/** Enumerates existing caller-owned adjacency and status columns without changing their chunks. */
function getAdjacencyVectors(
  adjacency: GPUGraphAlgorithmsAdjacency
): (GPUVector<'uint32'> | GPUVector<'float32'>)[] {
  return [
    adjacency.offsets,
    adjacency.neighbors,
    adjacency.edgeIds,
    ...(adjacency.edgeWeights ? [adjacency.edgeWeights] : []),
    adjacency.count,
    adjacency.overflow
  ];
}

/** Resolves a stable engine wrapper to its current concrete physical GPU allocation. */
function getPhysicalBuffer(chunk: GPUData<'uint32'> | GPUData<'float32'>): Buffer {
  return chunk.buffer instanceof DynamicBuffer ? chunk.buffer.buffer : chunk.buffer;
}
