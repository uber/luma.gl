// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUCompaction} from './gpu-compaction';
import type {GPUGraphOperationLoweringContext} from './gpu-graph-lowering';
import {
  BoundGraphOperation,
  type GPUGraphOperation,
  type GPUGraphOperationBindings
} from './gpu-operation-definition';

const uintVector = {type: 'vector', format: 'uint32'} as const;

/** Stable WebGPU compaction. Output capacity follows input and count holds the valid row count. */
export const gpuCompact = {
  type: 'compaction',
  inputs: {input: uintVector, flags: uintVector},
  outputs: {
    output: {...uintVector, capacityLike: 'input'},
    count: {type: 'scalar', format: 'uint32'}
  },
  lower<Parameters>(
    context: GPUGraphOperationLoweringContext<Parameters>,
    {input, flags, output, count}: Readonly<Record<string, string>>,
    id: string
  ) {
    context.graph.add(
      new GPUCompaction({
        id,
        input: context.resolveVector<'uint32'>(input),
        flags: context.resolveVector<'uint32'>(flags),
        output: context.resolveVector<'uint32'>(output),
        count: context.resolveScalar<'uint32'>(count).view
      })
    );
  }
} as const satisfies GPUGraphOperation;

export type GPUCompactionOperationProps = GPUGraphOperationBindings<typeof gpuCompact> & {
  id?: string;
};

/** Constructor form for a bound compaction, including composition inside other operations. */
export class GPUCompactionOperation extends BoundGraphOperation {
  readonly props: Readonly<GPUCompactionOperationProps>;
  constructor(props: GPUCompactionOperationProps) {
    const {id, ...bindings} = props;
    super(gpuCompact, bindings, id ?? `${props.output}-compaction`);
    this.props = Object.freeze({...props});
  }
}
