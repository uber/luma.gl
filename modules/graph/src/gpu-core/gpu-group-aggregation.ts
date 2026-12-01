// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {alignGraphVectorViews} from './graph-vector-view-utils';

import {setGPUComputeDispatchWorkgroups} from './gpu-command-dispatch-metadata';
import {type GPUCommandGraphNode, createGPUComputeCommandNode} from './gpu-command-node';
import {type Binding} from '@luma.gl/core';
import {Kernel} from '../execution/compute/kernel';
import {
  GPUCommandGraph,
  GPUGraphVectorView,
  type GPUGraphBufferUse,
  type GPUGraphDataView
} from './gpu-command-graph';
import {
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource,
  type GPUBoundedDispatchLayout
} from './gpu-dispatch-utils';
import {
  createTransientView,
  getViewBinding,
  getViewElementOffset,
  validatePackedView,
  validatePackedUint32View
} from './graph-data-view-utils';
import {
  getGPUShaderSubgroupStrategy,
  getSubgroupBallotHelpersWGSL,
  getSubgroupCoalescedAtomicAddWGSL
} from './gpu-subgroup-utils';

const GROUP_AGGREGATION_WORKGROUP_SIZE = 256;
const MAXIMUM_LOCAL_GROUP_COUNT = 256;
const MAXIMUM_SUBGROUP_COALESCED_GROUP_COUNT = 16;
const UINT32_BYTE_LENGTH = Uint32Array.BYTES_PER_ELEMENT;
/** Rows loaded, sorted, and reduced together by one floating-point sum workgroup iteration. */
const SUM_TILE_ROW_COUNT = GROUP_AGGREGATION_WORKGROUP_SIZE;
/** Smallest number of row tiles reduced by one floating-point sum workgroup. */
const MINIMUM_SUM_TILES_PER_WORKGROUP = 16;
/** Target number of partials per group statistic before row ranges grow or columns are reused. */
const TARGET_SUM_PARTIAL_COUNT = 1 << 20;
/** Largest row-block tile count whose row count stays representable as a WGSL `u32`. */
const MAXIMUM_SUM_TILES_PER_WORKGROUP = Math.floor(0xffffffff / GROUP_AGGREGATION_WORKGROUP_SIZE);
/** WebGPU's guaranteed `maxComputeWorkgroupStorageSize`, used when a device reports no limit. */
const MINIMUM_WORKGROUP_STORAGE_BYTE_LENGTH = 16384;
/** Workgroup bytes used by the sort keys, staged values, and scan values and counts of one tile. */
const SUM_TILE_WORKGROUP_BYTE_LENGTH = 4 * SUM_TILE_ROW_COUNT * UINT32_BYTE_LENGTH;
/** Largest workgroup-memory group accumulator, small enough to keep several workgroups resident. */
const MAXIMUM_WORKGROUP_ACCUMULATOR_BYTE_LENGTH = 8192;
/** Sort keys reserve 8 low bits for the tile lane. */
const MAXIMUM_SUM_GROUP_COUNT = 0xffffff;

type GPUGroupAggregationDispatchLayout = GPUBoundedDispatchLayout;
type GPUGroupOrderedOperation = 'min' | 'max';
type GPUGroupSumOperation = 'sum' | 'mean';

/** One scalar group-key chunk or an ordered vector of scalar group-key chunks. */
export type GPUGroupAggregationKeys = GPUGraphDataView<'uint32'> | GPUGraphVectorView<'uint32'>;

/** Optional nonzero/zero row selection with the same logical length as the group keys. */
export type GPUGroupAggregationMask = GPUGraphDataView<'uint32'> | GPUGraphVectorView<'uint32'>;

/** Optional floating-point contributions with the same logical length as the group keys. */
export type GPUGroupAggregationValues = GPUGraphDataView<'float32'> | GPUGraphVectorView<'float32'>;

/** Statistic computed by {@link GPUGroupAggregation}. */
export type GPUGroupAggregationOperation = 'count' | 'sum' | 'min' | 'max' | 'mean';

type GPUGroupAggregationBaseProps = {
  /** Prefix for generated graph node IDs. */
  id?: string;
  /** Dense unsigned group keys. Keys outside the output range are ignored. */
  keys: GPUGroupAggregationKeys;
  /** Optional nonzero/zero selection with the same logical length as `keys`; chunk boundaries may differ. */
  mask?: GPUGroupAggregationMask;
  /** Upper bound on mean count scratch, in bytes. Partitions the output key domain. */
  maxMeanScratchBytes?: number;
  /** Combined byte limit for deterministic SUM and AVG partial buffers. */
  maxReductionScratchBytes?: number;
};

/** Properties for graph-native dense group aggregation. */
export type GPUGroupAggregationProps = GPUGroupAggregationBaseProps &
  (
    | {
        /** Caller-owned counts. Its length defines the valid group-key range. */
        output: GPUGraphDataView<'uint32'>;
        /** Row count is the default operation and does not consume values. */
        operation?: 'count';
        values?: never;
      }
    | {
        /** One finite floating-point contribution per key with equal logical length. */
        values: GPUGroupAggregationValues;
        /** Caller-owned floating-point group statistics. */
        output: GPUGraphDataView<'float32'>;
        /** Floating-point statistic to compute. */
        operation: Exclude<GPUGroupAggregationOperation, 'count'>;
      }
  );

/**
 * Aggregates dense unsigned group keys, optionally restricted by a GPU-resident row selection.
 *
 * Inputs may be packed or interleaved scalar columns. Output is cleared on every encoding. Group
 * keys in `[0, output.length)` identify output rows;
 * larger keys are ignored. Nonzero mask values include a row. Count uses unsigned atomics, and
 * minimum and maximum use ordered float bits. Vector inputs retain their source chunk boundaries
 * without packing.
 *
 * Sum and mean use a deterministic two-pass reduction without float atomics. Each workgroup reduces
 * a fixed row range into one column of per-group partials in graph-owned scratch, by sorting each
 * 256-row tile by group and running a fixed-shape segmented scan. A second pass sums each group's
 * partials in a fixed order. The same inputs, chunking, and device give bitwise-identical results
 * on every run. Additions are ordinary `float32` additions, so cancellation can lose small terms.
 */
export class GPUGroupAggregation {
  /** Prefix for generated graph node IDs. */
  readonly id: string;
  /** Packed group keys or ordered group-key vector. */
  readonly keys: GPUGroupAggregationKeys;
  /** Optional packed values with the same logical length as keys. */
  readonly values?: GPUGroupAggregationValues;
  /** Caller-owned dense group result. */
  readonly output: GPUGraphDataView<'uint32'> | GPUGraphDataView<'float32'>;
  /** Optional source-aligned row selection. */
  readonly mask?: GPUGroupAggregationMask;
  /** Group statistic computed by this aggregation. */
  readonly operation: GPUGroupAggregationOperation;
  /** Maximum number of groups using one shared count scratch buffer. */
  readonly meanPartitionSize: number;
  private readonly maxMeanScratchBytes?: number;
  private readonly maxReductionScratchBytes?: number;

