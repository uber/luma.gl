// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {lowerDispatchCommand} from './gpu-declarative-command';
import type {GPUCommandGraph} from './gpu-command-graph';
import type {GPUCommandGraphComputeNode} from './gpu-command-node';
import {GPUScalar, getGPUScalarWGSLStore, getGPUValueArenaWGSLBinding} from './gpu-scalar';

/** WebGPU execution primitive writing one host-known literal to an arena scalar. */
export class GPUScalarLiteral {
  readonly id: string;
  constructor(readonly props: {id?: string; output: GPUScalar; value: number}) {
    this.id = props.id ?? `${props.output.id}-literal`;
  }

  /** Constructs execution nodes without mutating the target graph. */
  getCommandNodes<Parameters>(
    graph: GPUCommandGraph<Parameters>
  ): readonly GPUCommandGraphComputeNode<Parameters>[] {
    const {output, value} = this.props;
    if (output.arena.graph !== (graph as unknown as GPUCommandGraph<unknown>))
      throw new Error(`${this.id} output must belong to target graph`);
    const expression =
      output.format === 'float32'
        ? `f32(${value})`
        : output.format === 'uint32'
          ? `${value}u`
          : `${value}i`;
    const source = `
${getGPUValueArenaWGSLBinding(0, 0)}

@compute @workgroup_size(1)
fn main() {
  ${getGPUScalarWGSLStore(output, expression)}
}
`;
    const buffer = output.arena.buffer;
    return [
      lowerDispatchCommand({
        type: 'compute',
        id: this.id,
        workload: {
          operation: 'GPUScalarLiteral',
          commandCount: 1,
          maximumWorkgroupCount: 1,
          maximumInvocationCount: 1,
          readByteLength: 0,
          writeByteLength: 4
        },
        command: {
          op: 'dispatch',
          source,
          bindings: [{name: 'gpuValues', buffer, usage: 'storage-write'}],
          workgroups: [1, 1, 1]
        }
      })
    ];
  }
}
