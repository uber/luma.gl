// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {type GPUCommandGraphNode, createGPUComputeCommandNode} from './gpu-command-node';
import type {Binding, ComputeShaderLayout} from '@luma.gl/core';
import {Kernel} from '../execution/compute/kernel';
import {GPUCommandGraph, type GPUGraphDataView} from './gpu-command-graph';
import {getBoundedWorkgroupLayout, type GPUBoundedDispatchLayout} from './gpu-dispatch-utils';
import {
  getViewBinding,
  getViewElementOffset,
  validatePackedUint32View
} from './graph-data-view-utils';

const WORKGROUP_SIZE = 256;

export type GPUSegmentedScanMode = 'exclusive' | 'inclusive';

export type GPUSegmentedScanProps = {
  id?: string;
  /** Packed uint32 values. */
  input: GPUGraphDataView<'uint32'>;
  /** CSR-style offsets, one per segment plus a terminal offset. */
  segmentOffsets: GPUGraphDataView<'uint32'>;
  /** Caller-owned packed uint32 output with the same length as input. */
  output: GPUGraphDataView<'uint32'>;
  mode?: GPUSegmentedScanMode;
};

/** Performs an independent uint32 prefix sum inside every CSR-style segment. */
export class GPUSegmentedScan {
  readonly id: string;
  readonly input: GPUGraphDataView<'uint32'>;
  readonly segmentOffsets: GPUGraphDataView<'uint32'>;
  readonly output: GPUGraphDataView<'uint32'>;
  readonly mode: GPUSegmentedScanMode;

  constructor(props: GPUSegmentedScanProps) {
    this.id = props.id ?? 'gpu-segmented-scan';
    this.input = props.input;
    this.segmentOffsets = props.segmentOffsets;
    this.output = props.output;
    this.mode = props.mode ?? 'exclusive';
    validatePackedUint32View(this.input, `${this.id} input`);
    validatePackedUint32View(this.segmentOffsets, `${this.id} segmentOffsets`);
    validatePackedUint32View(this.output, `${this.id} output`);
    if (this.output.length !== this.input.length)
      throw new Error(`${this.id} output length must match input length`);
    if (this.segmentOffsets.length < 1)
      throw new Error(`${this.id} segmentOffsets must contain at least the terminal offset`);
    if (!['exclusive', 'inclusive'].includes(this.mode))
      throw new Error(`${this.id} mode must be exclusive or inclusive`);
    if (
      this.output.buffer === this.input.buffer ||
      this.output.buffer === this.segmentOffsets.buffer
    )
      throw new Error(`${this.id} output must use a separate buffer`);
  }

