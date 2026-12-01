// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUCommandGraphEntry} from './gpu-command-node';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUCommandGraph} from './gpu-command-graph';

/** Builds command nodes using resources from the target command graph. */
export interface GPUGraphCommandProducer {
  getCommandNodes<Parameters>(
    graph: GPUCommandGraph<Parameters>
  ): readonly GPUCommandGraphEntry<Parameters>[];
}

export type GPUGraphOperationResource = {
  name: string;
  kind?: string;
  format?: string;
  shape?: readonly number[];
};
export type GPUGraphOperationWorkload = Readonly<Record<string, number | string | boolean>>;
export type GPUGraphOperationConstraints = Readonly<Record<string, number | string | boolean>>;
export type GPUGraphOperationMetadata = {
  inputs?: readonly GPUGraphOperationResource[];
  outputs?: readonly GPUGraphOperationResource[];
  workload?: GPUGraphOperationWorkload;
  constraints?: GPUGraphOperationConstraints;
};

/**
 * Semantic unit in a GPUGraph.
 *
 * Operations describe intent and contain no execution-graph mutation API. Backends lower them
 * through GPUGraphCompiler. Concrete primitives construct execution nodes explicitly.
 */
export interface GPUGraphOperationInstance {
  readonly id: string;
  readonly type: string;
  readonly metadata?: GPUGraphOperationMetadata;
  /** Logical reads, writes and output shapes for reusable-program planning. */
  readonly contract?: GPUGraphOperationContract;
}

/** A semantic operation or an explicit command producer accepted by GPUGraph. */
export type GPUGraphStep = GPUGraphOperationInstance | GPUGraphCommandProducer;
export type GPUGraphOperationLike = GPUGraphStep | readonly GPUGraphOperationLike[];

/** Semantic hierarchy. Grouping never implies synchronization or a command-graph child graph. */
export class GPUCompositeOperation<Operation extends GPUGraphStep = GPUGraphStep>
  implements GPUGraphOperationInstance
{
  readonly id: string;
  readonly type: string = 'composite';
  readonly operations: readonly Operation[];
  readonly metadata?: GPUGraphOperationMetadata;

  /** @deprecated Add a step array directly or use `composite.bind(steps, props)` for a named group. */
  constructor(
    props:
      | readonly Operation[]
      | {
          id?: string;
          operations: readonly Operation[];
          metadata?: GPUGraphOperationMetadata;
        }
  ) {
    const normalized: {
      id?: string;
      operations: readonly Operation[];
      metadata?: GPUGraphOperationMetadata;
    } = Array.isArray(props)
      ? {operations: props as readonly Operation[]}
      : (props as {
          id?: string;
          operations: readonly Operation[];
          metadata?: GPUGraphOperationMetadata;
        });
    this.id = normalized.id ?? 'gpu-composite-operation';
    this.operations = Object.freeze([...normalized.operations]);
    this.metadata = normalized.metadata;
  }
}

export type GPUGraphOperationTree = {
  id: string;
  type: string;
  metadata?: GPUGraphOperationMetadata;
  children?: readonly GPUGraphOperationTree[];
};

export function isGPUGraphOperationInstance(
  operation: GPUGraphStep
): operation is GPUGraphOperationInstance {
  const candidate = operation as Partial<GPUGraphOperationInstance>;
  return typeof candidate.id === 'string' && typeof candidate.type === 'string';
}

export function getGPUOperationTree(operation: GPUGraphStep): GPUGraphOperationTree {
  if (operation instanceof GPUCompositeOperation) {
    return Object.freeze({
      id: operation.id,
      type: operation.type,
      ...(operation.metadata ? {metadata: operation.metadata} : {}),
      children: Object.freeze(operation.operations.map(getGPUOperationTree))
    });
  }
  if (isGPUGraphOperationInstance(operation)) {
    return Object.freeze({
      id: operation.id,
      type: operation.type,
      ...(operation.metadata ? {metadata: operation.metadata} : {})
    });
  }
  return Object.freeze({
    id: operation.constructor?.name ?? 'gpu-command-node-producer',
    type: 'command-node-producer'
  });
}

/** Identifies concrete execution primitives. */
export function isGPUGraphCommandProducer(
  operation: GPUGraphStep
): operation is GPUGraphCommandProducer {
  return typeof (operation as GPUGraphCommandProducer).getCommandNodes === 'function';
}
