// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import type {Device} from '@luma.gl/core/api';
import type {GPUVector} from '@luma.gl/graph/gpu-data';
import type {GPUCommandGraph} from '../gpu-core/gpu-command-graph';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution
} from '../gpu-core/gpu-command-node';
import {gpuGraphOperationConfiguration} from '../gpu-core/gpu-operation-definition';
import {allocateOutput} from './gpu-graph-output';
import {namedModularity} from './gpu-graph-modularity-views';
import {
  GPUGraphAlgorithmsCoreNumber,
  type GPUGraphAlgorithmsCoreNumberProps
} from './gpu-graph-core-number';
import {
  GPUGraphAlgorithmsLocalClusteringCoefficient,
  type GPUGraphAlgorithmsLocalClusteringCoefficientProps
} from './gpu-graph-local-clustering-coefficient';
import {
  GPUGraphAlgorithmsModularity,
  type GPUGraphAlgorithmsModularityProps
} from './gpu-graph-modularity';
import {
  GPUGraphAlgorithmsModularityOptimization,
  type GPUGraphAlgorithmsModularityOptimizationProps
} from './gpu-graph-modularity-optimization';

type AllocateOutput = <Format extends 'float32' | 'uint32'>(
  name: string,
  format: Format,
  length: number
) => GPUVector<Format>;

function contributeOutputs<Result extends object>(
  device: Device,
  id: string,
  record: (allocate: AllocateOutput) => Result
): GPUCommandGraphContribution<Result> {
  const owned: GPUVector[] = [];
  const destroy = () => {
    for (const vector of owned) vector.destroy();
  };
  try {
    const result = record((name, format, length) =>
      allocateOutput(device, owned, id + '-' + name, format, length)
    );
    return {result, destroy};
  } catch (error) {
    destroy();
    throw error;
  }
}

export type GPUCoreNumberResult = Pick<
  GPUGraphAlgorithmsCoreNumberProps,
  'output' | 'converged' | 'degeneracy'
>;
export type GPUCoreNumberProps = Omit<
  GPUGraphAlgorithmsCoreNumberProps,
  'id' | 'output' | 'converged' | 'degeneracy'
> & {
  id: string;
  output?: GPUVector<'uint32'>;
  converged?: GPUVector<'uint32'> | true;
  degeneracy?: GPUVector<'uint32'> | true;
};

/** Compute per-vertex core numbers and optional graph degeneracy. */
export const gpuCoreNumber = {
  /** Adds core-number computation and returns the GPU-resident result. */
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUCoreNumberProps
  ): GPUCommandGraphContribution<GPUCoreNumberResult> {
    return contributeOutputs(graph.device, props.id, allocate => {
      const {vertexCount} = props.topology.graph;
      const result = {
        output: props.output ?? allocate('output', 'uint32', vertexCount),
        converged: props.converged === true ? allocate('converged', 'uint32', 1) : props.converged,
        degeneracy:
          props.degeneracy === true ? allocate('degeneracy', 'uint32', 1) : props.degeneracy
      };
      new GPUGraphAlgorithmsCoreNumber({...props, ...result}).addToGraph(graph);
      return result;
    });
  }
} as const;

export type GPULocalClusteringCoefficientResult = Pick<
  GPUGraphAlgorithmsLocalClusteringCoefficientProps,
  'output' | 'triangles'
>;
export type GPULocalClusteringCoefficientProps = Omit<
  GPUGraphAlgorithmsLocalClusteringCoefficientProps,
  'id' | 'output' | 'triangles'
> & {
  id: string;
  output?: GPUVector<'float32'>;
  triangles?: GPUVector<'uint32'> | true;
};

/** Count closed neighbor pairs and compute local clustering coefficients. */
export const gpuLocalClusteringCoefficient = {
  /** Adds local clustering and returns the coefficients and triangle counts. */
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPULocalClusteringCoefficientProps
  ): GPUCommandGraphContribution<GPULocalClusteringCoefficientResult> {
    return contributeOutputs(graph.device, props.id, allocate => {
      const {vertexCount} = props.topology.graph;
      const result = {
        output: props.output ?? allocate('output', 'float32', vertexCount),
        triangles:
          props.triangles === true ? allocate('triangles', 'uint32', vertexCount) : props.triangles
      };
      new GPUGraphAlgorithmsLocalClusteringCoefficient({...props, ...result}).addToGraph(graph);
      return result;
    });
  }
} as const;

export type GPUModularityResult = Pick<
  GPUGraphAlgorithmsModularityProps,
  'output' | 'communityContributions' | 'valid'
>;
export type GPUModularityContributionProps = Omit<
  GPUGraphAlgorithmsModularityProps,
  'id' | 'output' | 'communityContributions' | 'valid'
> & {
  id: string;
  output?: GPUVector<'float32'>;
  communityContributions?: GPUVector<'float32'> | true;
  valid?: GPUVector<'uint32'> | true;
};

/** Score existing communities against the original edge columns. */
export const gpuModularity = {
  type: namedModularity.type,
  /** Configures a modularity score over named CSR and community values. */
  [gpuGraphOperationConfiguration]: namedModularity[gpuGraphOperationConfiguration],
  /** Adds modularity evaluation and returns its score and diagnostics. */
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUModularityContributionProps
  ): GPUCommandGraphContribution<GPUModularityResult> {
    return contributeOutputs(graph.device, props.id, allocate => {
      const {vertexCount} = props.graph;
      const result = {
        output: props.output ?? allocate('output', 'float32', 1),
        communityContributions:
          props.communityContributions === true
            ? allocate('communityContributions', 'float32', vertexCount)
            : props.communityContributions,
        valid: props.valid === true ? allocate('valid', 'uint32', 1) : props.valid
      };
      new GPUGraphAlgorithmsModularity({...props, ...result}).addToGraph(graph);
      return result;
    });
  }
} as const;

export type GPUOptimizeModularityResult = Pick<
  GPUGraphAlgorithmsModularityOptimizationProps,
  'output' | 'modularity' | 'converged' | 'valid'
>;
export type GPUOptimizeModularityProps = Omit<
  GPUGraphAlgorithmsModularityOptimizationProps,
  'id' | 'output' | 'modularity' | 'converged' | 'valid'
> & {
  id: string;
  output?: GPUVector<'uint32'>;
  modularity?: GPUVector<'float32'>;
  converged?: GPUVector<'uint32'> | true;
  valid?: GPUVector<'uint32'> | true;
};

/** Optimize a partition and publish its modularity in the same graph. */
export const gpuOptimizeModularity = {
  /** Adds modularity optimization and returns the resulting community assignments and metrics. */
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUOptimizeModularityProps
  ): GPUCommandGraphContribution<GPUOptimizeModularityResult> {
    return contributeOutputs(graph.device, props.id, allocate => {
      const {vertexCount} = props.topology.graph;
      const result = {
        output: props.output ?? allocate('output', 'uint32', vertexCount),
        modularity: props.modularity ?? allocate('modularity', 'float32', 1),
        converged: props.converged === true ? allocate('converged', 'uint32', 1) : props.converged,
        valid: props.valid === true ? allocate('valid', 'uint32', 1) : props.valid
      };
      new GPUGraphAlgorithmsModularityOptimization({...props, ...result}).addToGraph(graph);
      return result;
    });
  }
} as const;
