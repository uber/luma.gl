// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {type GPUGraphOperation, gpuGraphOperationConfiguration} from './gpu-operation-definition';
import type {GPUGraphOperationInstance} from './gpu-operation';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphVectorDescriptor, GPUGraphVectorFormat} from './gpu-graph-value';

/** Packed numeric rows supported by portable graph operations. */
export type GPUCPUArray = Float32Array | Int32Array | Uint32Array;
export type GPUCPUVector = {
  readonly format: GPUGraphVectorFormat;
  readonly length: number;
  readonly chunks: readonly {readonly values: GPUCPUArray; readonly length: number}[];
  /** Explicitly combine the source chunks into a new packed array. */
  pack(): GPUCPUArray;
};
export type GPUCPUResult = GPUCPUArray | {chunks: readonly {values: GPUCPUArray}[]};
export type CPUCallbackProps = {
  id: string;
  inputs: Readonly<Record<string, string>>;
  outputs: Readonly<Record<string, GPUGraphVectorDescriptor>>;
  /** Input arrays are borrowed read-only snapshots. Do not mutate returned arrays until run settles. */
  execute(context: {
    inputs: Readonly<Record<string, GPUCPUVector | number>>;
  }): Record<string, GPUCPUResult> | Promise<Record<string, GPUCPUResult>>;
};

/** Shared CPU operation intent. Executed by reusable, unscoped GPUGraph and GPUSimpleGraph. */
export class GPUCPUOperation implements GPUGraphOperationInstance {
  readonly type = 'cpu';
  readonly id: string;
  readonly inputs: CPUCallbackProps['inputs'];
  readonly outputs: CPUCallbackProps['outputs'];
  readonly execute: CPUCallbackProps['execute'];

  /** @deprecated Use `graph.add(cpuCallback, props)`. */
  constructor(props: CPUCallbackProps) {
    this.id = props.id;
    this.inputs = Object.freeze({...props.inputs});
    this.outputs = Object.freeze(
      Object.fromEntries(
        Object.entries(props.outputs).map(([name, descriptor]) => [
          name,
          Object.freeze({
            ...descriptor,
            ...(descriptor.chunkLengths
              ? {chunkLengths: Object.freeze([...descriptor.chunkLengths])}
              : {})
          })
        ])
      )
    );
    this.execute = props.execute;
  }

  get contract(): GPUGraphOperationContract {
    return cpuCallback.getContract(this);
  }
}

/** Describe a host callback that participates in graph execution. */
export const cpuCallback = {
  /** Semantic discriminator for this operation in planning and diagnostics. */
  type: 'cpu',
  /** Declares host callback inputs as logical reads and its declared outputs as logical writes. */
  getContract(props: CPUCallbackProps): GPUGraphOperationContract {
    return {
      outputs: props.outputs,
      values: [
        ...Object.values(props.inputs).map(value => ({value, access: 'read' as const})),
        ...Object.keys(props.outputs).map(value => ({value, access: 'write' as const}))
      ]
    };
  },
  /** Captures a host callback and its configured input and output declarations as a graph step. */
  [gpuGraphOperationConfiguration](props: CPUCallbackProps): GPUCPUOperation {
    return new GPUCPUOperation(props);
  }
} as const satisfies GPUGraphOperation;