  /** Creates and validates a dense group-aggregation description. */
  constructor(props: GPUGroupAggregationProps) {
    this.id = props.id ?? 'gpu-group-aggregation';
    this.keys = props.keys;
    this.values = props.values;
    this.output = props.output;
    this.mask = props.mask;
    this.operation = props.operation ?? 'count';
    const budget = props.maxMeanScratchBytes;
    this.maxMeanScratchBytes = budget;
    this.maxReductionScratchBytes = props.maxReductionScratchBytes;
    if (
      this.maxReductionScratchBytes !== undefined &&
      (!Number.isSafeInteger(this.maxReductionScratchBytes) || this.maxReductionScratchBytes < 4)
    ) {
      throw new Error(`${this.id} reduction scratch budget requires at least four bytes`);
    }
    if (budget !== undefined && (!Number.isSafeInteger(budget) || budget < 4)) {
      throw new Error(`${this.id} mean scratch budget requires at least four bytes`);
    }
    this.meanPartitionSize = Math.min(this.output.length, Math.floor((budget ?? Infinity) / 4));

    for (const [chunkIndex, chunk] of getGroupChunks(this.keys).entries()) {
      validateScalarInputView(chunk, 'uint32', `${this.id} keys chunk ${chunkIndex}`);
    }
    if (this.output.length === 0) {
      throw new Error(`${this.id} output must contain at least one group`);
    }
    if (!['count', 'sum', 'min', 'max', 'mean'].includes(this.operation)) {
      throw new Error(`${this.id} operation must be count, sum, min, max, or mean`);
    }
    if (this.operation === 'count') {
      validatePackedUint32View(this.output, `${this.id} count output`);
      if (this.values) {
        throw new Error(`${this.id} count operation must not provide values`);
      }
    } else {
      validatePackedView(this.output, ['float32'], `${this.id} statistic output`);
      if (!this.values) {
        throw new Error(`${this.id} ${this.operation} operation requires values`);
      }
      for (const [chunkIndex, chunk] of getValueChunks(this.values).entries()) {
        validateScalarInputView(chunk, 'float32', `${this.id} values chunk ${chunkIndex}`);
      }
      validateMatchingInputs(this.keys, this.values, `${this.id} keys and values`);
      if (this.operation === 'mean' && this.keys.length > 0xffffffff) {
        throw new Error(`${this.id} mean input length must fit in uint32 group counts`);
      }
    }
    if (getGroupChunks(this.keys).some(chunk => chunk.buffer === this.output.buffer)) {
      throw new Error(`${this.id} keys and output must use separate buffers`);
    }
    if (
      this.values &&
      getValueChunks(this.values).some(chunk => chunk.buffer === this.output.buffer)
    ) {
      throw new Error(`${this.id} values and output must use separate buffers`);
    }
    if (this.mask) {
      for (const [chunkIndex, chunk] of getGroupChunks(this.mask).entries()) {
        validateScalarInputView(chunk, 'uint32', `${this.id} mask chunk ${chunkIndex}`);
        if (chunk.buffer === this.output.buffer) {
          throw new Error(`${this.id} mask and output must use separate buffers`);
        }
      }
      validateMatchingInputs(this.keys, this.mask, `${this.id} keys and mask`);
    }
  }

  /**
   * Adds initialization, one accumulation pass per non-empty source chunk, and any required
   * finalization.
   *
   * This method declares work only and does not submit or read back commands.
   */
  getCommandNodes<Parameters>(
    graph: GPUCommandGraph<Parameters>
  ): readonly GPUCommandGraphNode<Parameters>[] {
    const nodes: GPUCommandGraphNode<Parameters>[] = [];
    let keyChunks = getGroupChunks(this.keys);
    let maskChunks = this.mask ? getGroupChunks(this.mask) : undefined;
    let valueChunks = this.values ? getValueChunks(this.values) : undefined;
    if (
      keyChunks.some(chunk => chunk.buffer.graph !== graph) ||
      maskChunks?.some(chunk => chunk.buffer.graph !== graph) ||
      valueChunks?.some(chunk => chunk.buffer.graph !== graph) ||
      this.output.buffer.graph !== graph
    ) {
      throw new Error(`${this.id} views must belong to the target graph`);
    }
    if (this.values) {
      const spans = alignGraphVectorViews(graph, [this.keys, this.values, this.mask ?? this.keys]);
      keyChunks = spans.map(([keys]) => keys);
      valueChunks = spans.map(([, values]) => values);
      maskChunks = this.mask ? spans.map(([, , mask]) => mask) : undefined;
    } else if (this.mask) {
      const spans = alignGraphVectorViews(graph, [this.keys, this.mask]);
      keyChunks = spans.map(([keys]) => keys);
      maskChunks = spans.map(([, mask]) => mask);
    }

    if (this.operation === 'count') {
      const output = this.output as GPUGraphDataView<'uint32'>;
      nodes.push(...addClearGroupsPass(graph, this.id, output));
      const accumulationPath = output.length <= MAXIMUM_LOCAL_GROUP_COUNT ? 'local' : 'global';
      for (let chunkIndex = 0; chunkIndex < keyChunks.length; chunkIndex++) {
        const keys = keyChunks[chunkIndex];
        if (keys.length === 0) continue;
        nodes.push(
          ...addGroupCountPass(graph, {
            id:
              this.keys instanceof GPUGraphVectorView || keyChunks.length > 1
                ? `${this.id}-chunk-${chunkIndex}-${accumulationPath}`
                : `${this.id}-${accumulationPath}`,
            keys,
            output,
            mask: maskChunks?.[chunkIndex],
            dispatchLayout: getGPUGroupAggregationDispatchLayout(
              keys.length,
              graph.device.limits.maxComputeWorkgroupsPerDimension
            )
          })
        );
      }
      return nodes;
    }

    const output = this.output as GPUGraphDataView<'float32'>;
    const operation = this.operation;
    if (operation === 'sum' || operation === 'mean') {
      nodes.push(
        ...addGroupSumNodes(graph, {
          id: this.id,
          vectorInput: this.keys instanceof GPUGraphVectorView || keyChunks.length > 1,
          keyChunks,
          valueChunks: valueChunks!,
          maskChunks,
          output,
          operation,
          maxMeanScratchBytes: this.maxMeanScratchBytes,
          maxReductionScratchBytes: this.maxReductionScratchBytes,
          partitionSize: operation === 'mean' ? this.meanPartitionSize : output.length
        })
      );
      return nodes;
    }

    nodes.push(...addInitializeGroupStatisticsPass(graph, this.id, output, operation));
    for (let chunkIndex = 0; chunkIndex < keyChunks.length; chunkIndex++) {
      const keys = keyChunks[chunkIndex];
      if (keys.length === 0) continue;
      nodes.push(
        ...addGroupStatisticPass(graph, {
          id:
            this.keys instanceof GPUGraphVectorView || keyChunks.length > 1
              ? `${this.id}-chunk-${chunkIndex}`
              : this.id,
          keys,
          values: valueChunks![chunkIndex],
          mask: maskChunks?.[chunkIndex],
          output,
          operation,
          dispatchLayout: getGPUGroupAggregationDispatchLayout(
            keys.length,
            graph.device.limits.maxComputeWorkgroupsPerDimension
          )
        })
      );
    }
    nodes.push(...addFinalizeGroupStatisticsPass(graph, this.id, output, operation));

    return nodes;
  }
}

