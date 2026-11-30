// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUCompaction} from './gpu-compaction';
import type {GPUGraphOperationLoweringContext} from './gpu-graph-lowering';
import {BoundGraphOperation, type GPUGraphOperation} from './gpu-operation-definition';

const uintVector = {type: 'vector', format: 'uint32'} as const;

const inputPorts = {input: uintVector, flags: uintVector};
const outputPorts = {
  output: {...uintVector, capacityLike: 'input'},
  count: {type: 'scalar', format: 'uint32'}
} as const;

/** Named resources for stable compaction and an optional diagnostic identifier. */
export type GPUCompactProps = Readonly<
  Record<keyof typeof inputPorts | keyof typeof outputPorts, string>
> & {id?: string};

/** Stable WebGPU compaction. Output capacity follows input and count holds the valid row count. */
export const gpuCompact = {
  type: 'compaction',
  inputs: inputPorts,
  outputs: outputPorts,
  /** Bind one compaction step for a composite, conditional, or loop. */
  bind({id, ...bindings}: GPUCompactProps): BoundGraphOperation {
    return new BoundGraphOperation(gpuCompact, bindings, id ?? `${bindings.output}-compaction`);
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

/** @deprecated Use {@link GPUCompactProps}. */
export type GPUCompactionOperationProps = GPUCompactProps;

/**
 * Constructor form for a bound compaction.
 * @deprecated Use `graph.add(gpuCompact, props)` or `gpuCompact.bind(props)` for nested steps.
 */
export class GPUCompactionOperation extends BoundGraphOperation {
  readonly props: Readonly<GPUCompactionOperationProps>;
  constructor(props: GPUCompactionOperationProps) {
    const {id, ...bindings} = props;
    super(gpuCompact, bindings, id ?? `${props.output}-compaction`);
    this.props = Object.freeze({...props});
  }
}
