// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import {assert, type Buffer} from '@luma.gl/core/api';
import {DynamicBuffer} from '@luma.gl/core/dynamic';
import type {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {
  getDegreeNodes,
  addDegreeViews,
  addGPUGraphAlgorithmsDegreeToGraphWithDispatchLimit
} from './gpu-graph-degree-internals';
import type {GPUGraphAlgorithmsAdjacency, GPUGraphAlgorithmsTopology} from './gpu-graph-topology';

const SCALAR_BYTE_LENGTH = 4;

/** Orientation of graph edges counted for every vertex. */
export type GPUGraphAlgorithmsDegreeDirection = 'outgoing' | 'incoming';

/** Packed CSR offsets and destination views belonging to the caller's command graph. */
export type GPUGraphAlgorithmsDegreeViews = {
  /** Command node identifier. */
  id?: string;
  /** One unsigned row start per vertex plus a final sentinel. Offsets must be nondecreasing. */
  offsets: GPUGraphDataView<'uint32'>;
  /** One unsigned degree per vertex. */
  output: GPUGraphDataView<'uint32'>;
  /** One nonzero inclusion flag per adjacency slot. */
  adjacencyMask?: GPUGraphDataView<'uint32'>;
} & (
  | {
      /** One flag per vertex. Both endpoints must have nonzero flags. */
      vertexMask: GPUGraphDataView<'uint32'>;
      /** Neighbor vertex ID per slot in the selected CSR orientation. */
      neighbors: GPUGraphDataView<'uint32'>;
    }
  | {
      /** Only present in the other form of this descriptor. */
      vertexMask?: never;
      /** Only present in the other form of this descriptor. */
      neighbors?: never;
    }
);

/**
 * Records exact vertex degree from CSR offsets already in a command graph. The caller selects
 * forward or reverse CSR for outgoing or incoming degree. Each stored adjacency slot counts
 * once, including parallel edges and self-loops. Optional masks filter slots independently and can be combined.
 */
export function addGPUGraphAlgorithmsDegree<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  views: GPUGraphAlgorithmsDegreeViews
): void {
  addDegreeViews(graph, views, graph.device.limits.maxComputeWorkgroupsPerDimension);
}

/** Caller-owned graph topology and unsigned vertex-degree destination. */
export type GPUGraphAlgorithmsDegreeProps = {
  /** Prefix for generated command-graph node and imported-resource identifiers. */
  id?: string;
  /** Existing GPU topology with exact, untruncated compressed sparse row offsets. */
  topology: GPUGraphAlgorithmsTopology;
  /** One caller-owned packed unsigned degree row for every graph vertex. */
  output: GPUVector<'uint32'>;
  /** Edge orientation. Undirected adjacency gives the same degree in both directions. */
  direction?: GPUGraphAlgorithmsDegreeDirection;
};

/**
 * Computes exact unsigned vertex degrees directly from GPU-resident adjacency offsets.
 *
 * Invalid edges are already excluded by topology construction. Duplicate edges contribute once
 * each, and an undirected self-loop contributes one. Degrees remain exact even when bounded
 * adjacency storage overflows because compressed sparse row offsets are never truncated.
 */
export class GPUGraphAlgorithmsDegree {
  /** Prefix for generated command-graph node and imported-resource identifiers. */
  readonly id: string;
  /** Existing caller-owned GPU topology. */
  readonly topology: GPUGraphAlgorithmsTopology;
  /** Caller-owned packed unsigned degree destination. */
  readonly output: GPUVector<'uint32'>;
  /** Outgoing or incoming edge orientation. */
  readonly direction: GPUGraphAlgorithmsDegreeDirection;

  /**
   * Validates caller-owned metadata without allocating, submitting, or reading GPU work.
   *
   * @deprecated Use `graph.add(gpuVertexDegree, props)` to contribute this operation.
   */
  constructor(props: GPUGraphAlgorithmsDegreeProps) {
    this.id = props.id ?? 'gpu-graph-degree';
    this.topology = props.topology;
    this.output = props.output;
    this.direction = props.direction ?? 'outgoing';

    if (this.direction !== 'outgoing' && this.direction !== 'incoming') {
      throw new Error(`${this.id} direction must be outgoing or incoming`);
    }
    if (this.direction === 'incoming' && this.topology.graph.directed && !this.topology.reverse) {
      throw new Error(`${this.id} incoming directed degree requires reverse adjacency`);
    }
    validateDegreeOutput(this.output, this.topology.graph.vertexCount, this.id);
    validateDistinctDegreeOutput(this.topology, this.output, this.id);
  }