function validateScalarInputView(
  view: GPUGraphDataView,
  format: 'uint32' | 'float32',
  name: string
): void {
  if (
    view.format !== format ||
    view.rowByteLength !== UINT32_BYTE_LENGTH ||
    view.byteStride < UINT32_BYTE_LENGTH ||
    view.byteStride % UINT32_BYTE_LENGTH !== 0 ||
    view.byteOffset % UINT32_BYTE_LENGTH !== 0
  ) {
    throw new Error(`${name} must be a uint32-aligned scalar ${format} GPU data view`);
  }
}

function getScalarStride(view: GPUGraphDataView): number {
  return view.byteStride / UINT32_BYTE_LENGTH;
}

/** Returns one atomic view or the original ordered vector chunks. */
function getGroupChunks(
  input: GPUGroupAggregationKeys | GPUGroupAggregationMask
): readonly GPUGraphDataView<'uint32'>[] {
  return input instanceof GPUGraphVectorView ? input.data : [input];
}

/** Returns one atomic value view or the original ordered value chunks. */
function getValueChunks(input: GPUGroupAggregationValues): readonly GPUGraphDataView<'float32'>[] {
  return input instanceof GPUGraphVectorView ? input.data : [input];
}

/** Validates row correspondence independently of physical chunk boundaries. */
function validateMatchingInputs(
  keys: GPUGroupAggregationKeys,
  paired: GPUGroupAggregationMask | GPUGroupAggregationValues,
  label: string
): void {
  if (keys.length !== paired.length) {
    throw new Error(`${label} lengths must match`);
  }
}

/** Clears every group count before accumulation for the current graph encoding. */
function addClearGroupsPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  output: GPUGraphDataView<'uint32'>
): readonly GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  const dispatchLayout = getGPUGroupAggregationDispatchLayout(
    output.length,
    graph.device.limits.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
const GROUP_COUNT: u32 = ${output.length}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(output)}u;
@group(0) @binding(0) var<storage, read_write> outputCounts: array<atomic<u32>>;

@compute @workgroup_size(${GROUP_AGGREGATION_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, GROUP_AGGREGATION_WORKGROUP_SIZE)}
  if (index < GROUP_COUNT) {
    atomicStore(&outputCounts[OUTPUT_OFFSET + index], 0u);
  }
}`;
  nodes.push(
    ...addKernelPass(graph, {
      id: `${id}-clear`,
      source,
      resources: [{buffer: output, usage: 'storage-write'}],
      bindings: {outputCounts: output},
      dispatchSize: dispatchLayout
    })
  );

  return nodes;
}

/** Counts one packed key chunk using local or global atomics. */
function addGroupCountPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    keys: GPUGraphDataView<'uint32'>;
    output: GPUGraphDataView<'uint32'>;
    mask?: GPUGraphDataView<'uint32'>;
    dispatchLayout: GPUGroupAggregationDispatchLayout;
  }
): readonly GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  const local = props.output.length <= MAXIMUM_LOCAL_GROUP_COUNT;
  const useSubgroups =
    local &&
    props.output.length <= MAXIMUM_SUBGROUP_COALESCED_GROUP_COUNT &&
    getGPUShaderSubgroupStrategy(graph.device) === 'subgroups';
  const maskBinding = props.mask
    ? '@group(0) @binding(1) var<storage, read> selectionMask: array<u32>;'
    : '';
  const outputBinding = props.mask ? 2 : 1;
  const maskCondition = props.mask
    ? `selectionMask[${getViewElementOffset(props.mask)}u + index * ${getScalarStride(props.mask)}u] != 0u`
    : 'true';
  const localAccumulation = useSubgroups
    ? getSubgroupCoalescedAtomicAddWGSL(
        'accepted',
        'groupIndex',
        'localCounts',
        props.output.length
      )
    : '  if (accepted) { atomicAdd(&localCounts[groupIndex], 1u); }';
  const accumulation = local
    ? `${localAccumulation}
  workgroupBarrier();
  if (lane < GROUP_COUNT) {
    atomicAdd(&outputCounts[OUTPUT_OFFSET + lane], atomicLoad(&localCounts[lane]));
  }`
    : 'if (accepted) { atomicAdd(&outputCounts[OUTPUT_OFFSET + groupIndex], 1u); }';
  const source = /* wgsl */ `
${useSubgroups ? 'enable subgroups;' : ''}
const ELEMENT_COUNT: u32 = ${props.keys.length}u;
const GROUP_COUNT: u32 = ${props.output.length}u;
const KEYS_OFFSET: u32 = ${getViewElementOffset(props.keys)}u;
const KEYS_STRIDE: u32 = ${getScalarStride(props.keys)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.output)}u;
@group(0) @binding(0) var<storage, read> groupKeys: array<u32>;
${maskBinding}
@group(0) @binding(${outputBinding}) var<storage, read_write> outputCounts: array<atomic<u32>>;
${local ? `var<workgroup> localCounts: array<atomic<u32>, ${props.output.length}>;` : ''}
${useSubgroups ? getSubgroupBallotHelpersWGSL() : ''}

