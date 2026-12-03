// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUCommandGraphEntry} from './gpu-command-node';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUCommandGraph} from './gpu-command-graph';

/** Builds command nodes using resources from the target command graph. */
export interface GPUGraphCommandProducer {
  /**
   * Builds entries using resources from the supplied command graph. The graph adds and lowers
   * the returned entries.
   */
  getCommandNodes<Parameters>(
    graph: GPUCommandGraph<Parameters>
  ): readonly GPUCommandGraphEntry<Parameters>[];
}

export type GPUGraphOperationResource = {
  /** Logical resource label displayed in operation reports. */
  name: string;
  /** Optional resource category, such as scalar, vector, or texture. */
  kind?: string;
  /** Optional logical value format displayed by inspection tools. */
  format?: string;
  /** Optional logical dimensions, in the order used by the operation. */
  shape?: readonly number[];
};
export type GPUGraphOperationWorkload = Readonly<Record<string, number | string | boolean>>;
export type GPUGraphOperationConstraints = Readonly<Record<string, number | string | boolean>>;
export type GPUGraphOperationMetadata = {
  /**
   * Descriptive input resources for inspection. Execution dependencies come from the operation
   * contract.
   */
  inputs?: readonly GPUGraphOperationResource[];
  /** Descriptive outputs for inspection, including optional formats and shapes. */
  outputs?: readonly GPUGraphOperationResource[];
  /** Operation-specific counts and labels used to describe the amount of work. */
  workload?: GPUGraphOperationWorkload;
  /** Operation-specific limits or assumptions reported for diagnostics. */
  constraints?: GPUGraphOperationConstraints;
};

/**
 * Semantic unit in a GPUGraph.
 *
 * Operations describe intent and contain no execution-graph mutation API. Backends lower them
 * through GPUGraphCompiler. Concrete primitives construct execution nodes explicitly.
 */
export interface GPUGraphOperationInstance {
  /** Identifier for this configured occurrence in the semantic graph. */
  readonly id: string;
  /** Stable discriminator used to select this operation's backend lowering. */
  readonly type: string;
  /** Optional diagnostic description of resources, workload, and constraints. */
  readonly metadata?: GPUGraphOperationMetadata;
  /** Logical reads, writes and output shapes for reusable-program planning. */
  readonly contract?: GPUGraphOperationContract;
}

/** A semantic operation or an explicit command producer accepted by GPUGraph. */
export type GPUGraphStep = GPUGraphOperationInstance | GPUGraphCommandProducer;
/** Steps and arrays that can be added to a semantic graph. */
export type GPUGraphOperationLike = GPUGraphStep | readonly GPUGraphOperationLike[];

/** Semantic hierarchy. Grouping never implies synchronization or a command-graph child graph. */
export class GPUCompositeOperation<Operation extends GPUGraphStep = GPUGraphStep>
  implements GPUGraphOperationInstance
{
  readonly id: string;
  readonly type: string = 'composite';
  readonly operations: readonly Operation[];
  readonly metadata?: GPUGraphOperationMetadata;

  /** @internal Constructed when the graph captures a named scope or control-flow body. */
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
  /** Operation occurrence ID displayed at this node of the semantic hierarchy. */
  id: string;
  /** Operation discriminator used to group and inspect nodes. */
  type: string;
  /** Reported operation metadata, when available. */
  metadata?: GPUGraphOperationMetadata;
  /** Nested semantic nodes in declaration order. */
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
