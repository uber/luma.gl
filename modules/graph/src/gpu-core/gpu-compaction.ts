// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {setGPUComputeDispatchWorkgroups} from './gpu-command-dispatch-metadata';
import {type GPUCommandGraphNode, createGPUComputeCommandNode} from './gpu-command-node';
import {Kernel} from '../execution/compute/kernel';
import {GPUCommandGraph, GPUGraphVectorView, type GPUGraphDataView} from './gpu-command-graph';
import {
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource,
  type GPUBoundedDispatchLayout
} from './gpu-dispatch-utils';
import {getGPUScanCommandNodesWithDispatchLimit, GPUScan} from './gpu-scan';
import {
  createTransientVectorView,
  createTransientView,
  getViewBinding,
  getViewElementOffset,
  validatePackedUint32View
} from './graph-data-view-utils';
import {alignGraphVectorViews} from './graph-vector-view-utils';

const COMPACTION_WORKGROUP_SIZE = 256;

/** Packed uint32 graph data accepted by {@link GPUCompaction}. */
export type GPUCompactionInput = GPUGraphDataView<'uint32'> | GPUGraphVectorView<'uint32'>;

/** Properties for one graph-native stable compaction. */
export type GPUCompactionProps = {
  /** Prefix for generated graph node and transient resource IDs. */
  id?: string;
  /** Packed source values as one data view or an ordered vector. */
  input: GPUCompactionInput;
  /** Packed selection flags; zero rejects and any non-zero value accepts. */
  flags: GPUCompactionInput;
  /** Caller-owned destination with sufficient logical capacity. */
  output: GPUCompactionInput;
  /** Caller-owned view whose first row receives the accepted value count. */
  count: GPUGraphDataView<'uint32'>;
};

/**
 * Stable graph-composed compaction of `uint32` values selected by flags.
 *
 * An exclusive {@link GPUScan} converts flags to output offsets. A scatter pass then preserves
 * source order while writing accepted values and the final accepted count. Vector inputs are one
 * logical sequence whose selected values fill the existing output topology.
 */
export class GPUCompaction {
  /** Prefix for generated graph node and transient resource IDs. */
  readonly id: string;
  /** Packed source values or ordered source vector. */
  readonly input: GPUCompactionInput;
  /** Packed selection flags aligned to the same logical rows as the input. */
  readonly flags: GPUCompactionInput;
  /** Caller-owned compacted destination with enough logical capacity. */
  readonly output: GPUCompactionInput;
  /** Caller-owned accepted-count destination. */
  readonly count: GPUGraphDataView<'uint32'>;

  /**
   * Creates and validates a stable compaction description.
   *
   * @throws If views are not packed `uint32` data, input/flag lengths differ, or an output lacks
   * capacity.
   */
  constructor(props: GPUCompactionProps) {
    this.id = props.id ?? 'gpu-compaction';
    this.input = props.input;
    this.flags = props.flags;
    this.output = props.output;
    this.count = props.count;
    validateCompactionInput(this.input, `${this.id} input`);
    validateCompactionInput(this.flags, `${this.id} flags`);
    validateCompactionInput(this.output, `${this.id} output`);
    validatePackedUint32View(this.count, `${this.id} count`);
    if (this.flags.length !== this.input.length) {
      throw new Error(`${this.id} flags.length must equal input.length`);
    }
    if (this.output.length < this.input.length) {
      throw new Error(`${this.id} output must contain at least input.length rows`);
    }
    if (this.count.length < 1) {
      throw new Error(`${this.id} count must contain one uint32 row`);
    }
  }

  /**
   * Adds scan and scatter passes to the target graph.
   *
   * Empty input adds only a pass that writes a zero count. This method does not submit or read back
   * commands.
   */
  getCommandNodes<Parameters>(
    graph: GPUCommandGraph<Parameters>
  ): readonly GPUCommandGraphNode<Parameters>[] {
    const nodes: GPUCommandGraphNode<Parameters>[] = [];
    nodes.push(
      ...getGPUCompactionCommandNodesWithDispatchLimit(
        this,
        graph,
        graph.device.limits.maxComputeWorkgroupsPerDimension
      )
    );

    return nodes;
  }
}