  getCommandNodes<Parameters>(
    graph: GPUCommandGraph<Parameters>
  ): readonly GPUCommandGraphNode<Parameters>[] {
    const nodes: GPUCommandGraphNode<Parameters>[] = [];
    for (const view of [this.input, this.segmentOffsets, this.output]) {
      if (view.buffer.graph !== graph)
        throw new Error(`${this.id} views must belong to target graph`);
    }
    const segmentCount = this.segmentOffsets.length - 1;
    if (segmentCount === 0 || this.input.length === 0) return nodes;
    const dispatch = getBoundedWorkgroupLayout(
      this.id,
      segmentCount,
      graph.device.limits.maxComputeWorkgroupsPerDimension
    );
    const workgroupCount = dispatch.x * dispatch.y * dispatch.z;
    const source = makeShaderSource(this, dispatch, segmentCount);
    const shaderLayout: ComputeShaderLayout = {
      bindings: [
        {name: 'inputValues', type: 'read-only-storage', group: 0, location: 0},
        {name: 'segmentOffsets', type: 'read-only-storage', group: 0, location: 1},
        {name: 'outputValues', type: 'storage', group: 0, location: 2}
      ]
    };
    nodes.push(
      createGPUComputeCommandNode<Parameters>({
        id: this.id,
        kernel: {
          entryPoint: 'main',
          workgroupSize: [WORKGROUP_SIZE, 1, 1],
          bindings: shaderLayout.bindings,
          source
        },
        workload: {
          operation: 'GPUSegmentedScan',
          commandCount: 1,
          maximumWorkgroupCount: workgroupCount,
          maximumInvocationCount: workgroupCount * WORKGROUP_SIZE,
          readByteLength: this.input.length * 4 + this.segmentOffsets.length * 4,
          writeByteLength: this.output.length * 4
        },
        resources: [
          {buffer: this.input, usage: 'storage-read'},
          {buffer: this.segmentOffsets, usage: 'storage-read'},
          {buffer: this.output, usage: 'storage-write'}
        ],
        compile: ({device}) => {
          const kernel = new Kernel(device, {
            id: this.id,
            source,
            shaderLayout
          });
          return {
            encode: ({computePass, getBuffer}) => {
              const bindings: Record<string, Binding> = {
                inputValues: getViewBinding(this.input, getBuffer),
                segmentOffsets: getViewBinding(this.segmentOffsets, getBuffer),
                outputValues: getViewBinding(this.output, getBuffer)
              };

              kernel.dispatch(computePass, {bindings, ...dispatch});
            },
            destroy: () => kernel.destroy()
          };
        }
      })
    );

    return nodes;
  }
}

function makeShaderSource(
  scan: GPUSegmentedScan,
  dispatch: GPUBoundedDispatchLayout,
  segmentCount: number
): string {
  return `const INPUT_OFFSET: u32 = ${getViewElementOffset(scan.input)}u;
const SEGMENT_OFFSET: u32 = ${getViewElementOffset(scan.segmentOffsets)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(scan.output)}u;
const INPUT_LENGTH: u32 = ${scan.input.length}u;
@group(0) @binding(0) var<storage, read> inputValues: array<u32>;
@group(0) @binding(1) var<storage, read> segmentOffsets: array<u32>;
@group(0) @binding(2) var<storage, read_write> outputValues: array<u32>;
var<workgroup> prefixes: array<u32, ${WORKGROUP_SIZE}>;
var<workgroup> segmentBounds: array<u32, 2>;


@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroup: vec3u,
  @builtin(local_invocation_index) lane: u32
) {
  let segment = (workgroup.z * ${dispatch.y}u + workgroup.y) * ${dispatch.x}u + workgroup.x;
  if (segment >= ${segmentCount}u) { return; }
  if (lane == 0u) {
    segmentBounds[0] = min(segmentOffsets[SEGMENT_OFFSET + segment], INPUT_LENGTH);
    segmentBounds[1] = min(segmentOffsets[SEGMENT_OFFSET + segment + 1u], INPUT_LENGTH);
  }
  let begin = workgroupUniformLoad(&segmentBounds[0]);
  let end = workgroupUniformLoad(&segmentBounds[1]);
  var carry = 0u;
  for (var tile = begin; tile < end;) {
    let tileLength = min(end - tile, ${WORKGROUP_SIZE}u);
    var value = 0u;
    if (lane < tileLength) {
      value = inputValues[INPUT_OFFSET + tile + lane];
    }
    prefixes[lane] = value;
    workgroupBarrier();

    for (var stride = 1u; stride < ${WORKGROUP_SIZE}u; stride *= 2u) {
      var previous = 0u;
      if (lane >= stride) { previous = prefixes[lane - stride]; }
      workgroupBarrier();
      prefixes[lane] += previous;
      workgroupBarrier();
    }

    if (lane < tileLength) {
      outputValues[OUTPUT_OFFSET + tile + lane] = carry + prefixes[lane]${scan.mode === 'exclusive' ? ' - value' : ''};
    }
    carry += prefixes[${WORKGROUP_SIZE - 1}u];
    workgroupBarrier();
    tile += tileLength;
  }
}`;
}
