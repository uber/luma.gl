// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {TextureFormat} from '@luma.gl/core';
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
import type {GPUOperationPredicate} from './gpu-control-flow-operation';
import type {GPUGraphOperationInstance, GPUGraphStep} from './gpu-operation';
export type GPUGraphBackendCapabilities = {
  backend: string;
  gpuConditionals: boolean;
  nativeLoops: boolean;
  childGraphs: boolean;
};
export type GPUGraphOperationLoweringDecision = {
  operationId: string;
  operationType: string;
  lowering: string;
  reason: string;
};
export type GPUGraphOperationLoweringContext<Parameters = void> = {
  graph: GPUCommandGraph<Parameters>;
  capabilities: GPUGraphBackendCapabilities;
  lower: (operation: GPUGraphStep) => void;
  lowerConditional: (predicate: GPUOperationPredicate, operation: GPUGraphStep) => void;
  resolveScalar: <T extends 'float32' | 'uint32' | 'sint32'>(
    scalar: GPUGraphScalar<T> | string
  ) => GPUScalar<T>;
  resolveVector: <T extends GPUGraphVectorFormat>(
    vector: GPUGraphVector<T> | string
  ) => GPUGraphVectorView<T>;
  resolveTexture: <Format extends TextureFormat>(
    texture: GPUGraphTexture<Format> | string
  ) => GPUGraphTextureHandle<Format>;
  resolveTextureView: <Format extends TextureFormat>(
    texture: GPUGraphTexture<Format> | GPUGraphTextureViewRef<Format> | string
  ) => GPUGraphTextureView<Format>;
  recordDecision: (decision: GPUGraphOperationLoweringDecision) => void;
};
export type GPUGraphOperationLowerer<
  Parameters = void,
  Operation extends GPUGraphOperationInstance = GPUGraphOperationInstance
> = (operation: Operation, context: GPUGraphOperationLoweringContext<Parameters>) => void;
/** Immutable compilation input; compose sets with ordinary array spread. */
export type GPUGraphOperationLowering<
  Parameters = void,
  Operation extends GPUGraphOperationInstance = GPUGraphOperationInstance
> = Readonly<{
  type: string;
  lower(operation: Operation, context: GPUGraphOperationLoweringContext<Parameters>): void;
}>;