@compute @workgroup_size(${GROUP_AGGREGATION_WORKGROUP_SIZE}) fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_id) localId: vec3<u32>${useSubgroups ? ',\n  @builtin(subgroup_invocation_id) subgroupInvocationId: u32' : ''}
) {
  let workgroupIndex = (workgroupId.z * ${props.dispatchLayout.y}u + workgroupId.y) * ${props.dispatchLayout.x}u + workgroupId.x;
  let index = workgroupIndex * ${GROUP_AGGREGATION_WORKGROUP_SIZE}u + localId.x;
  let lane = localId.x;
  ${local ? 'if (lane < GROUP_COUNT) { atomicStore(&localCounts[lane], 0u); }\n  workgroupBarrier();' : ''}
  var accepted = false;
  var groupIndex = 0u;
  if (index < ELEMENT_COUNT && ${maskCondition}) {
    groupIndex = groupKeys[KEYS_OFFSET + index * KEYS_STRIDE];
    accepted = groupIndex < GROUP_COUNT;
  }
  ${accumulation}
}`;
  const resources: GPUGraphBufferUse[] = [
    {buffer: props.keys, usage: 'storage-read'},
    ...(props.mask ? ([{buffer: props.mask, usage: 'storage-read'}] as GPUGraphBufferUse[]) : []),
    {buffer: props.output, usage: 'storage-read-write'}
  ];
  nodes.push(
    ...addKernelPass(graph, {
      id: props.id,
      source,
      resources,
      bindings: {
        groupKeys: props.keys,
        ...(props.mask ? {selectionMask: props.mask} : {}),
        outputCounts: props.output
      },
      dispatchSize: props.dispatchLayout
    })
  );

  return nodes;
}

/** Initializes every ordered minimum or maximum group result. */
function addInitializeGroupStatisticsPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  output: GPUGraphDataView<'float32'>,
  operation: GPUGroupOrderedOperation
): readonly GPUCommandGraphNode<Parameters>[] {
  const dispatchLayout = getGPUGroupAggregationDispatchLayout(
    output.length,
    graph.device.limits.maxComputeWorkgroupsPerDimension
  );
  const initialBits = operation === 'min' ? '0xffffffffu' : '0u';
  const source = /* wgsl */ `
const GROUP_COUNT: u32 = ${output.length}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(output)}u;
@group(0) @binding(0) var<storage, read_write> outputValues: array<atomic<u32>>;
@compute @workgroup_size(${GROUP_AGGREGATION_WORKGROUP_SIZE}) fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, GROUP_AGGREGATION_WORKGROUP_SIZE)}
  if (index < GROUP_COUNT) {
    atomicStore(&outputValues[OUTPUT_OFFSET + index], ${initialBits});
  }
}`;
  return addKernelPass(graph, {
    id: `${id}-initialize`,
    source,
    resources: [{buffer: output, usage: 'storage-write'}],
    bindings: {outputValues: output},
    dispatchSize: dispatchLayout
  });
}

/** Accumulates one aligned minimum or maximum chunk with direct ordered-bit atomics. */
function addGroupStatisticPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    keys: GPUGraphDataView<'uint32'>;
    values: GPUGraphDataView<'float32'>;
    mask?: GPUGraphDataView<'uint32'>;
    output: GPUGraphDataView<'float32'>;
    operation: GPUGroupOrderedOperation;
    dispatchLayout: GPUGroupAggregationDispatchLayout;
  }
): readonly GPUCommandGraphNode<Parameters>[] {
  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  const useSubgroups =
    props.output.length <= MAXIMUM_SUBGROUP_COALESCED_GROUP_COUNT &&
    getGPUShaderSubgroupStrategy(graph.device) === 'subgroups';
  const maskBinding = props.mask
    ? '@group(0) @binding(2) var<storage, read> selectionMask: array<u32>;'
    : '';
  const outputBinding = props.mask ? 3 : 2;
  const maskCondition = props.mask
    ? `selectionMask[${getViewElementOffset(props.mask)}u + index * ${getScalarStride(props.mask)}u] != 0u`
    : 'true';
  const accumulation = useSubgroups
    ? getSubgroupStatisticAggregationWGSL(props.operation, props.output.length)
    : `  if (accepted) {
    ${getOrderedAggregationCall(props.operation, 'groupIndex')}
  }`;
  const source = /* wgsl */ `
${useSubgroups ? 'enable subgroups;' : ''}
const ELEMENT_COUNT: u32 = ${props.keys.length}u;
const GROUP_COUNT: u32 = ${props.output.length}u;
const KEYS_OFFSET: u32 = ${getViewElementOffset(props.keys)}u;
const VALUES_OFFSET: u32 = ${getViewElementOffset(props.values)}u;
const KEYS_STRIDE: u32 = ${getScalarStride(props.keys)}u;
const VALUES_STRIDE: u32 = ${getScalarStride(props.values)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.output)}u;
@group(0) @binding(0) var<storage, read> groupKeys: array<u32>;
@group(0) @binding(1) var<storage, read> inputValues: array<f32>;
${maskBinding}
@group(0) @binding(${outputBinding}) var<storage, read_write> outputValues: array<atomic<u32>>;

${ORDERED_FLOAT_ENCODE_WGSL}
${useSubgroups ? getSubgroupBallotHelpersWGSL() : ''}

@compute @workgroup_size(${GROUP_AGGREGATION_WORKGROUP_SIZE}) fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_id) localId: vec3<u32>${useSubgroups ? ',\n  @builtin(subgroup_invocation_id) subgroupInvocationId: u32' : ''}
) {
  let workgroupIndex = (workgroupId.z * ${props.dispatchLayout.y}u + workgroupId.y) * ${props.dispatchLayout.x}u + workgroupId.x;
  let index = workgroupIndex * ${GROUP_AGGREGATION_WORKGROUP_SIZE}u + localId.x;
  var accepted = false;
  var groupIndex = 0u;
  var value = 0.0;
  if (index < ELEMENT_COUNT && ${maskCondition}) {
    groupIndex = groupKeys[KEYS_OFFSET + index * KEYS_STRIDE];
    value = inputValues[VALUES_OFFSET + index * VALUES_STRIDE];
    let finiteValue = value == value && abs(value) <= 3.402823466e+38;
    accepted = groupIndex < GROUP_COUNT && finiteValue;
  }
${accumulation}
}`;
  const resources: GPUGraphBufferUse[] = [
    {buffer: props.keys, usage: 'storage-read'},
    {buffer: props.values, usage: 'storage-read'},
    ...(props.mask ? ([{buffer: props.mask, usage: 'storage-read'}] as GPUGraphBufferUse[]) : []),
    {buffer: props.output, usage: 'storage-read-write'}
  ];
  nodes.push(
    ...addKernelPass(graph, {
      id: `${props.id}-${props.operation}`,
      source,
      resources,
      bindings: {
        groupKeys: props.keys,
        inputValues: props.values,
        ...(props.mask ? {selectionMask: props.mask} : {}),
        outputValues: props.output
      },
      dispatchSize: props.dispatchLayout
    })
  );

  return nodes;
}

/** Converts ordered minimum or maximum identities into empty-group NaNs and decodes values. */
function addFinalizeGroupStatisticsPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  output: GPUGraphDataView<'float32'>,
  operation: GPUGroupOrderedOperation
): readonly GPUCommandGraphNode<Parameters>[] {
  const dispatchLayout = getGPUGroupAggregationDispatchLayout(
    output.length,
    graph.device.limits.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
const GROUP_COUNT: u32 = ${output.length}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(output)}u;
@group(0) @binding(0) var<storage, read_write> outputValues: array<u32>;
fn decodeOrderedFloat(value: u32) -> f32 {
  let bits = select(~value, value ^ 0x80000000u, (value & 0x80000000u) != 0u);
  return bitcast<f32>(bits);
}
@compute @workgroup_size(${GROUP_AGGREGATION_WORKGROUP_SIZE}) fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, GROUP_AGGREGATION_WORKGROUP_SIZE)}
  if (index < GROUP_COUNT) {
    let orderedValue = outputValues[OUTPUT_OFFSET + index];
    if (orderedValue == ${operation === 'min' ? '0xffffffffu' : '0u'}) {
      outputValues[OUTPUT_OFFSET + index] = 0x7fc00000u;
    } else {
      outputValues[OUTPUT_OFFSET + index] = bitcast<u32>(decodeOrderedFloat(orderedValue));
    }
  }
}`;
  return addKernelPass(graph, {
    id: `${id}-finalize`,
    source,
    resources: [{buffer: output, usage: 'storage-read-write'}],
    bindings: {outputValues: output},
    dispatchSize: dispatchLayout
  });
}