/** Adds stable scan and scatter passes with an explicit dispatch limit. @internal */
export function getGPUCompactionCommandNodesWithDispatchLimit<Parameters>(
  compaction: GPUCompaction,
  graph: GPUCommandGraph<Parameters>,
  maxComputeWorkgroupsPerDimension: number
): readonly GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  for (const view of [
    ...getCompactionChunks(compaction.input),
    ...getCompactionChunks(compaction.flags),
    ...getCompactionChunks(compaction.output),
    compaction.count
  ]) {
    if (view.buffer.graph !== graph) {
      throw new Error(`${compaction.id} views must belong to the target graph`);
    }
  }

  if (compaction.input.length === 0) {
    nodes.push(...addClearCountPass(graph, compaction.id, compaction.count));
    return nodes;
  }

  const offsets =
    compaction.flags instanceof GPUGraphVectorView
      ? createTransientVectorView(graph, `${compaction.id}-offsets`, compaction.flags)
      : createTransientView(graph, `${compaction.id}-offsets`, 'uint32', compaction.flags.length);
  // Normalize nonzero flags before the prefix sum, matching the scatter's selection semantics.
  const normalized =
    compaction.flags instanceof GPUGraphVectorView
      ? createTransientVectorView(graph, `${compaction.id}-flags`, compaction.flags)
      : createTransientView(graph, `${compaction.id}-flags`, 'uint32', compaction.flags.length);
  for (const [index, input] of getCompactionChunks(compaction.flags).entries()) {
    if (!input.length) continue;
    const output = getCompactionChunks(normalized)[index];
    const dispatchLayout = getBoundedDispatchLayout(
      compaction.id,
      input.length,
      COMPACTION_WORKGROUP_SIZE,
      maxComputeWorkgroupsPerDimension
    );
    nodes.push(
      ...addCompactionPass(graph, {
        id: `${compaction.id}-normalize-${index}`,
        source: `
@group(0) @binding(0) var<storage, read> inputValues: array<u32>;
@group(0) @binding(1) var<storage, read_write> outputValues: array<u32>;
@compute @workgroup_size(${COMPACTION_WORKGROUP_SIZE}) fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, COMPACTION_WORKGROUP_SIZE)}
  if (index >= ${input.length}u) { return; }
  outputValues[${getViewElementOffset(output)}u + index] = min(inputValues[${getViewElementOffset(input)}u + index], 1u);
}`,
        resources: [
          {buffer: input, usage: 'storage-read'},
          {buffer: output, usage: 'storage-write'}
        ],
        bindings: {inputValues: input, outputValues: output},
        dispatchLayout
      })
    );
  }
  const scan = new GPUScan({
    id: `${compaction.id}-scan`,
    input: normalized,
    output: offsets
  });
  nodes.push(
    ...getGPUScanCommandNodesWithDispatchLimit(scan, graph, maxComputeWorkgroupsPerDimension)
  );
  nodes.push(
    ...addScatterPasses(
      graph,
      compaction.id,
      compaction.input,
      compaction.flags,
      offsets,
      compaction.output,
      compaction.count,
      maxComputeWorkgroupsPerDimension
    )
  );

  return nodes;
}

/** Writes the required zero count for an empty input. */
function addClearCountPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  count: GPUGraphDataView<'uint32'>
): readonly GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  const passId = `${id}-clear-count`;
  nodes.push(
    createGPUComputeCommandNode<Parameters>({
      id: passId,
      resources: [{buffer: count, usage: 'storage-write'}],
      compile: ({device}) => {
        const kernel = new Kernel(device, {
          id: passId,
          source: `const COUNT_OFFSET: u32 = ${getViewElementOffset(count)}u;
@group(0) @binding(0) var<storage, read_write> outputCount: array<u32>;
@compute @workgroup_size(1) fn main() { outputCount[COUNT_OFFSET] = 0u; }`,
          shaderLayout: {
            bindings: [{name: 'outputCount', type: 'storage', group: 0, location: 0}]
          }
        });
        return {
          encode: ({computePass, getBuffer}) => {
            kernel.dispatch(computePass, {
              bindings: {outputCount: getViewBinding(count, getBuffer)},
              x: 1
            });
          },
          destroy: () => kernel.destroy()
        };
      }
    })
  );

  return nodes.map(node => setGPUComputeDispatchWorkgroups(node, [1, 1, 1]));
}

