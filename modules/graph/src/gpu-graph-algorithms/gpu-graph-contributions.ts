// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import {assert} from '@luma.gl/core/api';
import type {GPUVector} from '@luma.gl/graph/gpu-data';
import {allocateOutput} from './gpu-graph-output';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {gpuGraphOperationConfiguration} from '../gpu-core/gpu-operation-definition';
import {type GPUCommandGraph, type GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {
  namedVertexDegree,
  GPUGraphAlgorithmsDegree,
  type GPUGraphAlgorithmsDegreeProps
} from './gpu-graph-degree';
import {
  namedConnectedComponents,
  GPUGraphAlgorithmsConnectedComponents,
  type GPUGraphAlgorithmsConnectedComponentsProps
} from './gpu-graph-connected-components';
import {
  GPUGraphAlgorithmsLabelPropagation,
  type GPUGraphAlgorithmsLabelPropagationProps
} from './gpu-graph-label-propagation';
import {
  GPUGraphAlgorithmsBreadthFirstSearch,
  type GPUGraphAlgorithmsBreadthFirstSearchProps
} from './gpu-graph-breadth-first-search';
import {
  GPUGraphAlgorithmsForceLayout,
  type GPUGraphAlgorithmsForceLayoutProps
} from './gpu-graph-force-layout';
import {
  GPUGraphAlgorithmsSpatialForceLayout,
  type GPUGraphAlgorithmsSpatialForceLayoutProps
} from './gpu-graph-spatial-force-layout';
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
  /** Optional ID prefix for topology resources and command nodes. */
  id: string;
  /** Logical directed edge input used to construct the GPU topology. */
  graph: GPUGraphAlgorithmsTopologyProps['graph'];
  /** Maximum entries per direction. The topology reports overflow if this is exceeded. */
  capacity?: number;
  /** Also build reverse adjacency for a directed graph. */
  reverse?: boolean;
};