const ORDERED_FLOAT_ENCODE_WGSL = /* wgsl */ `fn encodeOrderedFloat(value: f32) -> u32 {
  let bits = bitcast<u32>(value);
  return select(bits ^ 0x80000000u, ~bits, (bits & 0x80000000u) != 0u);
}`;

/** Returns the WGSL statement that contributes one accepted ordered minimum or maximum value. */
function getOrderedAggregationCall(
  operation: GPUGroupOrderedOperation,
  groupIndex: string,
  valueExpression: string = 'encodeOrderedFloat(value)'
): string {
  const atomicOperation = operation === 'min' ? 'atomicMin' : 'atomicMax';
  return `${atomicOperation}(&outputValues[OUTPUT_OFFSET + ${groupIndex}], ${valueExpression});`;
}

/** Coalesces equal group keys and emits one ordered atomic per key represented in a subgroup. */
function getSubgroupStatisticAggregationWGSL(
  operation: GPUGroupOrderedOperation,
  groupCount: number
): string {
  const identity = operation === 'min' ? '0xffffffffu' : '0u';
  const collective = operation === 'min' ? 'subgroupMin' : 'subgroupMax';
  return /* wgsl */ `
  var subgroupPending = accepted;
  for (var subgroupGroup = 0u; subgroupGroup < ${groupCount}u; subgroupGroup++) {
    let pendingBallot = subgroupBallot(subgroupPending);
    let hasPending = any(pendingBallot != vec4<u32>(0u));
    let leaderInvocation = getFirstBallotLane(pendingBallot);
    let leaderKey = subgroupShuffle(groupIndex, leaderInvocation);
    let matchingKey = hasPending && subgroupPending && groupIndex == leaderKey;
    let selectedValue = select(${identity}, encodeOrderedFloat(value), matchingKey);
    let aggregatedValue = ${collective}(selectedValue);
    if (hasPending && subgroupInvocationId == leaderInvocation) {
      ${getOrderedAggregationCall(operation, 'leaderKey', 'aggregatedValue')}
    }
    subgroupPending = subgroupPending && !matchingKey;
  }`;
}

/** Adds deterministic per-workgroup partial sums and one fixed-order combine pass. */
function addGroupSumNodes<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    vectorInput: boolean;
    keyChunks: readonly GPUGraphDataView<'uint32'>[];
    valueChunks: readonly GPUGraphDataView<'float32'>[];
    maskChunks?: readonly GPUGraphDataView<'uint32'>[];
    output: GPUGraphDataView<'float32'>;
    operation: GPUGroupSumOperation;
    maxMeanScratchBytes?: number;
    maxReductionScratchBytes?: number;
    partitionSize: number;
  }
): readonly GPUCommandGraphNode<Parameters>[] {
  const {limits} = graph.device;
  const chunkLengths = props.keyChunks.map(chunk => chunk.length);
  const arrayCount = props.operation === 'mean' ? 2 : 1;
  const maxScratchBytes = Math.min(
    props.maxReductionScratchBytes === undefined
      ? Infinity
      : Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize),
    (props.maxReductionScratchBytes ?? Infinity) / arrayCount,
    props.operation === 'mean' ? (props.maxMeanScratchBytes ?? Infinity) : Infinity
  );
  let partitionSize = props.partitionSize;
  if (props.maxReductionScratchBytes !== undefined) {
    const minimumColumns = chunkLengths.reduce(
      (columns, length) =>
        Math.max(
          columns,
          Math.ceil(length / (SUM_TILE_ROW_COUNT * MAXIMUM_SUM_TILES_PER_WORKGROUP))
        ),
      1
    );
    partitionSize = Math.min(
      partitionSize,
      MAXIMUM_SUM_GROUP_COUNT,
      Math.floor(maxScratchBytes / (minimumColumns * UINT32_BYTE_LENGTH))
    );
    if (partitionSize < 1) {
      throw new Error(`${props.id} reduction scratch budget cannot fit one group`);
    }
  }
  const plan = getGPUGroupSumPlan(
    chunkLengths,
    partitionSize,
    props.operation,
    limits.maxComputeWorkgroupStorageSize || MINIMUM_WORKGROUP_STORAGE_BYTE_LENGTH,
    maxScratchBytes
  );
  // Sort keys pack the group above an 8-bit tile lane, and partials must fit one storage binding.
  if (
    partitionSize > MAXIMUM_SUM_GROUP_COUNT ||
    plan.partialCount * UINT32_BYTE_LENGTH >
      Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize, maxScratchBytes)
  ) {
    throw new Error(`${props.id} sum partials exceed device limits`);
  }
  const partialSums = createTransientView(
    graph,
    `${props.id}-partial-sums`,
    'float32',
    plan.partialCount
  );
  const partialCounts =
    props.operation === 'mean'
      ? createTransientView(graph, `${props.id}-partial-counts`, 'uint32', plan.partialCount)
      : undefined;

  const nodes: GPUCommandGraphNode<Parameters>[] = [];
  for (let firstGroup = 0; firstGroup < props.output.length; firstGroup += partitionSize) {
    const groupCount = Math.min(partitionSize, props.output.length - firstGroup);
    const output =
      groupCount === props.output.length
        ? props.output
        : graph.createDataView(props.output.buffer, {
            format: 'float32',
            length: groupCount,
            byteOffset: props.output.byteOffset + firstGroup * UINT32_BYTE_LENGTH
          });
    const id =
      groupCount === props.output.length ? props.id : `${props.id}-partition-${firstGroup}`;
    let rowBlockOffset = 0;
    for (let chunkIndex = 0; chunkIndex < props.keyChunks.length; chunkIndex++) {
      const keys = props.keyChunks[chunkIndex];
      if (keys.length === 0) continue;
      const rowBlockCount = Math.ceil(keys.length / plan.rowsPerWorkgroup);
      nodes.push(
        ...addGroupPartialSumPass(graph, {
          id: props.vectorInput
            ? `${id}-chunk-${chunkIndex}-${props.operation}`
            : `${id}-${props.operation}`,
          keys,
          values: props.valueChunks[chunkIndex],
          mask: props.maskChunks?.[chunkIndex],
          partialSums,
          partialCounts,
          firstGroup,
          groupCount,
          accumulateInWorkgroup: plan.accumulateInWorkgroup && rowBlockOffset < plan.columnCount,
          rowsPerWorkgroup: plan.rowsPerWorkgroup,
          rowBlockCount,
          rowBlockOffset,
          columnCount: plan.columnCount
        })
      );
      rowBlockOffset += rowBlockCount;
    }
    nodes.push(
      ...addGroupCombineSumPass(graph, {
        id: `${id}-finalize`,
        partialSums,
        partialCounts,
        output,
        columnCount: plan.columnCount
      })
    );
  }
  return nodes;
}