/** Routes every non-empty input chunk through each non-empty logical output range. */
function addScatterPasses<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  input: GPUCompactionInput,
  flags: GPUCompactionInput,
  offsets: GPUCompactionInput,
  output: GPUCompactionInput,
  count: GPUGraphDataView<'uint32'>,
  maxComputeWorkgroupsPerDimension: number
): readonly GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  const sourceSpans = alignGraphVectorViews(graph, [input, flags, offsets]);
  const inputChunks = sourceSpans.map(span => span[0]);
  const flagChunks = sourceSpans.map(span => span[1]);
  const offsetChunks = sourceSpans.map(span => span[2]);
  const outputChunks = getCompactionChunks(output);
  const inputChunkIndices = inputChunks
    .map((chunk, chunkIndex) => (chunk.length > 0 ? chunkIndex : -1))
    .filter(chunkIndex => chunkIndex >= 0);
  const outputChunkIndices = outputChunks
    .map((chunk, chunkIndex) => (chunk.length > 0 ? chunkIndex : -1))
    .filter(chunkIndex => chunkIndex >= 0);
  const countInputChunkIndex = inputChunkIndices[inputChunkIndices.length - 1];
  const countOutputChunkIndex = outputChunkIndices[outputChunkIndices.length - 1];
  const isVector = sourceSpans.length > 1 || output instanceof GPUGraphVectorView;

  let outputStart = 0;
  for (let outputChunkIndex = 0; outputChunkIndex < outputChunks.length; outputChunkIndex++) {
    const outputChunk = outputChunks[outputChunkIndex];
    const outputEnd = outputStart + outputChunk.length;
    if (outputChunk.length > 0) {
      for (const inputChunkIndex of inputChunkIndices) {
        const writesCount =
          inputChunkIndex === countInputChunkIndex && outputChunkIndex === countOutputChunkIndex;
        nodes.push(
          ...addScatterPass(graph, {
            id: isVector
              ? `${id}-scatter-input-${inputChunkIndex}-output-${outputChunkIndex}`
              : `${id}-scatter`,
            input: inputChunks[inputChunkIndex],
            flags: flagChunks[inputChunkIndex],
            offsets: offsetChunks[inputChunkIndex],
            output: outputChunk,
            outputStart,
            outputEnd,
            count: writesCount ? count : undefined,
            dispatchLayout: getBoundedDispatchLayout(
              'GPUCompaction',
              inputChunks[inputChunkIndex].length,
              COMPACTION_WORKGROUP_SIZE,
              maxComputeWorkgroupsPerDimension
            )
          })
        );
      }
    }
    outputStart = outputEnd;
  }

  return nodes;
}

/** Scatters one input chunk into one logical output range and optionally writes the total count. */
function addScatterPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    input: GPUGraphDataView<'uint32'>;
    flags: GPUGraphDataView<'uint32'>;
    offsets: GPUGraphDataView<'uint32'>;
    output: GPUGraphDataView<'uint32'>;
    outputStart: number;
    outputEnd: number;
    count?: GPUGraphDataView<'uint32'>;
    dispatchLayout: GPUBoundedDispatchLayout;
  }
): readonly GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  const countBinding = props.count
    ? '@group(0) @binding(4) var<storage, read_write> outputCount: array<u32>;'
    : '';
  const countWrite = props.count
    ? `if (index == ELEMENT_COUNT - 1u) {
    outputCount[COUNT_OFFSET] = outputIndex + flag;
  }`
    : '';
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.input.length}u;
const INPUT_OFFSET: u32 = ${getViewElementOffset(props.input)}u;
const FLAGS_OFFSET: u32 = ${getViewElementOffset(props.flags)}u;
const OFFSETS_OFFSET: u32 = ${getViewElementOffset(props.offsets)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.output)}u;
const OUTPUT_START: u32 = ${props.outputStart}u;
const OUTPUT_END: u32 = ${props.outputEnd}u;
${props.count ? `const COUNT_OFFSET: u32 = ${getViewElementOffset(props.count)}u;` : ''}
@group(0) @binding(0) var<storage, read> inputValues: array<u32>;
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read> offsets: array<u32>;
@group(0) @binding(3) var<storage, read_write> outputValues: array<u32>;
${countBinding}

