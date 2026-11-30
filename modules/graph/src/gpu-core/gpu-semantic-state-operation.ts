// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUGraphOperation} from './gpu-operation-definition';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationInstance} from './gpu-operation';
import type {GPUGraphScalar, GPUGraphScalarFormat} from './gpu-graph-value';

/** Writes a host-known literal into backend-independent program scalar state. */
export class GPUGraphScalarLiteral<T extends GPUGraphScalarFormat = GPUGraphScalarFormat>
  implements GPUGraphOperationInstance
{
  get contract(): GPUGraphOperationContract {
    return {values: [{value: this.props.output, access: 'write'}]};
  }
  readonly type = 'scalar-literal';
  readonly id: string;
  constructor(readonly props: {id?: string; output: GPUGraphScalar<T>; value: number}) {
    this.id = props.id ?? `${props.output.id}-literal`;
    if (!Number.isFinite(props.value)) throw new Error(`${this.id} value must be finite`);
    if (props.output.format !== 'float32' && !Number.isInteger(props.value))
      throw new Error(`${this.id} integer scalar literal must be an integer`);
  }
}

/** Describe a literal write to a compiler-declared scalar. */
export const gpuScalarLiteral = {
  type: 'scalar-literal',
  bind<Format extends GPUGraphScalarFormat>(
    props: GPUGraphScalarLiteral<Format>['props']
  ): GPUGraphScalarLiteral<Format> {
    return new GPUGraphScalarLiteral<Format>(props);
  }
} as const satisfies GPUGraphOperation;
