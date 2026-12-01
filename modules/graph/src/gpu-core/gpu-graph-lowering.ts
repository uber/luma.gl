// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {TextureFormat} from '@luma.gl/core/api';
import type {GPUGraphTextureHandle, GPUGraphTextureView} from './gpu-command-graph';

import type {GPUCommandGraph, GPUGraphVectorView} from './gpu-command-graph';
import type {GPUScalar} from './gpu-scalar';
import type {
  GPUGraphScalar,
  GPUGraphVector,
  GPUGraphVectorFormat,
  GPUGraphTexture,
  GPUGraphTextureViewRef
} from './gpu-graph-value';
import type {GPUGraphPredicate} from './gpu-control-flow-operation';
import type {GPUGraphOperationInstance, GPUGraphStep} from './gpu-operation';
/** Backend features considered when choosing how to lower semantic operations. */
export type GPUGraphBackendCapabilities = {
  /** Execution backend identifier used in diagnostics and lowering. */
  backend: string;
  /** Whether the backend can guard work with a GPU-computed predicate. */
  gpuConditionals: boolean;
  /** Whether the backend can repeat command subgraphs directly on the GPU. */
  nativeLoops: boolean;
  /** Whether the backend supports executing child graphs as graph nodes. */
  childGraphs: boolean;
};
/** One recorded decision explaining which backend implementation was selected. */
export type GPUGraphOperationLoweringDecision = {
  /** ID of the semantic operation being lowered. */
  operationId: string;
  /** Operation discriminator used to select the lowerer. */
  operationType: string;
  /** Name of the selected backend implementation. */
  lowering: string;
  /** Explanation of the capabilities, inputs, or constraints behind the choice. */
  reason: string;
};
/** Compiler services used to resolve logical values and emit commands for one operation. */
export type GPUGraphOperationLoweringContext<Parameters = void> = {
  /** Target command graph. Add commands here so their dependencies are recorded. */
  graph: GPUCommandGraph<Parameters>;
  /** Backend features available to this lowering. */
  capabilities: GPUGraphBackendCapabilities;
  /** Lowers a nested semantic step in the current operation scope. */
  lower: (operation: GPUGraphStep) => void;
  /** Lowers a nested step under the supplied GPU predicate. */
  lowerConditional: (predicate: GPUGraphPredicate, operation: GPUGraphStep) => void;
  /**
   * Finds the caller's scalar declaration by reference or ID and returns its physical arena
   * location.
   */
  resolveScalar: <T extends 'float32' | 'uint32' | 'sint32'>(
    scalar: GPUGraphScalar<T> | string
  ) => GPUScalar<T>;
  /** Finds the caller's vector by reference or ID and returns its concrete chunked view. */
  resolveVector: <T extends GPUGraphVectorFormat>(
    vector: GPUGraphVector<T> | string
  ) => GPUGraphVectorView<T>;
  /** Finds the physical texture handle for a logical texture reference or ID. */
  resolveTexture: <Format extends TextureFormat>(
    texture: GPUGraphTexture<Format> | string
  ) => GPUGraphTextureHandle<Format>;
  /** Resolves a logical texture or selected subresources to a command-graph view. */
  resolveTextureView: <Format extends TextureFormat>(
    texture: GPUGraphTexture<Format> | GPUGraphTextureViewRef<Format> | string
  ) => GPUGraphTextureView<Format>;
  /** Adds an implementation choice to the lowering report. */
  recordDecision: (decision: GPUGraphOperationLoweringDecision) => void;
};
/** Callback that emits command-graph work for one configured semantic operation. */
export type GPUGraphOperationLowerer<
  Parameters = void,
  Operation extends GPUGraphOperationInstance = GPUGraphOperationInstance
> = (operation: Operation, context: GPUGraphOperationLoweringContext<Parameters>) => void;
/** Immutable compilation input; compose sets with ordinary array spread. */
export type GPUGraphOperationLowering<
  Parameters = void,
  Operation extends GPUGraphOperationInstance = GPUGraphOperationInstance
> = Readonly<{
  /** Semantic operation discriminator this lowerer handles. */
  type: string;
  /** Emits the concrete commands for one occurrence using the supplied context. */
  lower(operation: Operation, context: GPUGraphOperationLoweringContext<Parameters>): void;
}>;