@compute @workgroup_size(${COMPACTION_WORKGROUP_SIZE}) fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(props.dispatchLayout, COMPACTION_WORKGROUP_SIZE)}
  if (index >= ELEMENT_COUNT) { return; }
  let flag = min(flags[FLAGS_OFFSET + index], 1u);
  let outputIndex = offsets[OFFSETS_OFFSET + index];
  if (flag != 0u && outputIndex >= OUTPUT_START && outputIndex < OUTPUT_END) {
    outputValues[OUTPUT_OFFSET + outputIndex - OUTPUT_START] = inputValues[INPUT_OFFSET + index];
  }
  ${countWrite}
}`;
  nodes.push(
    ...addCompactionPass(graph, {
      id: props.id,
      source,
      resources: [
        {buffer: props.input, usage: 'storage-read'},
        {buffer: props.flags, usage: 'storage-read'},
        {buffer: props.offsets, usage: 'storage-read'},
        {buffer: props.output, usage: 'storage-write'},
        ...(props.count ? [{buffer: props.count, usage: 'storage-write'} as const] : [])
      ],
      bindings: {
        inputValues: props.input,
        flags: props.flags,
        offsets: props.offsets,
        outputValues: props.output,
        ...(props.count ? {outputCount: props.count} : {})
      },
      dispatchLayout: props.dispatchLayout
    })
  );

  return nodes;
}

/** Adds a storage-only computation pass used by compaction kernels. */
function addCompactionPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    source: string;
    resources: Array<{
      buffer: GPUGraphDataView;
      usage: 'storage-read' | 'storage-write' | 'storage-read-write';
    }>;
    bindings: Record<string, GPUGraphDataView>;
    dispatchLayout: GPUBoundedDispatchLayout;
  }
): readonly GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  nodes.push(
    createGPUComputeCommandNode<Parameters>({
      id: props.id,
      workload: {
        operation: 'GPUCompaction',
        commandCount: 1,
        maximumWorkgroupCount:
          props.dispatchLayout.x * props.dispatchLayout.y * props.dispatchLayout.z,
        maximumInvocationCount:
          props.dispatchLayout.x *
          props.dispatchLayout.y *
          props.dispatchLayout.z *
          COMPACTION_WORKGROUP_SIZE,
        readByteLength: props.resources.reduce(
          (total, resource) =>
            total +
            (resource.usage === 'storage-read' || resource.usage === 'storage-read-write'
              ? resource.buffer.length * resource.buffer.rowByteLength
              : 0),
          0
        ),
        writeByteLength: props.resources.reduce(
          (total, resource) =>
            total +
            (resource.usage === 'storage-write' || resource.usage === 'storage-read-write'
              ? resource.buffer.length * resource.buffer.rowByteLength
              : 0),
          0
        )
      },
      resources: props.resources,
      compile: ({device}) => {
        const kernel = new Kernel(device, {
          id: props.id,
          source: props.source,
          shaderLayout: {
            bindings: Object.keys(props.bindings).map((name, location) => ({
              name,
              type: 'storage' as const,
              group: 0,
              location
            }))
          }
        });
        return {
          encode: ({computePass, getBuffer}) => {
            const bindings: Record<string, ReturnType<typeof getViewBinding>> = {};
            for (const [name, view] of Object.entries(props.bindings)) {
              bindings[name] = getViewBinding(view, getBuffer);
            }

            kernel.dispatch(computePass, {
              bindings,
              x: props.dispatchLayout.x,
              y: props.dispatchLayout.y,
              z: props.dispatchLayout.z
            });
          },
          destroy: () => kernel.destroy()
        };
      }
    })
  );

  return nodes.map(node =>
    setGPUComputeDispatchWorkgroups(node, [
      props.dispatchLayout.x,
      props.dispatchLayout.y,
      props.dispatchLayout.z
    ])
  );
}

/** Normalizes one compaction input or vector into its ordered atomic chunks. */
function getCompactionChunks(input: GPUCompactionInput): readonly GPUGraphDataView<'uint32'>[] {
  return input instanceof GPUGraphVectorView ? input.data : [input];
}

/** Validates every atomic chunk accepted by a compaction input. */
function validateCompactionInput(input: GPUCompactionInput, name: string): void {
  for (const chunk of getCompactionChunks(input)) {
    validatePackedUint32View(chunk, name);
  }
}