/** Static sizing for the deterministic floating-point sum path. @internal */
export type GPUGroupSumPlan = {
  /** Rows reduced by one workgroup, a multiple of the 256-row tile. */
  rowsPerWorkgroup: number;
  /** Total row blocks across every non-empty chunk. */
  rowBlockCount: number;
  /** Scratch columns; row block `b` accumulates into column `b % columnCount`. */
  columnCount: number;
  /** Whether group accumulators fit in workgroup memory instead of the scratch column. */
  accumulateInWorkgroup: boolean;
  /** Partial values per scratch array, `columnCount * groupCount`. */
  partialCount: number;
};

/**
 * Sizes row blocks, scratch columns, and the accumulator location for deterministic sums. @internal
 *
 * Scratch holds at most about one million partials per array, or one column when the group count
 * alone exceeds that. Row blocks grow beyond the minimum until the largest chunk fits the available
 * columns, but never beyond the largest chunk. Row blocks beyond the column count, which come from
 * fragmented inputs, add into earlier columns in row order, so scratch does not grow with the chunk
 * count. Group accumulators live in workgroup memory while they fit an 8 KB budget beside the 3 KB
 * row tile, which keeps several workgroups resident per compute unit. Larger outputs accumulate
 * directly in the workgroup's own scratch column, which no other workgroup in the pass touches.
 */
export function getGPUGroupSumPlan(
  chunkLengths: readonly number[],
  groupCount: number,
  operation: GPUGroupSumOperation,
  maxComputeWorkgroupStorageSize: number,
  maxScratchBytes = Infinity
): GPUGroupSumPlan {
  const columnCapacity = Math.max(
    1,
    Math.floor(
      Math.min(TARGET_SUM_PARTIAL_COUNT, maxScratchBytes / UINT32_BYTE_LENGTH) / groupCount
    )
  );
  const largestChunkLength = chunkLengths.reduce((largest, length) => Math.max(largest, length), 0);
  const largestChunkTileCount = Math.ceil(largestChunkLength / SUM_TILE_ROW_COUNT);
  const tilesPerWorkgroup = Math.max(
    1,
    Math.min(
      largestChunkTileCount,
      MAXIMUM_SUM_TILES_PER_WORKGROUP,
      Math.max(MINIMUM_SUM_TILES_PER_WORKGROUP, Math.ceil(largestChunkTileCount / columnCapacity))
    )
  );
  const rowsPerWorkgroup = tilesPerWorkgroup * SUM_TILE_ROW_COUNT;
  const rowBlockCount = chunkLengths.reduce(
    (total, length) => total + Math.ceil(length / rowsPerWorkgroup),
    0
  );
  // Row blocks of one chunk run concurrently, so each one needs its own column.
  const columnCount = Math.min(
    rowBlockCount,
    Math.max(columnCapacity, Math.ceil(largestChunkLength / rowsPerWorkgroup))
  );
  const accumulatorByteLength = groupCount * (operation === 'mean' ? 2 : 1) * UINT32_BYTE_LENGTH;
  return {
    rowsPerWorkgroup,
    rowBlockCount,
    columnCount,
    accumulateInWorkgroup:
      accumulatorByteLength <= MAXIMUM_WORKGROUP_ACCUMULATOR_BYTE_LENGTH &&
      SUM_TILE_WORKGROUP_BYTE_LENGTH + accumulatorByteLength <= maxComputeWorkgroupStorageSize,
    partialCount: columnCount * groupCount
  };
}

/**
 * Reduces each fixed row block of one chunk into one column of per-group partials.
 *
 * Every 256-row tile is staged in workgroup memory with a packed `(group << 8) | lane` sort key,
 * bitonic-sorted, and reduced with a segmented Hillis-Steele scan. The last row of each run adds
 * the run total to the group's accumulator. Each accumulator has one writer per tile, and tiles are
 * separated by barriers, so the addition order is fixed by the input rows alone. Accumulators are
 * workgroup memory, flushed at the end, or the workgroup's own scratch column. A row block that
 * reuses a column written by an earlier pass starts from that column's partials.
 */
function addGroupPartialSumPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    keys: GPUGraphDataView<'uint32'>;
    values: GPUGraphDataView<'float32'>;
    mask?: GPUGraphDataView<'uint32'>;
    partialSums: GPUGraphDataView<'float32'>;
    partialCounts?: GPUGraphDataView<'uint32'>;
    firstGroup: number;
    groupCount: number;
    accumulateInWorkgroup: boolean;
    rowsPerWorkgroup: number;
    rowBlockCount: number;
    rowBlockOffset: number;
    columnCount: number;
  }
): readonly GPUCommandGraphNode<Parameters>[] {
  const dispatchLayout = getGPUGroupAggregationDispatchLayout(
    props.rowBlockCount * GROUP_AGGREGATION_WORKGROUP_SIZE,
    graph.device.limits.maxComputeWorkgroupsPerDimension
  );
  const includesCounts = Boolean(props.partialCounts);
  const local = props.accumulateInWorkgroup;
  const maskBinding = props.mask
    ? '@group(0) @binding(2) var<storage, read> selectionMask: array<u32>;'
    : '';
  const partialBinding = props.mask ? 3 : 2;
  const maskCondition = props.mask
    ? `selectionMask[${getViewElementOffset(props.mask)}u + index * ${getScalarStride(props.mask)}u] != 0u`
    : 'true';
  const partialSum = 'partialSums[PARTIAL_SUMS_OFFSET + columnStart + group]';
  const partialCount = 'partialCounts[PARTIAL_COUNTS_OFFSET + columnStart + group]';
  const sumAccumulator = local ? 'localSums[group]' : partialSum;
  const countAccumulator = local ? 'localCounts[group]' : partialCount;
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.keys.length}u;
const GROUP_COUNT: u32 = ${props.groupCount}u;
const ROWS_PER_WORKGROUP: u32 = ${props.rowsPerWorkgroup}u;
const FIRST_GROUP: u32 = ${props.firstGroup}u;
const ROW_BLOCK_COUNT: u32 = ${props.rowBlockCount}u;
const ROW_BLOCK_OFFSET: u32 = ${props.rowBlockOffset}u;
const COLUMN_COUNT: u32 = ${props.columnCount}u;
const KEYS_OFFSET: u32 = ${getViewElementOffset(props.keys)}u;
const VALUES_OFFSET: u32 = ${getViewElementOffset(props.values)}u;
const KEYS_STRIDE: u32 = ${getScalarStride(props.keys)}u;
const VALUES_STRIDE: u32 = ${getScalarStride(props.values)}u;
const PARTIAL_SUMS_OFFSET: u32 = ${getViewElementOffset(props.partialSums)}u;
const PARTIAL_COUNTS_OFFSET: u32 = ${props.partialCounts ? getViewElementOffset(props.partialCounts) : 0}u;
const TILE_ROW_COUNT: u32 = ${SUM_TILE_ROW_COUNT}u;
const INVALID_SORT_KEY: u32 = 0xffffffffu;
@group(0) @binding(0) var<storage, read> groupKeys: array<u32>;
@group(0) @binding(1) var<storage, read> inputValues: array<f32>;
${maskBinding}
@group(0) @binding(${partialBinding}) var<storage, read_write> partialSums: array<f32>;
${includesCounts ? `@group(0) @binding(${partialBinding + 1}) var<storage, read_write> partialCounts: array<u32>;` : ''}

