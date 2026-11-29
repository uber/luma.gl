// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core';
import type {GPUGraphOperationInstance} from './gpu-operation';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationLoweringContext} from './gpu-graph-lowering';
import type {GPUGraphScalarDescriptor, GPUGraphVectorDescriptor} from './gpu-graph-value';

type Port =
  | Pick<GPUGraphScalarDescriptor, 'type' | 'format'>
  | Pick<GPUGraphVectorDescriptor, 'type' | 'format'>;
type OutputPort =
  | Port
  | (Pick<GPUGraphVectorDescriptor, 'type' | 'format'> & {readonly capacityLike: string});

/** Reusable WebGPU operation. Each use binds local scalar and vector ports to graph value names. */
export interface GPUGraphOperation {
  readonly type: string;
  readonly inputs: Readonly<Record<string, Port>>;
  readonly outputs: Readonly<Record<string, OutputPort>>;
  lower<Parameters>(
    context: GPUGraphOperationLoweringContext<Parameters>,
    bindings: Readonly<Record<string, string>>,
    id: string
  ): void;
}

/** Names required by a single use of a declarative operation. */
export type GPUGraphOperationBindings<Definition extends GPUGraphOperation> = Readonly<
  Record<Extract<keyof Definition['inputs'] | keyof Definition['outputs'], string>, string>
>;

/** @internal One bound occurrence, including its planner contract. */
export class BoundGraphOperation implements GPUGraphOperationInstance {
  readonly type: string;
  readonly contract: GPUGraphOperationContract;
  readonly bindings: Readonly<Record<string, string>>;

  constructor(
    readonly definition: GPUGraphOperation,
    bindings: Readonly<Record<string, string>>,
    readonly id: string
  ) {
    this.type = definition.type;
    this.bindings = Object.freeze({...bindings});
    const inputs = Object.entries(definition.inputs);
    const outputs = Object.entries(definition.outputs);
    for (const [port] of [...inputs, ...outputs])
      assert(typeof this.bindings[port] === 'string' && Object.hasOwn(this.bindings, port));
    // Each output names one produced graph value.
    assert(new Set(outputs.map(([port]) => this.bindings[port])).size === outputs.length);
    this.contract = {
      outputs: ({getValue}) => {
        for (const [port, descriptor] of inputs) {
          const value = getValue(this.bindings[port]);
          assert(value.type === descriptor.type && value.format === descriptor.format);
        }
        return Object.fromEntries(
          outputs.map(([port, descriptor]) => [
            this.bindings[port],
            'capacityLike' in descriptor
              ? ({type: descriptor.type, format: descriptor.format} as const)
              : descriptor
          ])
        );
      },
      values: [
        ...inputs.map(([port]) => ({value: this.bindings[port], access: 'read' as const})),
        ...outputs.map(([port, descriptor]) => {
          if ('capacityLike' in descriptor) {
            assert(
              Object.hasOwn(definition.inputs, descriptor.capacityLike) &&
                definition.inputs[descriptor.capacityLike].type === 'vector'
            );
            return {
              value: this.bindings[port],
              access: 'write' as const,
              shape: {like: this.bindings[descriptor.capacityLike]}
            };
          }
          return {value: this.bindings[port], access: 'write' as const};
        })
      ]
    };
  }
}
