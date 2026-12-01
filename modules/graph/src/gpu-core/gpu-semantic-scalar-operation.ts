// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUGraphOperation} from './gpu-operation-definition';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationInstance, GPUGraphOperationMetadata} from './gpu-operation';
import type {GPUGraphScalar} from './gpu-graph-value';
import type {
  GPUScalarArithmeticOperation,
  GPUScalarComparisonOperation,
  GPUScalarOperation
} from './gpu-scalar-operation';

/** Backend-independent scalar arithmetic/comparison in a GPUGraph. */
export class GPUGraphScalarOperation implements GPUGraphOperationInstance {
  /** Logical operand reads and result write used by graph planning. */
  get contract(): GPUGraphOperationContract {
    return {
      values: [
        {value: this.left, access: 'read'},
        ...(this.right ? [{value: this.right, access: 'read' as const}] : []),
        {value: this.output, access: 'write'}
      ]
    };
  }
  /** ID of this scalar operation occurrence. */
  readonly id: string;
  /** Discriminator used to select the scalar arithmetic lowering. */
  readonly type = 'scalar-operation';
  /** Arithmetic or comparison operator applied to the operands. */
  readonly operation: GPUScalarOperation;
  /** Logical scalar read as the first operand. */
  readonly left: GPUGraphScalar;
  /** Logical scalar read as the second operand. */
  readonly right?: GPUGraphScalar;
  /** Logical scalar receiving the computed result. */
  readonly output: GPUGraphScalar;
  /** Diagnostic metadata supplied for this scalar operation. */
  readonly metadata: GPUGraphOperationMetadata;

  /** @deprecated Use `gpuScalarArithmetic` or `gpuScalarCompare` with graph.add() or .bind(). */
  constructor(props: {
    /** Optional operation occurrence ID. */
    id?: string;
    /** Scalar arithmetic or comparison operator. */
    operation: GPUScalarOperation;
    /** Logical scalar supplying the left operand. */
    left: GPUGraphScalar;
    /** Logical scalar supplying the right operand. */
    right?: GPUGraphScalar;
    /** Logical scalar receiving the computed result. */
    output: GPUGraphScalar;
  }) {
    this.id = props.id ?? `gpu-scalar-${props.operation}`;
    this.operation = props.operation;
    this.left = props.left;
    this.right = props.right;
    this.output = props.output;
    validateScalarOperation(this);
    this.metadata = Object.freeze({
      inputs: Object.freeze([
        {name: 'left', kind: 'scalar', format: this.left.format},
        ...(this.right ? [{name: 'right', kind: 'scalar', format: this.right.format}] : [])
      ]),
      outputs: Object.freeze([{name: 'output', kind: 'scalar', format: this.output.format}]),
      workload: Object.freeze({scalarOperations: 1})
    });
  }
}

/** Configuration for {@link gpuScalarArithmetic}. */
export type GPUScalarArithmeticProps = {
  id?: string;
  operation: GPUScalarArithmeticOperation;
  left: GPUGraphScalar;
  right?: GPUGraphScalar;
  output: GPUGraphScalar;
};

/** Semantic operation definition for arithmetic on logical graph scalars. */
export const gpuScalarArithmetic = {
  /** Semantic discriminator for this operation in planning and diagnostics. */
  type: 'scalar-operation',
  /** Creates a scalar arithmetic step using the configured operator, operands, and destination. */
  bind(props: GPUScalarArithmeticProps): GPUGraphScalarOperation {
    return new GPUGraphScalarOperation(props);
  }
} as const satisfies GPUGraphOperation;

/** Configuration for {@link gpuScalarCompare}. */
export type GPUScalarCompareProps = {
  id?: string;
  operation: GPUScalarComparisonOperation;
  left: GPUGraphScalar;
  right: GPUGraphScalar;
  output: GPUGraphScalar<'uint32'>;
};

/** Semantic operation definition for comparing logical graph scalars. */
export const gpuScalarCompare = {
  /** Semantic discriminator for this operation in planning and diagnostics. */
  type: 'scalar-operation',
  /**
   * Creates a scalar comparison step that writes its predicate result to the configured
   * destination.
   */
  bind(props: GPUScalarCompareProps): GPUGraphScalarOperation {
    return new GPUGraphScalarOperation(props);
  }
} as const satisfies GPUGraphOperation;

function validateScalarOperation(operation: GPUGraphScalarOperation): void {
  const unary = operation.operation === 'copy' || operation.operation === 'sqrt';
  const comparison = isComparison(operation.operation);
  if (!unary && !operation.right) {
    throw new Error(`${operation.id} ${operation.operation} requires a right operand`);
  }
  if (unary && operation.right) {
    throw new Error(`${operation.id} ${operation.operation} does not accept a right operand`);
  }
  if (operation.right && operation.right.format !== operation.left.format) {
    throw new Error(`${operation.id} input scalar formats must match`);
  }
  if (operation.operation === 'sqrt' && operation.left.format !== 'float32') {
    throw new Error(`${operation.id} sqrt currently requires float32 input`);
  }
  if (comparison) {
    if (operation.output.format !== 'uint32') {
      throw new Error(`${operation.id} comparison output must be uint32`);
    }
  } else if (operation.output.format !== operation.left.format) {
    throw new Error(`${operation.id} arithmetic output format must match input format`);
  }
}

function isComparison(operation: GPUScalarOperation): operation is GPUScalarComparisonOperation {
  return [
    'equal',
    'not-equal',
    'less-than',
    'less-than-or-equal',
    'greater-than',
    'greater-than-or-equal'
  ].includes(operation as GPUScalarComparisonOperation);
}