var<workgroup> sortKeys: array<u32, ${SUM_TILE_ROW_COUNT}>;
var<workgroup> tileValues: array<f32, ${SUM_TILE_ROW_COUNT}>;
var<workgroup> scanValues: array<f32, ${SUM_TILE_ROW_COUNT}>;
${includesCounts ? `var<workgroup> scanCounts: array<u32, ${SUM_TILE_ROW_COUNT}>;` : ''}
${local ? `var<workgroup> localSums: array<f32, ${props.groupCount}>;` : ''}
${local && includesCounts ? `var<workgroup> localCounts: array<u32, ${props.groupCount}>;` : ''}

@compute @workgroup_size(${GROUP_AGGREGATION_WORKGROUP_SIZE}) fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) lane: u32
) {
  let rowBlock = (workgroupId.z * ${dispatchLayout.y}u + workgroupId.y) * ${dispatchLayout.x}u + workgroupId.x;
  if (rowBlock >= ROW_BLOCK_COUNT) { return; }
  let globalRowBlock = ROW_BLOCK_OFFSET + rowBlock;
  let columnStart = (globalRowBlock % COLUMN_COUNT) * GROUP_COUNT;
  let reusesColumn = globalRowBlock >= COLUMN_COUNT;
  ${
    local
      ? `
  for (var group = lane; group < GROUP_COUNT; group += TILE_ROW_COUNT) {
    localSums[group] = select(0.0, ${partialSum}, reusesColumn);
    ${includesCounts ? `localCounts[group] = select(0u, ${partialCount}, reusesColumn);` : ''}
  }`
      : `
  if (!reusesColumn) {
    for (var group = lane; group < GROUP_COUNT; group += TILE_ROW_COUNT) {
      ${partialSum} = 0.0;
      ${includesCounts ? `${partialCount} = 0u;` : ''}
    }
  }`
  }

  let rowStart = rowBlock * ROWS_PER_WORKGROUP;
  let rowLength = min(ROWS_PER_WORKGROUP, ELEMENT_COUNT - rowStart);
  let tileCount = (rowLength + TILE_ROW_COUNT - 1u) / TILE_ROW_COUNT;
  for (var tile = 0u; tile < tileCount; tile++) {
    let rowOffset = tile * TILE_ROW_COUNT + lane;
    let index = rowStart + rowOffset;
    var sortKey = INVALID_SORT_KEY;
    var value = 0.0;
    if (rowOffset < rowLength && ${maskCondition}) {
      let key = groupKeys[KEYS_OFFSET + index * KEYS_STRIDE];
      let groupIndex = key - FIRST_GROUP;
      value = inputValues[VALUES_OFFSET + index * VALUES_STRIDE];
      let finiteValue = value == value && abs(value) <= 3.402823466e+38;
      if (finiteValue && key >= FIRST_GROUP && groupIndex < GROUP_COUNT) {
        sortKey = (groupIndex << 8u) | lane;
      }
    }
    // Accumulator updates and sort-key reads of the previous tile are complete.
    ${local ? 'workgroupBarrier();' : 'storageBarrier();\n    workgroupBarrier();'}
    sortKeys[lane] = sortKey;
    tileValues[lane] = value;
    workgroupBarrier();

    for (var size = 2u; size <= TILE_ROW_COUNT; size <<= 1u) {
      for (var stride = size >> 1u; stride > 0u; stride >>= 1u) {
        let partner = lane ^ stride;
        if (partner > lane) {
          let first = sortKeys[lane];
          let second = sortKeys[partner];
          if ((first > second) == ((lane & size) == 0u)) {
            sortKeys[lane] = second;
            sortKeys[partner] = first;
          }
        }
        workgroupBarrier();
      }
    }

    let sortedKey = sortKeys[lane];
    let group = sortedKey >> 8u;
    let valid = sortedKey != INVALID_SORT_KEY;
    var sum = select(0.0, tileValues[sortedKey & 0xffu], valid);
    ${includesCounts ? 'var count = select(0u, 1u, valid);' : ''}
    for (var offset = 1u; offset < TILE_ROW_COUNT; offset <<= 1u) {
      scanValues[lane] = sum;
      ${includesCounts ? 'scanCounts[lane] = count;' : ''}
      workgroupBarrier();
      if (lane >= offset && (sortKeys[lane - offset] >> 8u) == group) {
        sum = scanValues[lane - offset] + sum;
        ${includesCounts ? 'count = scanCounts[lane - offset] + count;' : ''}
      }
      workgroupBarrier();
    }
    let segmentEnd = lane == TILE_ROW_COUNT - 1u || (sortKeys[lane + 1u] >> 8u) != group;
    if (valid && segmentEnd) {
      ${sumAccumulator} = ${sumAccumulator} + sum;
      ${includesCounts ? `${countAccumulator} = ${countAccumulator} + count;` : ''}
    }
  }
${
  local
    ? `  workgroupBarrier();
  for (var group = lane; group < GROUP_COUNT; group += TILE_ROW_COUNT) {
    partialSums[PARTIAL_SUMS_OFFSET + columnStart + group] = localSums[group];
    ${includesCounts ? 'partialCounts[PARTIAL_COUNTS_OFFSET + columnStart + group] = localCounts[group];' : ''}
  }`
    : ''
}
}`;
  const resources: GPUGraphBufferUse[] = [
    {buffer: props.keys, usage: 'storage-read'},
    {buffer: props.values, usage: 'storage-read'},
    ...(props.mask ? ([{buffer: props.mask, usage: 'storage-read'}] as GPUGraphBufferUse[]) : []),
    {buffer: props.partialSums, usage: 'storage-read-write'},
    ...(props.partialCounts
      ? ([{buffer: props.partialCounts, usage: 'storage-read-write'}] as GPUGraphBufferUse[])
      : [])
  ];
  return addKernelPass(graph, {
    id: props.id,
    source,
    resources,
    bindings: {
      groupKeys: props.keys,
      inputValues: props.values,
      ...(props.mask ? {selectionMask: props.mask} : {}),
      partialSums: props.partialSums,
      ...(props.partialCounts ? {partialCounts: props.partialCounts} : {})
    },
    dispatchSize: dispatchLayout
  });
}

/**
 * Sums each group's column partials in a fixed order and writes the sum or mean.
 *
 * One workgroup reduces one group at a time: each lane adds a strided subset of columns in index
 * order, then a fixed binary tree combines the lanes. Workgroups stride over groups when the group
 * count exceeds one dispatch dimension. Means of groups without accepted rows are NaN.
 */
function addGroupCombineSumPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    partialSums: GPUGraphDataView<'float32'>;
    partialCounts?: GPUGraphDataView<'uint32'>;
    output: GPUGraphDataView<'float32'>;
    columnCount: number;
  }
): readonly GPUCommandGraphNode<Parameters>[] {
  const groupCount = props.output.length;
  const workgroupCount = Math.min(
    groupCount,
    Math.floor(graph.device.limits.maxComputeWorkgroupsPerDimension)
  );
  const includesCounts = Boolean(props.partialCounts);
  const outputBinding = includesCounts ? 2 : 1;
  const resultStatement = includesCounts
    ? `let count = reductionCounts[0];
    outputValues[OUTPUT_OFFSET + groupIndex] = select(
      bitcast<u32>(reductionSums[0] / f32(max(count, 1u))),
      0x7fc00000u,
      count == 0u
    );`
    : 'outputValues[OUTPUT_OFFSET + groupIndex] = bitcast<u32>(reductionSums[0]);';
  const source = /* wgsl */ `
