// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import type {GPUGraphOperationInstance, GPUGraphStep} from './gpu-operation';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationLoweringContext} from './gpu-graph-lowering';
import type {GPUGraphScalarDescriptor, GPUGraphVectorDescriptor} from './gpu-graph-value';

type Port =
  | Pick<GPUGraphScalarDescriptor, 'type' | 'format'>
  | Pick<GPUGraphVectorDescriptor, 'type' | 'format'>;
type OutputPort =
  | Port
  | (Pick<GPUGraphVectorDescriptor, 'type' | 'format'> & {
      /** Input port name whose vector capacity constrains this output. */
      readonly capacityLike: string;
    });

/** Configuration hook for libraries defining new operations. Scopes call it when adding work. */
export const gpuGraphOperationConfiguration = Symbol.for('@luma.gl/graph/operation-configuration');

/** A reusable graph operation with fixed ports or an operation-specific configuration. */
export interface GPUGraphOperation<Configuration extends unknown[] = never[]> {
  /** Stable semantic discriminator used to identify this operation and select its lowering. */
  readonly type: string;
  /** Named scalar and vector input ports. Input ports are read-only unless marked `read-write`. */
  readonly inputs?: Readonly<
    Record<
      string,
      Port & {
        /** Marks a port that the operation mutates in place. Omit for a read-only input. */
        readonly access?: 'read-write';
      }
    >
  >;
  /** Named result ports and their formats. A vector result can inherit capacity from an input. */
  readonly outputs?: Readonly<Record<string, OutputPort>>;
  /** Construct commands for a use of a fixed-port WebGPU operation. */
  lower?<Parameters>(
    context: GPUGraphOperationLoweringContext<Parameters>,
    bindings: Readonly<Record<string, string>>,
    id: string
  ): void;
  /** @internal Capture configuration for one occurrence, including nested steps and callbacks. */
  [gpuGraphOperationConfiguration]?(...configuration: Configuration): GPUGraphStep;
  /** Describe resource access when the ports depend on the supplied configuration. */
  getContract?(...configuration: Configuration): GPUGraphOperationContract;
}

type WithFields<Field extends keyof GPUGraphOperation> = Pick<GPUGraphOperation, 'type'> &
  Required<Pick<GPUGraphOperation, Field>>;
/** @internal */
export type GPUGraphPortOperation = WithFields<'inputs' | 'outputs' | 'lower'>;
type OperationConfiguration = (...configuration: never[]) => GPUGraphStep;
/** @internal */
export type GPUGraphConfiguredOperation<
  Type extends string = string,
  Configure = OperationConfiguration
> = {
  /** Semantic discriminator for inspection and lowering. */
  readonly type: Type;
  /** Creates the configured occurrence when a scope adds this definition. */
  readonly [gpuGraphOperationConfiguration]: Configure;
};
/** @internal Link a definition to the configuration its hook accepts. */
export type GPUGraphOperationArguments<Definition extends GPUGraphConfiguredOperation> = Parameters<
  Definition[typeof gpuGraphOperationConfiguration]
>;
/** @internal Valid authoring forms for graph.add. */
export type GPUGraphOperationDefinition = GPUGraphPortOperation | GPUGraphConfiguredOperation;

/** Names required by a single use of a declarative operation. */
export type GPUGraphOperationBindings<Definition extends GPUGraphPortOperation> = Readonly<
  Record<Extract<keyof Definition['inputs'] | keyof Definition['outputs'], string>, string>
>;

/** Defines an operation that captures typed configuration when it is added to a scope. */
export function defineGPUGraphOperation<
  const Type extends string,
  Configure extends OperationConfiguration
>(type: Type, create: Configure): GPUGraphConfiguredOperation<Type, Configure> {
  return {type, [gpuGraphOperationConfiguration]: create} as const;
}

/** @internal Use an existing step constructor as the configuration hook. */
export function defineGPUGraphOperationFromClass<
  const Type extends string,
  Configuration extends unknown[],
  Step extends GPUGraphStep
>(
  type: Type,
  Step: new (...configuration: Configuration) => Step
): GPUGraphConfiguredOperation<Type, (...configuration: Configuration) => Step> {
  return {
    type,
    [gpuGraphOperationConfiguration]: (...configuration: Configuration) =>
      new Step(...configuration)
  };
}

/** @internal Resolve named values for one occurrence of a fixed-port operation. */
export function createPortOperation<Definition extends GPUGraphPortOperation>(
  definition: Definition,
  bindings: GPUGraphOperationBindings<NoInfer<Definition>>,
  id: string = definition.type
): GPUGraphOperationInstance {
  return new BoundGraphOperation(definition, bindings, id);
}

/** @internal One bound occurrence, including its planner contract. */
export class BoundGraphOperation implements GPUGraphOperationInstance {
  readonly type: string;
  readonly contract: GPUGraphOperationContract;
  readonly bindings: Readonly<Record<string, string>>;

  constructor(
    readonly definition: GPUGraphPortOperation,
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
        ...inputs.map(
          ([port, descriptor]) =>
            ({value: this.bindings[port], access: descriptor.access ?? 'read'}) as const
        ),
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
