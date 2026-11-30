// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import {assert, Buffer, type Device} from '@luma.gl/core';
import {GPUVector} from '@luma.gl/graph/gpu-data';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraph,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '@luma.gl/graph/gpu-core';
import {
  GPUGraphAlgorithmsBreadthFirstSearch,
  type GPUGraphAlgorithmsBreadthFirstSearchProps
} from './gpu-graph-breadth-first-search';
import {
  GPUGraphAlgorithmsPageRank,
  type GPUGraphAlgorithmsPageRankProps
} from './gpu-graph-page-rank';
import {
  GPUGraphAlgorithmsTopology,
  type GPUGraphAlgorithmsAdjacency,
  type GPUGraphAlgorithmsTopologyProps
} from './gpu-graph-topology';

/** Borrow source edges and allocate enough CSR entries for all adjacencies by default. */
export type GPUGraphTopologyProps = {
  id: string;
  graph: GPUGraphAlgorithmsTopologyProps['graph'];
  /** Maximum entries per direction. The topology reports overflow if this is exceeded. */
  capacity?: number;
  /** Also build reverse adjacency for a directed graph. */
  reverse?: boolean;
};

/** Build shared CSR topology inside the enclosing command graph. */
export const gpuGraphTopology = {
  [gpuCommandGraphContribution]<Parameters>(
    commandGraph: GPUCommandGraph<Parameters>,
    {
      id,
      graph,
      capacity = graph.edgeCount * (graph.directed ? 1 : 2),
      reverse
    }: GPUGraphTopologyProps
  ): GPUCommandGraphContribution<GPUGraphAlgorithmsTopology> {
    // Reverse adjacency is a separate allocation only for directed graphs.
    assert(!reverse || graph.directed);
    const vectors: GPUVector[] = [];
    const createAdjacency = (orientation: string): GPUGraphAlgorithmsAdjacency => {
      const prefix = id + '-' + orientation;
      return {
        offsets: allocateOutput(
          commandGraph.device,
          vectors,
          prefix + '-offsets',
          'uint32',
          graph.vertexCount + 1
        ),
        neighbors: allocateOutput(
          commandGraph.device,
          vectors,
          prefix + '-neighbors',
          'uint32',
          capacity
        ),
        edgeIds: allocateOutput(
          commandGraph.device,
          vectors,
          prefix + '-edge-ids',
          'uint32',
          capacity
        ),
        ...(graph.edgeWeights
          ? {
              edgeWeights: allocateOutput(
                commandGraph.device,
                vectors,
                prefix + '-edge-weights',
                'float32',
                capacity
              )
            }
          : {}),
        count: allocateOutput(commandGraph.device, vectors, prefix + '-count', 'uint32', 1),
        overflow: allocateOutput(commandGraph.device, vectors, prefix + '-overflow', 'uint32', 1)
      };
    };
    const destroy = () => {
      for (const vector of vectors) vector.destroy();
    };
    try {
      const topology = new GPUGraphAlgorithmsTopology({
        id,
        graph,
        forward: createAdjacency('forward'),
        reverse: reverse ? createAdjacency('reverse') : undefined,
        invalidEdgeCount: allocateOutput(
          commandGraph.device,
          vectors,
          id + '-invalid-edges',
          'uint32',
          1
        )
      });
      topology.addToGraph(commandGraph);
      return {result: topology, destroy};
    } catch (error) {
      destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUGraphTopologyProps>;

/** Borrow CSR topology, seeds, and optional traversal controls. */
export type GPUBreadthFirstSearchProps = Omit<
  GPUGraphAlgorithmsBreadthFirstSearchProps,
  'id' | 'distances' | 'predecessors' | 'mask'
> & {id: string};

/** Borrow the graph-owned vertex-aligned results. */
export type GPUBreadthFirstSearchResult = Required<
  Pick<GPUGraphAlgorithmsBreadthFirstSearchProps, 'distances' | 'predecessors' | 'mask'>
>;

/** Publish vertex-aligned hop distance, predecessor, and reachability values. */
export const gpuBreadthFirstSearch = {
  [gpuCommandGraphContribution]<Parameters>(
    commandGraph: GPUCommandGraph<Parameters>,
    props: GPUBreadthFirstSearchProps
  ): GPUCommandGraphContribution<GPUBreadthFirstSearchResult> {
    const {id, topology} = props;
    const length = topology.graph.vertexCount;
    const vectors: GPUVector[] = [];
    const destroy = () => {
      for (const vector of vectors) vector.destroy();
    };
    try {
      const result = {
        distances: allocateOutput(
          commandGraph.device,
          vectors,
          id + '-distances',
          'uint32',
          length
        ),
        predecessors: allocateOutput(
          commandGraph.device,
          vectors,
          id + '-predecessors',
          'uint32',
          length
        ),
        mask: allocateOutput(commandGraph.device, vectors, id + '-mask', 'uint32', length)
      };
      new GPUGraphAlgorithmsBreadthFirstSearch({...props, ...result}).addToGraph(commandGraph);
      return {result, destroy};
    } catch (error) {
      destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUBreadthFirstSearchProps>;

/** Rank vertices using the same graph-owned or imported CSR topology as traversal. */
export type GPUPageRankProps = Omit<
  GPUGraphAlgorithmsPageRankProps,
  'id' | 'output' | 'residual'
> & {
  id: string;
  /** Publish the final iteration's L1 score change. */
  includeResidual?: boolean;
};

/** Borrowed vertex-aligned scores and optional final L1 rank change. */
export type GPUPageRankResult = Pick<GPUGraphAlgorithmsPageRankProps, 'output' | 'residual'>;

/** Contribute PageRank without rebuilding topology or allocating destinations in application code. */
export const gpuPageRank = {
  [gpuCommandGraphContribution]<Parameters>(
    commandGraph: GPUCommandGraph<Parameters>,
    {includeResidual, ...props}: GPUPageRankProps
  ): GPUCommandGraphContribution<GPUPageRankResult> {
    const {id, topology} = props;
    const {device} = commandGraph;
    const vectors: GPUVector[] = [];
    const destroy = () => {
      for (const vector of vectors) vector.destroy();
    };
    try {
      const result = {
        output: allocateOutput(
          device,
          vectors,
          id + '-scores',
          'float32',
          topology.graph.vertexCount
        ),
        ...(includeResidual
          ? {residual: allocateOutput(device, vectors, id + '-residual', 'float32', 1)}
          : {})
      };
      new GPUGraphAlgorithmsPageRank({...props, ...result}).addToGraph(commandGraph);
      return {result, destroy};
    } catch (error) {
      destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUPageRankProps>;

function allocateOutput<Format extends 'uint32' | 'float32'>(
  device: Device,
  vectors: GPUVector[],
  name: string,
  format: Format,
  length: number
): GPUVector<Format> {
  // CSR offsets, vertex IDs and capacities are expressed in uint32 words.
  assert(Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff);
  const byteLength = Math.max(length, 1) * Uint32Array.BYTES_PER_ELEMENT;
  // Each packed vector must fit one GPU allocation and storage binding.
  assert(
    byteLength <= device.limits.maxBufferSize &&
      byteLength <= device.limits.maxStorageBufferBindingSize
  );
  const buffer = device.createBuffer({
    id: name,
    byteLength,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const vector = new GPUVector({type: 'buffer', name, buffer, format, length, ownsBuffer: true});
  vectors.push(vector);
  return vector;
}
