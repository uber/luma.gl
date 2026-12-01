// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {lowerDispatchCommand} from './gpu-declarative-command';
import {GPUCommandGraph, GPUGraphVectorView, type GPUGraphDataView} from './gpu-command-graph';
import {type GPUCommandGraphNode} from './gpu-command-node';
import {getBoundedDispatchLayout, getBoundedInvocationIndexSource} from './gpu-dispatch-utils';
import {getViewElementOffset, validatePackedView} from './graph-data-view-utils';
import {GPUScalar, getGPUScalarWGSLLoad, getGPUValueArenaWGSLBinding} from './gpu-scalar';
import {type GPUScalarDispatchGate, gateGPUCommandNodes} from './gpu-scalar-dispatch-gate';
import {alignGraphVectorViews, getGraphVectorData} from './graph-vector-view-utils';
const WORKGROUP_SIZE = 256;
export type GPUVectorScalarMADDProps = {
  id?: string;
  input: GPUGraphDataView<'float32'> | GPUGraphVectorView<'float32'>;
  scale: GPUScalar<'float32'>;
  addend: GPUGraphDataView<'float32'> | GPUGraphVectorView<'float32'>;
  output: GPUGraphDataView<'float32'> | GPUGraphVectorView<'float32'>;
  gate?: GPUScalarDispatchGate;
};
/** Broadcast MADD: `output[i] = scale * input[i] + addend[i]`. */
export class GPUVectorScalarMADD {
  readonly props: GPUVectorScalarMADDProps;
  readonly id: string;
  constructor(props: GPUVectorScalarMADDProps) {
    this.props = props;
    this.id = props.id ?? 'gpu-vector-scalar-madd';
    for (const [name, view] of Object.entries({
      input: props.input,
      addend: props.addend,
      output: props.output
    }))
      for (const chunk of getGraphVectorData(view))
        validatePackedView(chunk, ['float32'], `${this.id} ${name}`);
    if (props.input.length !== props.addend.length || props.input.length !== props.output.length)
      throw new Error(`${this.id} vector lengths must match`);
  }
  getCommandNodes<Parameters>(
    graph: GPUCommandGraph<Parameters>
  ): readonly GPUCommandGraphNode<Parameters>[] {
    const {input, scale, addend, output, gate} = this.props;
    if (
      input instanceof GPUGraphVectorView ||
      addend instanceof GPUGraphVectorView ||
      output instanceof GPUGraphVectorView
    ) {
      return alignGraphVectorViews(graph, [input, addend, output]).flatMap(
        ([inputChunk, addendChunk, outputChunk], index) =>
          new GPUVectorScalarMADD({
            id: `${this.id}-chunk-${index}`,
            input: inputChunk,
            addend: addendChunk,
            output: outputChunk,
            scale,
            gate
          }).getCommandNodes(graph)
      );
    }
    if (
      [input, addend, output].some(view => view.buffer.graph !== graph) ||
      scale.arena.graph !== (graph as unknown as GPUCommandGraph<unknown>)
    )
      throw new Error(`${this.id} resources must belong to target graph`);
    if (output.length === 0) return [];
    const arenaBuffer = scale.arena.buffer;
    const layout = getBoundedDispatchLayout(
      'GPUVectorScalarMADD',
      output.length,
      WORKGROUP_SIZE,
      graph.device.limits.maxComputeWorkgroupsPerDimension
    );
    // An in-place operand must read through the writable output binding, not bind it twice.
    const inputBindingName = input === output ? 'outputValues' : 'inputValues';
    const addendBindingName = addend === output ? 'outputValues' : 'addendValues';
    const source = `
const LENGTH: u32 = ${output.length}u;
const I: u32 = ${getViewElementOffset(input)}u;
const A: u32 = ${getViewElementOffset(addend)}u;
const O: u32 = ${getViewElementOffset(output)}u;

${input === output ? '' : '@group(0) @binding(0) var<storage, read> inputValues: array<f32>;'}
${addend === output ? '' : '@group(0) @binding(1) var<storage, read> addendValues: array<f32>;'}
@group(0) @binding(2) var<storage, read_write> outputValues: array<f32>;
${getGPUValueArenaWGSLBinding(0, 3)}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3u,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(layout, WORKGROUP_SIZE)}
  if (index >= LENGTH) {
    return;
  }

  let x = ${inputBindingName}[I + index];
  let y = ${addendBindingName}[A + index];
  outputValues[O + index] = ${getGPUScalarWGSLLoad(scale)} * x + y;
}
`;
    const nodes = [
      lowerDispatchCommand<Parameters>({
        type: 'compute',
        id: this.id,
        workload: {
          operation: 'GPUVectorScalarMADD',
          commandCount: 1,
          maximumWorkgroupCount: layout.x * layout.y * layout.z,
          maximumInvocationCount: layout.x * layout.y * layout.z * WORKGROUP_SIZE,
          readByteLength: input.length * 8 + 4,
          writeByteLength: output.length * 4
        },
        command: {
          op: 'dispatch',
          source,
          workgroups: [layout.x, layout.y, layout.z],
          bindings: [
            ...(input === output
              ? []
              : [
                  {name: 'inputValues', buffer: input, usage: 'storage-read' as const, location: 0}
                ]),
            ...(addend === output
              ? []
              : [
                  {
                    name: 'addendValues',
                    buffer: addend,
                    usage: 'storage-read' as const,
                    location: 1
                  }
                ]),
            {
              name: 'outputValues',
              buffer: output,
              usage: input === output || addend === output ? 'storage-read-write' : 'storage-write',
              location: 2
            },
            {name: 'gpuValues', buffer: arenaBuffer, usage: 'storage-read', location: 3}
          ]
        }
      })
    ];
    return gate ? gateGPUCommandNodes(graph, nodes, gate.active) : nodes;
  }
}