/** Build shared CSR topology inside the enclosing command graph. */
export const gpuGraphTopology = {
  /** Adds topology construction to the supplied command graph and returns its adjacency resources. */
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

/** Borrow existing CSR topology and optionally supply the degree destination. */
export type GPUVertexDegreeContributionProps = Omit<
  GPUGraphAlgorithmsDegreeProps,
  'id' | 'output'
> & {
  id: string;
  output?: GPUVector<'uint32'>;
};

/** Vertex-aligned degrees. */
export type GPUVertexDegreeResult = Pick<GPUGraphAlgorithmsDegreeProps, 'output'>;

/** Count degrees using named CSR values or a concrete shared topology. */
export const gpuVertexDegree = {
  type: namedVertexDegree.type,
  /** Configures a degree calculation over named CSR values. */
  [gpuGraphOperationConfiguration]: namedVertexDegree[gpuGraphOperationConfiguration],
  /** Adds vertex degree computation and exposes the configured result vector. */
  [gpuCommandGraphContribution]<Parameters>(
    commandGraph: GPUCommandGraph<Parameters>,
    props: GPUVertexDegreeContributionProps
  ): GPUCommandGraphContribution<GPUVertexDegreeResult> {
    const vectors: GPUVector[] = [];
    const destroy = () => {
      for (const vector of vectors) vector.destroy();
    };
    try {
      const output =
        props.output ??
        allocateOutput(
          commandGraph.device,
          vectors,
          props.id + '-degrees',
          'uint32',
          props.topology.graph.vertexCount
        );
      new GPUGraphAlgorithmsDegree({...props, output}).addToGraph(commandGraph);
      return {result: {output}, destroy};
    } catch (error) {
      destroy();
      throw error;
    }
  }
};

type LabelContributionProps = {
  id: string;
  topology: GPUGraphAlgorithmsTopology;
  iterations?: number;
  /** Borrow an existing label destination. Otherwise the graph owns the labels. */
  output?: GPUVector<'uint32'>;
  /** Supply caller-owned storage or use true to allocate a scalar convergence result. */
  converged?: GPUVector<'uint32'> | true;
};

/** Configure bounded weak-component labeling on an existing CSR topology. */
export type GPUConnectedComponentsContributionProps = LabelContributionProps;

/** Configure bounded majority-vote communities on an existing CSR topology. */
export type GPULabelPropagationProps = LabelContributionProps;

/** Vertex-aligned labels and optional final fixed-point status. */
export type GPUConnectedComponentsResult = {
  output: GPUVector<'uint32'>;
  converged?: GPUVector<'uint32'>;
};

/** Vertex-aligned community labels and optional final fixed-point status. */
export type GPULabelPropagationResult = GPUConnectedComponentsResult;

/** Label weak components using named CSR values or a concrete shared topology. */
export const gpuConnectedComponents = {
  type: namedConnectedComponents.type,
  /** Configures weak components over named CSR values. */
  [gpuGraphOperationConfiguration]: namedConnectedComponents[gpuGraphOperationConfiguration],
  /** Adds connected-components work and returns its labels and convergence result. */
  [gpuCommandGraphContribution]<Parameters>(
    commandGraph: GPUCommandGraph<Parameters>,
    props: GPUConnectedComponentsContributionProps
  ): GPUCommandGraphContribution<GPUConnectedComponentsResult> {
    return contributeLabels(commandGraph, props, GPUGraphAlgorithmsConnectedComponents);
  }
};

/** Label communities without rebuilding the shared CSR topology. */
export const gpuLabelPropagation = {
  /** Adds label propagation and returns the community labels and convergence result. */
  [gpuCommandGraphContribution]<Parameters>(
    commandGraph: GPUCommandGraph<Parameters>,
    props: GPULabelPropagationProps
  ): GPUCommandGraphContribution<GPULabelPropagationResult> {
    return contributeLabels(commandGraph, props, GPUGraphAlgorithmsLabelPropagation);
  }
} as const satisfies GPUCommandGraphContributor<void, GPULabelPropagationProps>;

function contributeLabels<Parameters>(
  commandGraph: GPUCommandGraph<Parameters>,
  props: LabelContributionProps,
  Operation: new (
    props: GPUGraphAlgorithmsConnectedComponentsProps | GPUGraphAlgorithmsLabelPropagationProps
  ) => GPUGraphAlgorithmsConnectedComponents | GPUGraphAlgorithmsLabelPropagation
): GPUCommandGraphContribution<GPUConnectedComponentsResult> {
  const {id, topology} = props;
  const vectors: GPUVector[] = [];
  const destroy = () => {
    for (const vector of vectors) vector.destroy();
  };
  try {
    const output =
      props.output ??
      allocateOutput(
        commandGraph.device,
        vectors,
        id + '-labels',
        'uint32',
        topology.graph.vertexCount
      );
    const converged =
      props.converged === true
        ? allocateOutput(commandGraph.device, vectors, id + '-converged', 'uint32', 1)
        : props.converged;
    new Operation({...props, output, converged}).addToGraph(commandGraph);
    return {result: {output, converged}, destroy};
  } catch (error) {
    destroy();
    throw error;
  }
}

/** Borrow CSR topology, seeds, and optional traversal controls. */
export type GPUBreadthFirstSearchProps = Omit<
  GPUGraphAlgorithmsBreadthFirstSearchProps,
  'id' | 'distances' | 'predecessors' | 'mask'
> & {id: string} & Partial<GPUBreadthFirstSearchResult>;

/** Borrow the vertex-aligned results for the lifetime of the owning graph. */
export type GPUBreadthFirstSearchResult = Required<
  Pick<GPUGraphAlgorithmsBreadthFirstSearchProps, 'distances' | 'predecessors' | 'mask'>
>;

/** Publish vertex-aligned hop distance, predecessor, and reachability values. */
export const gpuBreadthFirstSearch = {
  /** Adds a bounded breadth-first traversal and returns its distances and predecessors. */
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
        distances:
          props.distances ??
          allocateOutput(commandGraph.device, vectors, id + '-distances', 'uint32', length),
        predecessors:
          props.predecessors ??
          allocateOutput(commandGraph.device, vectors, id + '-predecessors', 'uint32', length),
        mask:
          props.mask ?? allocateOutput(commandGraph.device, vectors, id + '-mask', 'uint32', length)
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
  /** Adds the configured PageRank iterations and returns their GPU-resident results. */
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

/** Progressive layout state and optional spatial approximation, on an existing CSR topology. */
export type GPUStepForceLayoutProps = {
  id: string;
  layout: Omit<GPUGraphAlgorithmsForceLayoutProps, 'id'>;
  /** Omit to use exact all-pairs repulsion. The graph allocates the spatial index. */
  spatial?: Pick<
    GPUGraphAlgorithmsSpatialForceLayoutProps,
    'gridSize' | 'bounds' | 'theta' | 'nearCellRadius'
  > & {
    /** Maximum indexed vertices. Defaults to the topology's vertex count. */
    vertexCapacity?: number;
  };
};

/** Borrowed state views for downstream rendering or analysis, with optional spatial diagnostics. */
export type GPUStepForceLayoutResult = {
  readonly positions: GPUGraphDataView<'float32x2'>;
  readonly velocities: GPUGraphDataView<'float32x2'>;
  readonly spatial?: {
    readonly count: GPUGraphDataView<'uint32'>;
    readonly overflow: GPUGraphDataView<'uint32'>;
    /** Physical bytes allocated for the spatial index. */
    readonly byteLength: number;
  };
};

/** Advance exact or spatial force layout without rebuilding CSR or submitting commands. */
export const gpuStepForceLayout = {
  /** Adds a force-layout step and returns the resulting position and velocity resources. */
  [gpuCommandGraphContribution]<Parameters>(
    commandGraph: GPUCommandGraph<Parameters>,
    {id, layout: configuration, spatial}: GPUStepForceLayoutProps
  ): GPUCommandGraphContribution<GPUStepForceLayoutResult> {
    const layout = new GPUGraphAlgorithmsForceLayout({...configuration, id});
    const {device} = commandGraph;
    const vectors: GPUVector[] = [];
    const destroy = () => {
      for (const vector of vectors) vector.destroy();
    };
    try {
      let spatialResult: GPUStepForceLayoutResult['spatial'];
      if (spatial) {
        const prefix = id + '-spatial';
        const [width, height] = spatial.gridSize;
        // Each dimension must be a positive integer before allocating the index.
        assert(
          Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0
        );
        const cellCount = width * height;
        const count = allocateOutput(device, vectors, prefix + '-count', 'uint32', 1);
        const overflow = allocateOutput(device, vectors, prefix + '-overflow', 'uint32', 1);
        new GPUGraphAlgorithmsSpatialForceLayout({
          ...spatial,
          id: prefix,
          layout,
          cellOffsets: allocateOutput(
            device,
            vectors,
            prefix + '-offsets',
            'uint32',
            cellCount + 1
          ),
          vertexIds: allocateOutput(
            device,
            vectors,
            prefix + '-vertices',
            'uint32',
            spatial.vertexCapacity ?? layout.topology.graph.vertexCount
          ),
          cellCenters: allocateOutput(device, vectors, prefix + '-centers', 'float32x2', cellCount),
          count,
          overflow
        }).addToGraph(commandGraph);
        spatialResult = {
          count: commandGraph.importGPUVector(prefix + '-count', count).data[0],
          overflow: commandGraph.importGPUVector(prefix + '-overflow', overflow).data[0],
          byteLength: vectors.reduce((total, vector) => total + vector.data[0].buffer.byteLength, 0)
        };
      } else {
        layout.addToGraph(commandGraph);
      }
      return {
        result: {
          positions: commandGraph.importGPUVector(id + '-positions', layout.positions).data[0],
          velocities: commandGraph.importGPUVector(id + '-velocities', layout.velocities).data[0],
          spatial: spatialResult
        },
        destroy
      };
    } catch (error) {
      destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUStepForceLayoutProps>;
