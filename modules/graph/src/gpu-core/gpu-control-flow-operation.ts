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
  /** Identifier for this predicate in validation and lowering reports. */
  id: string;
  /** Discriminator for a predicate whose value is evaluated on the GPU. */
  source: 'gpu';
  /** Logical uint32 scalar. A zero value is false and a nonzero value is true. */
  value: GPUGraphScalar<'uint32'>;
  /** Optional source expression retained for explanations and diagnostics. */
  expression?: string;
};

/** @internal Captured conditional body. */
export type GPUIfProps = {
  /** ID for the conditional group. The enclosing scope supplies one when omitted. */
  id?: string;
  /** GPU scalar condition that controls whether the body executes. */
  predicate: GPUGraphPredicate;
  /** Steps captured from the scoped body, in declaration order. */
  body: GPUGraphStep | readonly GPUGraphStep[];
  /** Descriptive metadata for the conditional group in inspection reports. */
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
  /** ID for the loop group. The enclosing scope supplies one when omitted. */
  id?: string;
  /** Steps captured from the scoped body for each iteration. */
  body: GPUGraphStep | readonly GPUGraphStep[];
  /** GPU predicate that gates body steps after the minimum iterations. Omit for a counted loop. */
  predicate?: GPUGraphPredicate;
  /** Positive safe-integer upper bound on the number of iterations. */
  maximumIterations: number;
  /** Number of unconditional iterations before predicate gating starts. Defaults to zero. */
  minimumIterations?: number;
  /** Descriptive metadata for the loop group in inspection reports. */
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