  /** Declares one bounded GPU degree pass without submitting commands or reading results. */
  addToGraph<Parameters>(commandGraph: GPUCommandGraph<Parameters>): void {
    addGPUGraphAlgorithmsDegreeToGraphWithDispatchLimit(
      this,
      commandGraph,
      commandGraph.device.limits.maxComputeWorkgroupsPerDimension
    );
  }
}

/** Requires exactly one packed, aligned, vertex-length unsigned destination chunk. */
function validateDegreeOutput(output: GPUVector<'uint32'>, vertexCount: number, id: string): void {
  if (
    output.data.length !== 1 ||
    output.format !== 'uint32' ||
    output.stride !== 1 ||
    output.byteStride !== SCALAR_BYTE_LENGTH ||
    output.rowByteLength !== SCALAR_BYTE_LENGTH ||
    output.valueLength !== output.length ||
    output.bufferLayout
  ) {
    throw new Error(`${id} output must contain one packed uint32 chunk`);
  }
  if (output.length !== vertexCount) {
    throw new Error(`${id} output length must equal vertexCount`);
  }

  const chunk = output.data[0];
  if (
    chunk.format !== 'uint32' ||
    chunk.length !== output.length ||
    chunk.stride !== 1 ||
    chunk.byteStride !== SCALAR_BYTE_LENGTH ||
    chunk.rowByteLength !== SCALAR_BYTE_LENGTH ||
    chunk.valueLength !== chunk.length ||
    !Number.isSafeInteger(chunk.byteOffset) ||
    chunk.byteOffset < 0 ||
    chunk.byteOffset % SCALAR_BYTE_LENGTH !== 0
  ) {
    throw new Error(`${id} output must contain one packed, uint32-aligned chunk`);
  }
}

/** Prevents degree publication from replacing any original graph or topology allocation. */
function validateDistinctDegreeOutput(
  topology: GPUGraphAlgorithmsTopology,
  output: GPUVector<'uint32'>,
  id: string
): void {
  const inputVectors = [
    topology.graph.sourceVertices,
    topology.graph.targetVertices,
    ...(topology.graph.edgeWeights ? [topology.graph.edgeWeights] : []),
    ...(topology.graph.edgeIds ? [topology.graph.edgeIds] : []),
    ...getAdjacencyVectors(topology.forward),
    ...(topology.reverse ? getAdjacencyVectors(topology.reverse) : []),
    topology.invalidEdgeCount
  ];
  const outputBuffer = getPhysicalBuffer(output.data[0]);
  for (const vector of inputVectors) {
    if (vector.data.some(chunk => getPhysicalBuffer(chunk) === outputBuffer)) {
      throw new Error(`${id} output must use a distinct physical buffer allocation`);
    }
  }
}

/** Lists existing caller-owned adjacency and status vectors without changing their identities. */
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

/** Resolves a stable engine wrapper to the current concrete physical GPU allocation. */
function getPhysicalBuffer(chunk: GPUData<'uint32'> | GPUData<'float32'>): Buffer {
  return chunk.buffer instanceof DynamicBuffer ? chunk.buffer.buffer : chunk.buffer;
}

/** Named packed CSR row offsets and one produced uint32 degree per vertex. */
export type GPUVertexDegreeProps = {offsets: string; output: string; vertexCount: number};

/** Count outgoing or incoming edges according to the supplied CSR orientation. */
export const namedVertexDegree = {
  type: 'vertex-degree',
  [gpuGraphOperationConfiguration]({offsets, output, vertexCount}: GPUVertexDegreeProps) {
    assert(
      offsets !== output &&
        Number.isSafeInteger(vertexCount) &&
        vertexCount >= 0 &&
        vertexCount < 0xffffffff
    );
    const id = output + '-vertex-degree';
    return gpuCommand[gpuGraphOperationConfiguration]({
      id,
      ports: {offsets, output},
      contract: {
        values: [
          {value: offsets, access: 'read'},
          {value: output, access: 'write', shape: {length: vertexCount}}
        ],
        outputs: ({getValue}) => {
          const input = getValue(offsets);
          assert(input.type === 'vector' && input.format === 'uint32');
          return {[output]: {type: 'vector', format: 'uint32', length: vertexCount}};
        }
      },
      createNodes: ({graph, resolveVector}) => {
        const source = resolveVector<'uint32'>('offsets');
        const destination = resolveVector<'uint32'>('output');
        // CSR row starts are contiguous and include a final sentinel.
        assert(
          source.data.length === 1 &&
            source.length === vertexCount + 1 &&
            destination.length === vertexCount
        );
        if (!vertexCount) return [];
        assert(destination.data.length === 1);
        return getDegreeNodes(
          {id, offsets: source.data[0], output: destination.data[0]},
          graph.device.limits.maxComputeWorkgroupsPerDimension
        );
      }
    });
  }
} as const satisfies GPUGraphOperation;
