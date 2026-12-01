// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUGraphOperation} from './gpu-operation-definition';
import {
  GPUCompositeOperation,
  type GPUGraphOperationInstance,
  type GPUGraphStep,
  type GPUGraphOperationMetadata
} from './gpu-operation';
import type {GPUGraphScalar} from './gpu-graph-value';

/** Semantic boolean predicate backed by a logical uint32 program scalar (zero=false, nonzero=true). */
export type GPUGraphPredicate = {
  id: string;
  source: 'gpu';
  value: GPUGraphScalar<'uint32'>;
  expression?: string;
};
export type GPUGraphControlFlowLowering = 'auto' | 'unroll' | 'dynamic-gpu';

/** Configuration for {@link gpuIf}. */
export type GPUIfProps = {
  id?: string;
  predicate: GPUGraphPredicate;
  body: GPUGraphStep | readonly GPUGraphStep[];
  metadata?: GPUGraphOperationMetadata;
  lowering?: GPUGraphControlFlowLowering;
};

export class GPUConditionalOperation extends GPUCompositeOperation {
  override readonly type: string = 'conditional';
  readonly predicate: GPUGraphPredicate;
  readonly lowering: GPUGraphControlFlowLowering;
  /** @deprecated Use `graph.add(gpuIf, props)` or `gpuIf.bind(props)`. */
  constructor(props: GPUIfProps) {
    const operations = Array.isArray(props.body) ? props.body : [props.body as GPUGraphStep];
    super({id: props.id ?? 'gpu-conditional-operation', operations, metadata: props.metadata});
    this.predicate = Object.freeze({...props.predicate});
    this.lowering = props.lowering ?? 'auto';
  }
}
/** Configuration for {@link gpuLoop}. */
export type GPULoopProps = {
  id?: string;
  body: GPUGraphStep | readonly GPUGraphStep[];
  predicate?: GPUGraphPredicate;
  maximumIterations: number;
  minimumIterations?: number;
  metadata?: GPUGraphOperationMetadata;
  lowering?: GPUGraphControlFlowLowering;
};

export class GPULoopOperation extends GPUCompositeOperation {
  override readonly type: string = 'loop';
  readonly predicate?: GPUGraphPredicate;
  readonly maximumIterations: number;
  readonly minimumIterations: number;
  readonly lowering: GPUGraphControlFlowLowering;
  /** @deprecated Use `graph.add(gpuLoop, props)` or `gpuLoop.bind(props)`. */
  constructor(props: GPULoopProps) {
    const operations = Array.isArray(props.body) ? props.body : [props.body as GPUGraphStep];
    super({id: props.id ?? 'gpu-loop-operation', operations, metadata: props.metadata});
    if (!Number.isSafeInteger(props.maximumIterations) || props.maximumIterations < 1)
      throw new Error(`${this.id} maximumIterations must be a positive safe integer`);
    const minimumIterations = props.minimumIterations ?? 0;
    if (
      !Number.isSafeInteger(minimumIterations) ||
      minimumIterations < 0 ||
      minimumIterations > props.maximumIterations
    )
      throw new Error(`${this.id} minimumIterations must be between zero and maximumIterations`);
    this.predicate = props.predicate ? Object.freeze({...props.predicate}) : undefined;
    this.maximumIterations = props.maximumIterations;
    this.minimumIterations = minimumIterations;
    this.lowering = props.lowering ?? 'auto';
  }
}
export function isGPUControlFlowOperation(
  operation: GPUGraphOperationInstance
): operation is GPUConditionalOperation | GPULoopOperation {
  return operation.type === 'conditional' || operation.type === 'loop';
}

/** Describe a conditional body guarded by a GPU predicate. */
export const gpuIf = {
  type: 'conditional',
  bind(props: GPUIfProps): GPUConditionalOperation {
    return new GPUConditionalOperation(props);
  }
} as const satisfies GPUGraphOperation;

/** Describe a bounded loop over graph operations. */
export const gpuLoop = {
  type: 'loop',
  bind(props: GPULoopProps): GPULoopOperation {
    return new GPULoopOperation(props);
  }
} as const satisfies GPUGraphOperation;