const GROUP_COUNT: u32 = ${groupCount}u;
const COLUMN_COUNT: u32 = ${props.columnCount}u;
const PARTIAL_SUMS_OFFSET: u32 = ${getViewElementOffset(props.partialSums)}u;
const PARTIAL_COUNTS_OFFSET: u32 = ${props.partialCounts ? getViewElementOffset(props.partialCounts) : 0}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.output)}u;
const WORKGROUP_SIZE: u32 = ${GROUP_AGGREGATION_WORKGROUP_SIZE}u;
const WORKGROUP_COUNT: u32 = ${workgroupCount}u;
@group(0) @binding(0) var<storage, read> partialSums: array<f32>;
${includesCounts ? '@group(0) @binding(1) var<storage, read> partialCounts: array<u32>;' : ''}
@group(0) @binding(${outputBinding}) var<storage, read_write> outputValues: array<u32>;
var<workgroup> reductionSums: array<f32, ${GROUP_AGGREGATION_WORKGROUP_SIZE}>;
${includesCounts ? `var<workgroup> reductionCounts: array<u32, ${GROUP_AGGREGATION_WORKGROUP_SIZE}>;` : ''}

@compute @workgroup_size(${GROUP_AGGREGATION_WORKGROUP_SIZE}) fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) lane: u32
) {
  for (var groupIndex = workgroupId.x; groupIndex < GROUP_COUNT; groupIndex += WORKGROUP_COUNT) {
    var sum = 0.0;
    ${includesCounts ? 'var count = 0u;' : ''}
    for (var column = lane; column < COLUMN_COUNT; column += WORKGROUP_SIZE) {
      let partialIndex = column * GROUP_COUNT + groupIndex;
      sum += partialSums[PARTIAL_SUMS_OFFSET + partialIndex];
      ${includesCounts ? 'count += partialCounts[PARTIAL_COUNTS_OFFSET + partialIndex];' : ''}
    }
    // Lane 0 has finished reading the previous group's reduction.
    workgroupBarrier();
    reductionSums[lane] = sum;
    ${includesCounts ? 'reductionCounts[lane] = count;' : ''}
    for (var stride = WORKGROUP_SIZE >> 1u; stride > 0u; stride >>= 1u) {
      workgroupBarrier();
      if (lane < stride) {
        reductionSums[lane] = reductionSums[lane] + reductionSums[lane + stride];
        ${includesCounts ? 'reductionCounts[lane] = reductionCounts[lane] + reductionCounts[lane + stride];' : ''}
      }
    }
    if (lane == 0u) {
      ${resultStatement}
    }
  }
}`;
  return addKernelPass(graph, {
    id: props.id,
    source,
    resources: [
      {buffer: props.partialSums, usage: 'storage-read'},
      ...(props.partialCounts
        ? ([{buffer: props.partialCounts, usage: 'storage-read'}] as GPUGraphBufferUse[])
        : []),
      {buffer: props.output, usage: 'storage-write'}
    ],
    bindings: {
      partialSums: props.partialSums,
      ...(props.partialCounts ? {partialCounts: props.partialCounts} : {}),
      outputValues: props.output
    },
    dispatchCount: workgroupCount
  });
}

/** Plans a bounded 3D dispatch for one packed group-key chunk. @internal */
export function getGPUGroupAggregationDispatchLayout(
  elementCount: number,
  maxComputeWorkgroupsPerDimension: number
): GPUGroupAggregationDispatchLayout {
  return getBoundedDispatchLayout(
    'GPUGroupAggregation',
    elementCount,
    GROUP_AGGREGATION_WORKGROUP_SIZE,
    maxComputeWorkgroupsPerDimension
  );
}

/** Wraps generated WGSL in one graph compute node with deferred physical buffer resolution. */
function addKernelPass<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    source: string;
    resources: GPUGraphBufferUse[];
    bindings: Record<string, GPUGraphDataView>;
    dispatchCount?: number;
    dispatchSize?: GPUGroupAggregationDispatchLayout;
  }
): readonly GPUCommandGraphNode<Parameters>[] {
  const {x, y, z} = props.dispatchSize ?? {x: props.dispatchCount ?? 1, y: 1, z: 1};
  const maximumWorkgroupCount = x * y * z;
  const node = createGPUComputeCommandNode<Parameters>({
    id: props.id,
    resources: props.resources,
    workload: {
      operation: 'GPUGroupAggregation',
      commandCount: 1,
      maximumWorkgroupCount,
      maximumInvocationCount: maximumWorkgroupCount * GROUP_AGGREGATION_WORKGROUP_SIZE
    },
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
          const bindings: Record<string, Binding> = {};
          for (const [name, view] of Object.entries(props.bindings)) {
            bindings[name] = getViewBinding(view, getBuffer);
          }

          kernel.dispatch(computePass, {bindings, x, y, z});
        },
        destroy: () => kernel.destroy()
      };
    }
  });

  return [setGPUComputeDispatchWorkgroups(node, [x, y, z])];
}
