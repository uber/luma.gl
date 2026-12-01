// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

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

/** @internal Captured conditional body. */
export type GPUIfProps = {
  id?: string;
  predicate: GPUGraphPredicate;
  body: GPUGraphStep | readonly GPUGraphStep[];
  metadata?: GPUGraphOperationMetadata;
};

export class GPUConditionalOperation extends GPUCompositeOperation {
  override readonly type: string = 'conditional';
  readonly predicate: GPUGraphPredicate;
  constructor(props: GPUIfProps) {
    const operations = Array.isArray(props.body) ? props.body : [props.body as GPUGraphStep];
    super({id: props.id ?? 'gpu-conditional-operation', operations, metadata: props.metadata});
    this.predicate = Object.freeze({...props.predicate});
  }
}
/** @internal Captured loop body. */
export type GPULoopProps = {
  id?: string;
  body: GPUGraphStep | readonly GPUGraphStep[];
  predicate?: GPUGraphPredicate;
  maximumIterations: number;
  minimumIterations?: number;
  metadata?: GPUGraphOperationMetadata;
};

export class GPULoopOperation extends GPUCompositeOperation {
  override readonly type: string = 'loop';
  readonly predicate?: GPUGraphPredicate;
  readonly maximumIterations: number;
  readonly minimumIterations: number;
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
  }
}
export function isGPUControlFlowOperation(
  operation: GPUGraphOperationInstance
): operation is GPUConditionalOperation | GPULoopOperation {
  return operation.type === 'conditional' || operation.type === 'loop';
}
