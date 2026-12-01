// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {type GPUGraphOperation, gpuGraphOperationConfiguration} from './gpu-operation-definition';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationInstance} from './gpu-operation';
import type {GPUGraphScalar, GPUGraphScalarFormat} from './gpu-graph-value';

/** Literal value and destination scalar for {@link gpuScalarLiteral}. */
export type GPUScalarLiteralProps<Format extends GPUGraphScalarFormat = GPUGraphScalarFormat> = {
  id?: string;
  output: GPUGraphScalar<Format>;
  value: number;
};

/** Writes a host-known literal into backend-independent program scalar state. */
export class GPUGraphScalarLiteral<T extends GPUGraphScalarFormat = GPUGraphScalarFormat>
  implements GPUGraphOperationInstance
{
  /** Logical write of the scalar receiving the constant value. */
  get contract(): GPUGraphOperationContract {
    return {values: [{value: this.props.output, access: 'write'}]};
  }
  /** Discriminator used to lower a scalar assignment. */
  readonly type = 'scalar-literal';
  /** ID of this scalar assignment occurrence. */
  readonly id: string;
  /** @deprecated Use `graph.add(gpuScalarLiteral, props)`. */
  constructor(
    /** Configured scalar destination and its constant value. */
    readonly props: GPUScalarLiteralProps<T>
  ) {
    this.id = props.id ?? `${props.output.id}-literal`;
    if (!Number.isFinite(props.value)) throw new Error(`${this.id} value must be finite`);
    if (props.output.format !== 'float32' && !Number.isInteger(props.value))
      throw new Error(`${this.id} integer scalar literal must be an integer`);
  }
}

/** Describe a literal write to a compiler-declared scalar. */
export const gpuScalarLiteral = {
  /** Semantic discriminator for this operation in planning and diagnostics. */
  type: 'scalar-literal',
  /** Creates a step that assigns a fixed numeric value to the destination scalar. */
  [gpuGraphOperationConfiguration]<Format extends GPUGraphScalarFormat>(
    props: GPUScalarLiteralProps<Format>
  ): GPUGraphScalarLiteral<Format> {
    return new GPUGraphScalarLiteral<Format>(props);
  }
} as const satisfies GPUGraphOperation;
