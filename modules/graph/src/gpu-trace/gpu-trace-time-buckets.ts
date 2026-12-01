// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {setGPUComputeDispatchWorkgroups} from '../gpu-core/gpu-command-dispatch-metadata';
import {assert, Buffer, type Binding} from '@luma.gl/core';
import {
  addGPUCommandNodes,
  createGPUComputeCommandNode,
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {validateChunkViews} from '../gpu-core/gpu-chunk-utils';
import {gpuCommand, type GPUCommandContext} from '../gpu-core/gpu-command-operation';
import type {GPUGraphOperation} from '../gpu-core/gpu-operation-definition';
import {Kernel} from '../execution/compute/kernel';
import {
  GPUCommandGraph,
  GPUGraphDataView,
  GPUGraphVectorView,
  type GPUGraphBufferUse
} from '../gpu-core/gpu-command-graph';
import {
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource,
  type GPUBoundedDispatchLayout
} from '../gpu-core/gpu-dispatch-utils';
import {
  createTransientView,
  doGraphDataViewsOverlap,
  getViewBinding,
  getViewElementOffset,
  validateMatchingVectorTopology,
  validatePackedUint32View,
  validatePackedView
} from '../gpu-core/graph-data-view-utils';
import type {GPUTraceAggregationColumn} from './gpu-trace-aggregation';

const TIME_BUCKET_WORKGROUP_SIZE = 256;
const UINT32_BYTE_LENGTH = Uint32Array.BYTES_PER_ELEMENT;

const TRACE_TIME_OVERLAP_WGSL = /* wgsl */ `
let end = start + duration;
let overlapsWindow = abs(start) <= 3.402823466e+38 &&
  duration > 0.0 && duration <= 3.402823466e+38 &&
  abs(domainMinimum) <= 3.402823466e+38 && abs(domainMaximum) <= 3.402823466e+38 &&
  min(end, domainMaximum) > max(start, domainMinimum);`;

/** Minimal interval columns accepted by {@link GPUTraceTimeBuckets}. */
export type GPUTraceTimeBucketSource = {
  /** Source-aligned span start times. */
  startTimes: GPUTraceAggregationColumn<'float32'>;
  /** Source-aligned nonnegative span durations. */
  durations: GPUTraceAggregationColumn<'float32'>;
};

/** Literal or caller-owned dynamic trace-time domain. */
export type GPUTraceTimeBucketDomain = readonly [number, number] | GPUGraphDataView<'float32'>;

/** Optional derived occupancy series produced after interval accumulation. */
export type GPUTraceTimeBucketOccupancy = {
  /** Number of logical lanes represented by the source. */
  laneCount: number;
  /** Mean number of concurrently occupied lanes in each bucket. */
  averageConcurrencyOutput: GPUGraphDataView<'float32'>;
  /** Occupied lane-time divided by total lane-time capacity, clamped to `[0, 1]`. */
  laneUtilizationOutput: GPUGraphDataView<'float32'>;
  /** Remaining lane-time capacity in each bucket. */
  idleLaneTimeOutput: GPUGraphDataView<'float32'>;
};

/** Properties for one graph-native trace-time profile. */
export type GPUTraceTimeBucketsProps = {
  /** Prefix for generated command-graph node IDs. */
  id?: string;
  /** Canonical trace interval columns. */
  trace: GPUTraceTimeBucketSource;
  /** Inclusive trace-time domain partitioned into equal-width buckets. */
  domain: GPUTraceTimeBucketDomain;
  /** Optional source-aligned zero/nonzero selection. */
  selection?: GPUTraceAggregationColumn<'uint32'>;
  /** Intersecting-span counts. Its length defines the time-bucket count. */
  countOutput: GPUGraphDataView<'uint32'>;
  /** Sum of span duration clipped to each bucket. */
  durationOutput: GPUGraphDataView<'float32'>;
  /** Optional derived concurrency, lane utilization, and idle lane-time outputs. */
  occupancy?: GPUTraceTimeBucketOccupancy;
};

/**
 * Accumulates trace intervals into equal-width trace-time buckets.
 *
 * Each accepted span contributes once to every bucket it intersects. Counts therefore describe
 * interval occupancy rather than start events, while duration output contains the exact overlap
 * between the span and each bucket. The contributor preserves source chunks, declares graph work
 * only, and leaves output submission and readback policy to the caller.
 */
export class GPUTraceTimeBuckets {
  /** Prefix for generated graph nodes. */
  readonly id: string;
  /** Canonical source interval columns. */
  readonly trace: GPUTraceTimeBucketSource;
  /** Inclusive trace-time domain. */
  readonly domain: GPUTraceTimeBucketDomain;
  /** Optional source-aligned selection. */
  readonly selection?: GPUTraceAggregationColumn<'uint32'>;
  /** Intersecting-span counts. */
  readonly countOutput: GPUGraphDataView<'uint32'>;
  /** Clipped duration sums. */
  readonly durationOutput: GPUGraphDataView<'float32'>;
  /** Optional derived occupancy outputs. */
  readonly occupancy?: GPUTraceTimeBucketOccupancy;

  /** @deprecated Use `graph.add(gpuTraceTimeBuckets, props)` for a graph contribution. */
  constructor(props: GPUTraceTimeBucketsProps) {
    this.id = props.id ?? 'gpu-trace-time-buckets';
    this.trace = props.trace;
    this.domain = props.domain;
    this.selection = props.selection;
    this.countOutput = props.countOutput;
    this.durationOutput = props.durationOutput;
    this.occupancy = props.occupancy;

    validateScalarColumn(this.trace.startTimes, 'float32', `${this.id} startTimes`);
    validateScalarColumn(this.trace.durations, 'float32', `${this.id} durations`);
    validateMatchingColumns(
      this.trace.startTimes,
      this.trace.durations,
      `${this.id} startTimes and durations`
    );
    if (this.selection) {
      validateScalarColumn(this.selection, 'uint32', `${this.id} selection`);
      validateMatchingColumns(this.trace.startTimes, this.selection, `${this.id} selection`);
    }
    validatePackedUint32View(this.countOutput, `${this.id} countOutput`);
    validatePackedView(this.durationOutput, ['float32'], `${this.id} durationOutput`);
    if (this.countOutput.length === 0 || this.durationOutput.length !== this.countOutput.length) {
      throw new Error(`${this.id} outputs must contain the same positive bucket count`);
    }
    if (this.occupancy) {
      if (!Number.isSafeInteger(this.occupancy.laneCount) || this.occupancy.laneCount <= 0) {
        throw new Error(`${this.id} occupancy laneCount must be a positive safe integer`);
      }
      const occupancyOutputs = [
        this.occupancy.averageConcurrencyOutput,
        this.occupancy.laneUtilizationOutput,
        this.occupancy.idleLaneTimeOutput
      ];
      occupancyOutputs.forEach((output, outputIndex) => {
        validatePackedView(output, ['float32'], `${this.id} occupancy output ${outputIndex}`);
        if (output.length !== this.countOutput.length) {
          throw new Error(`${this.id} occupancy outputs must match the time-bucket count`);
        }
      });
      const outputViews = [this.countOutput, this.durationOutput, ...occupancyOutputs];
      for (let firstIndex = 0; firstIndex < outputViews.length; firstIndex++) {
        for (let secondIndex = firstIndex + 1; secondIndex < outputViews.length; secondIndex++) {
          if (doGraphDataViewsOverlap(outputViews[firstIndex], outputViews[secondIndex])) {
            throw new Error(`${this.id} time-bucket outputs must not overlap`);
          }
        }
      }
    }
    validateTimeDomain(this.domain, this.id);
    const sourceViews = [
      ...getColumnChunks(this.trace.startTimes),
      ...getColumnChunks(this.trace.durations),
      ...(this.selection ? getColumnChunks(this.selection) : [])
    ];
    if (
      sourceViews.some(view => view.buffer === this.countOutput.buffer) ||
      sourceViews.some(view => view.buffer === this.durationOutput.buffer) ||
      (this.domain instanceof GPUGraphDataView &&
        (this.domain.buffer === this.countOutput.buffer ||
          this.domain.buffer === this.durationOutput.buffer))
    ) {
      throw new Error(`${this.id} source and output buffers must be separate`);
    }
  }

  /** Adds output initialization and one bounded accumulation pass per non-empty source chunk. */
  addToGraph<Parameters>(graph: GPUCommandGraph<Parameters>): void {
    addGPUCommandNodes(graph, this.getCommandNodes(graph));
  }

  /** Returns the existing clear, accumulation and optional occupancy command nodes. */
  getCommandNodes<Parameters>(graph: GPUCommandGraph<Parameters>) {
    const startTimeChunks = getColumnChunks(this.trace.startTimes);
    const durationChunks = getColumnChunks(this.trace.durations);
    const selectionChunks = this.selection ? getColumnChunks(this.selection) : undefined;
    if (
      startTimeChunks.some(view => view.buffer.graph !== graph) ||
      durationChunks.some(view => view.buffer.graph !== graph) ||
      selectionChunks?.some(view => view.buffer.graph !== graph) ||
      (this.domain instanceof GPUGraphDataView && this.domain.buffer.graph !== graph) ||
      this.countOutput.buffer.graph !== graph ||
      this.durationOutput.buffer.graph !== graph ||
      (this.occupancy &&
        [
          this.occupancy.averageConcurrencyOutput,
          this.occupancy.laneUtilizationOutput,
          this.occupancy.idleLaneTimeOutput
        ].some(view => view.buffer.graph !== graph))
    ) {
      throw new Error(`${this.id} views must belong to the target graph`);
    }

    const nodes = [getClearTimeBucketsNode(graph, this.id, this.countOutput, this.durationOutput)];
    for (let chunkIndex = 0; chunkIndex < startTimeChunks.length; chunkIndex++) {
      const startTimes = startTimeChunks[chunkIndex];
      if (startTimes.length === 0) continue;
      nodes.push(
        getAccumulateTimeBucketsNode(graph, {
          id:
            this.trace.startTimes instanceof GPUGraphVectorView
              ? `${this.id}-chunk-${chunkIndex}`
              : this.id,
          startTimes,
          durations: durationChunks[chunkIndex],
          selection: selectionChunks?.[chunkIndex],
          countOutput: this.countOutput,
          durationOutput: this.durationOutput,
          domain: this.domain,
          dispatchLayout: getTimeBucketDispatchLayout(graph, startTimes.length)
        })
      );
    }
    if (this.occupancy) {
      nodes.push(
        getTimeBucketOccupancyNode(graph, {
          id: this.id,
          domain: this.domain,
          durationOutput: this.durationOutput,
          occupancy: this.occupancy
        })
      );
    }
    return nodes;
  }
}

/** Named trace interval columns and outputs. Input chunks must be row-aligned. */
export type GPUTraceTimeBucketsOperationProps = {
  id?: string;
  startTimes: string;
  durations: string;
  selection?: string;
  /** Time interval or a named vector with exactly two packed float32 rows. */
  domain: readonly [number, number] | string;
  bucketCount: number;
  /** Name of the uint32 vector counting the spans in each bucket. */
  counts: string;
  /** Name of the float32 vector with the summed overlap in each bucket. */
  clippedDurations: string;
};

export type GPUTraceTimeBucketsResult = {
  readonly countOutput: GPUGraphDataView<'uint32'>;
  readonly durationOutput: GPUGraphDataView<'float32'>;
  readonly occupancy?: GPUTraceTimeBucketOccupancy;
};

/** Concrete trace interval views and optional borrowed destinations. */
export type GPUTraceTimeBucketsContributionProps = Omit<
  GPUTraceTimeBucketsProps,
  'id' | 'countOutput' | 'durationOutput'
> & {
  id: string;
  bucketCount: number;
  countOutput?: GPUGraphDataView<'uint32'>;
  durationOutput?: GPUGraphDataView<'float32'>;
};

/** Produce fixed-size trace buckets from span columns and an optional selection mask. */
export const gpuTraceTimeBuckets = {
  type: 'trace-time-buckets',
  bind({
    id,
    startTimes,
    durations,
    selection,
    domain,
    bucketCount,
    counts,
    clippedDurations
  }: GPUTraceTimeBucketsOperationProps) {
    assert(Number.isSafeInteger(bucketCount) && bucketCount > 0 && bucketCount <= 0xffffffff);
    const floatInputs = [startTimes, durations, ...(typeof domain === 'string' ? [domain] : [])];
    const inputs = new Set([...floatInputs, ...(selection === undefined ? [] : [selection])]);
    const outputs = [counts, clippedDurations];
    // The two outputs must be distinct from one another and from all inputs.
    assert(counts !== clippedDurations && outputs.every(name => !inputs.has(name)));
    const identifier = id ?? counts + '-trace-time-buckets';
    const domainBinding = typeof domain === 'string' ? domain : ([...domain] as const);
    return gpuCommand.bind({
      id: identifier,
      ports: Object.fromEntries([...inputs, ...outputs].map(name => [name, name])),
      contract: {
        values: [
          ...Array.from(inputs, value => ({value, access: 'read' as const})),
          ...outputs.map(value => ({
            value,
            access: 'write' as const,
            shape: {length: bucketCount, chunkLengths: [bucketCount]}
          }))
        ],
        outputs: ({getValue}) => {
          for (const name of floatInputs) {
            const value = getValue(name);
            assert(value.type === 'vector' && value.format === 'float32');
          }
          if (selection !== undefined) {
            const value = getValue(selection);
            assert(value.type === 'vector' && value.format === 'uint32');
          }
          return {
            [counts]: {type: 'vector', format: 'uint32', length: bucketCount},
            [clippedDurations]: {type: 'vector', format: 'float32', length: bucketCount}
          };
        }
      },
      createNodes: ({resolveVector}) => {
        const resolvedDomain = resolveTimeDomain(resolveVector, domainBinding);
        return new GPUTraceTimeBuckets({
          id: identifier,
          trace: {
            startTimes: resolveVector<'float32'>(startTimes),
            durations: resolveVector<'float32'>(durations)
          },
          selection: selection === undefined ? undefined : resolveVector<'uint32'>(selection),
          domain: resolvedDomain,
          countOutput: resolveVector<'uint32'>(counts).data[0],
          durationOutput: resolveVector<'float32'>(clippedDurations).data[0]
        });
      }
    });
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {bucketCount, countOutput, durationOutput, ...props}: GPUTraceTimeBucketsContributionProps
  ): GPUCommandGraphContribution<GPUTraceTimeBucketsResult> {
    assert(Number.isSafeInteger(bucketCount) && bucketCount > 0 && bucketCount <= 0xffffffff);
    // Any borrowed destinations must describe the same time partition.
    assert(!countOutput || countOutput.length === bucketCount);
    assert(!durationOutput || durationOutput.length === bucketCount);
    const usage = Buffer.STORAGE | Buffer.COPY_SRC;
    const result = {
      countOutput:
        countOutput ??
        createTransientView(graph, props.id + '-counts', 'uint32', bucketCount, usage),
      durationOutput:
        durationOutput ??
        createTransientView(graph, props.id + '-durations', 'float32', bucketCount, usage),
      occupancy: props.occupancy
    };
    graph.add(new GPUTraceTimeBuckets({...props, ...result}));
    return {result, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUTraceTimeBucketsContributionProps>;

/** Named interval columns and a shared time window for row-aligned trace analysis. */
export type GPUTraceTimeWindowProps = {
  id?: string;
  startTimes: string;
  durations: string;
  /** Optional uint32 mask intersected with the time window. */
  selection?: string;
  /** Increasing time interval or a named vector with exactly two packed float32 rows. */
  domain: readonly [number, number] | string;
  /** Output uint32 mask, preserving the span columns' row order and chunk boundaries. */
  output: string;
};

type TraceTimeWindowViews<View extends 'data' | 'vector'> = {
  id: string;
  domain: GPUTraceTimeBucketDomain;
  startTimes: View extends 'data' ? GPUGraphDataView<'float32'> : GPUGraphVectorView<'float32'>;
  durations: View extends 'data' ? GPUGraphDataView<'float32'> : GPUGraphVectorView<'float32'>;
  selection?: View extends 'data' ? GPUGraphDataView<'uint32'> : GPUGraphVectorView<'uint32'>;
  output?: View extends 'data' ? GPUGraphDataView<'uint32'> : GPUGraphVectorView<'uint32'>;
};

/** Packed or strided interval views, with an optional destination of the same topology. */
export type GPUTraceTimeWindowContributionProps =
  | TraceTimeWindowViews<'data'>
  | TraceTimeWindowViews<'vector'>;

/** Canonical row flags shared by viewport and analytics consumers. */
export type GPUTraceTimeWindowResult<View extends 'data' | 'vector' = 'data'> = {
  readonly output: View extends 'data' ? GPUGraphDataView<'uint32'> : GPUGraphVectorView<'uint32'>;
};

/** Select spans with positive overlap against the same domain used by trace time buckets. */
export const gpuTraceTimeWindow = {
  type: 'trace-time-window',
  bind({id, startTimes, durations, selection, domain, output}: GPUTraceTimeWindowProps) {
    const identifier = id ?? output + '-trace-time-window';
    const domainBinding = typeof domain === 'string' ? domain : ([...domain] as const);
    const floatInputs = [startTimes, durations, ...(typeof domain === 'string' ? [domain] : [])];
    const inputs = new Set([...floatInputs, ...(selection === undefined ? [] : [selection])]);
    // The output mask cannot overwrite any span or window input.
    assert(!inputs.has(output));
    return gpuCommand.bind({
      id: identifier,
      ports: Object.fromEntries([...inputs, output].map(name => [name, name])),
      contract: {
        values: [
          ...Array.from(inputs, value => ({value, access: 'read' as const})),
          {value: output, access: 'write', shape: {like: startTimes}}
        ],
        outputs: ({getValue}) => {
          for (const name of floatInputs) {
            const value = getValue(name);
            assert(value.type === 'vector' && value.format === 'float32');
          }
          if (selection !== undefined) {
            const value = getValue(selection);
            assert(value.type === 'vector' && value.format === 'uint32');
          }
          return {[output]: {type: 'vector', format: 'uint32'}};
        }
      },
      createNodes: ({graph, resolveVector}) => {
        const starts = resolveVector<'float32'>(startTimes);
        const lengths = resolveVector<'float32'>(durations);
        const inputMask = selection === undefined ? undefined : resolveVector<'uint32'>(selection);
        const mask = resolveVector<'uint32'>(output);
        validateMatchingVectorTopology(starts, lengths, identifier + ' intervals');
        if (inputMask) validateMatchingVectorTopology(starts, inputMask, identifier + ' selection');
        const range = resolveTimeDomain(resolveVector, domainBinding);
        validateTimeDomain(range, identifier);
        return starts.data.flatMap((startChunk, index) =>
          getTraceWindowNodes(graph, {
            id: identifier + '-chunk-' + index,
            startTimes: startChunk,
            durations: lengths.data[index],
            domain: range,
            selection: inputMask?.data[index],
            output: mask.data[index]
          })
        );
      }
    });
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {id, startTimes, durations, domain, selection, output}: GPUTraceTimeWindowContributionProps
  ): GPUCommandGraphContribution<GPUTraceTimeWindowResult<'data' | 'vector'>> {
    validateTimeDomain(domain, id);
    if (startTimes instanceof GPUGraphVectorView) {
      assert(durations instanceof GPUGraphVectorView);
      assert(!selection || selection instanceof GPUGraphVectorView);
      assert(!output || output instanceof GPUGraphVectorView);
      validateMatchingVectorTopology(startTimes, durations, id);
      if (selection) validateMatchingVectorTopology(startTimes, selection, id);
      if (output) validateMatchingVectorTopology(startTimes, output, id);
      const mask =
        output ??
        new GPUGraphVectorView({
          id: id + '-mask',
          name: id + '-mask',
          format: 'uint32',
          length: startTimes.length,
          valueLength: startTimes.length,
          stride: 1,
          byteStride: UINT32_BYTE_LENGTH,
          rowByteLength: UINT32_BYTE_LENGTH,
          data: startTimes.data.map((chunk, chunkIndex) =>
            createTransientView(graph, id + '-mask-' + chunkIndex, 'uint32', chunk.length)
          )
        });
      validateChunkViews(
        graph,
        [
          startTimes,
          durations,
          ...(selection ? [selection] : []),
          ...(domain instanceof GPUGraphDataView ? [domain] : [])
        ],
        [mask]
      );
      graph.add(
        startTimes.data.flatMap((chunk, chunkIndex) =>
          getTraceWindowNodes(graph, {
            id: id + '-' + chunkIndex,
            startTimes: chunk,
            durations: durations.data[chunkIndex],
            selection: selection?.data[chunkIndex],
            output: mask.data[chunkIndex],
            domain
          })
        )
      );
      return {result: {output: mask}, destroy() {}};
    }
    assert(durations instanceof GPUGraphDataView);
    assert(!selection || selection instanceof GPUGraphDataView);
    assert(!output || output instanceof GPUGraphDataView);
    const mask = output ?? createTransientView(graph, id + '-mask', 'uint32', startTimes.length);
    graph.add(
      getTraceWindowNodes(graph, {id, startTimes, durations, domain, selection, output: mask})
    );
    return {result: {output: mask}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUTraceTimeWindowContributionProps>;

function getTraceWindowNodes<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  {
    id,
    startTimes,
    durations,
    domain,
    selection,
    output
  }: TraceTimeWindowViews<'data'> & {output: GPUGraphDataView<'uint32'>}
) {
  const domainView = domain instanceof GPUGraphDataView ? domain : undefined;
  validateScalarColumn(startTimes, 'float32', id + ' startTimes');
  validateScalarColumn(durations, 'float32', id + ' durations');
  if (selection) validateScalarColumn(selection, 'uint32', id + ' selection');
  validatePackedUint32View(output, id + ' output');
  // Every input flag and output row addresses the same span as its time columns.
  assert(
    startTimes.length === durations.length &&
      startTimes.length === output.length &&
      (!selection || selection.length === startTimes.length)
  );
  const inputs = {
    startTimes,
    durations,
    ...(domainView ? {timeDomain: domainView} : {}),
    ...(selection ? {selection} : {})
  };
  // Source and destination ranges must belong to this graph and avoid read/write aliasing.
  assert(
    output.buffer.graph === graph &&
      Object.values(inputs).every(
        view => view.buffer.graph === graph && !doGraphDataViewsOverlap(view, output)
      )
  );
  if (!startTimes.length) return [];
  const [minimum, maximum] =
    domain instanceof GPUGraphDataView
      ? [
          `timeDomain[${getViewElementOffset(domain)}u]`,
          `timeDomain[${getViewElementOffset(domain) + 1}u]`
        ]
      : domain.map(toWgslFloat);
  const dispatchLayout = getTimeBucketDispatchLayout(graph, startTimes.length);
  const declarations = Object.entries(inputs).map(
    ([name, view], index) =>
      `@group(0) @binding(${index}) var<storage, read> ${name}: array<${view.format === 'float32' ? 'f32' : 'u32'}>;`
  );
  const address = (view: GPUGraphDataView) =>
    `${getViewElementOffset(view)}u + index * ${getScalarStride(view)}u`;
  return [
    getComputationNode<Parameters>({
      id,
      operation: 'GPUTraceTimeWindow',
      dispatchLayout,
      bindings: {...inputs, mask: output},
      resources: [
        ...Object.values(inputs).map(buffer => ({buffer, usage: 'storage-read' as const})),
        {buffer: output, usage: 'storage-write'}
      ],
      source: /* wgsl */ `
${declarations.join('\n')}
@group(0) @binding(${declarations.length}) var<storage, read_write> mask: array<u32>;
@compute @workgroup_size(${TIME_BUCKET_WORKGROUP_SIZE}) fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, TIME_BUCKET_WORKGROUP_SIZE)}
  if (index >= ${startTimes.length}u) { return; }
  let start = startTimes[${address(startTimes)}];
  let duration = durations[${address(durations)}];
  let domainMinimum = ${minimum};
  let domainMaximum = ${maximum};
  ${TRACE_TIME_OVERLAP_WGSL}
  mask[${address(output)}] = select(
    0u, 1u, overlapsWindow ${selection ? `&& selection[${address(selection)}] != 0u` : ''}
  );
}`
    })
  ];
}

function resolveTimeDomain(
  resolveVector: GPUCommandContext['resolveVector'],
  domain: readonly [number, number] | string
): GPUTraceTimeBucketDomain {
  if (typeof domain !== 'string') return domain;
  const vector = resolveVector<'float32'>(domain);
  // A time domain is one packed pair.
  assert(vector.data.length === 1);
  return vector.data[0];
}

function validateTimeDomain(domain: GPUTraceTimeBucketDomain, id: string): void {
  if (domain instanceof GPUGraphDataView) {
    validatePackedView(domain, ['float32'], `${id} domain`);
    if (domain.length !== 2) throw new Error(`${id} GPU domain must contain two float32 rows`);
  } else if (!Number.isFinite(domain[0]) || !Number.isFinite(domain[1]) || domain[1] <= domain[0]) {
    throw new Error(`${id} domain must be a finite increasing pair`);
  }
}

function getColumnChunks<T extends 'uint32' | 'float32'>(
  column: GPUTraceAggregationColumn<T>
): readonly GPUGraphDataView<T>[] {
  return column instanceof GPUGraphVectorView ? column.data : [column];
}

function validateScalarColumn<T extends 'uint32' | 'float32'>(
  column: GPUTraceAggregationColumn<T>,
  format: T,
  name: string
): void {
  for (const [chunkIndex, view] of getColumnChunks(column).entries()) {
    if (
      view.format !== format ||
      view.rowByteLength !== UINT32_BYTE_LENGTH ||
      view.byteStride < UINT32_BYTE_LENGTH ||
      view.byteStride % UINT32_BYTE_LENGTH !== 0 ||
      view.byteOffset % UINT32_BYTE_LENGTH !== 0
    ) {
      throw new Error(`${name} chunk ${chunkIndex} must be a uint32-aligned scalar ${format} view`);
    }
  }
}

function validateMatchingColumns(
  first: GPUTraceAggregationColumn<'uint32' | 'float32'>,
  second: GPUTraceAggregationColumn<'uint32' | 'float32'>,
  name: string
): void {
  if (first instanceof GPUGraphVectorView !== second instanceof GPUGraphVectorView) {
    throw new Error(`${name} must use the same view kind`);
  }
  if (first instanceof GPUGraphVectorView && second instanceof GPUGraphVectorView) {
    validateMatchingVectorTopology(first, second, name);
  } else if (first.length !== second.length) {
    throw new Error(`${name} must have matching lengths`);
  }
}

function getScalarStride(view: GPUGraphDataView): number {
  return view.byteStride / UINT32_BYTE_LENGTH;
}

function getClearTimeBucketsNode<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  countOutput: GPUGraphDataView<'uint32'>,
  durationOutput: GPUGraphDataView<'float32'>
) {
  const dispatchLayout = getTimeBucketDispatchLayout(graph, countOutput.length);
  const sharedOutputBuffer = countOutput.buffer === durationOutput.buffer;
  const sharedOutputView = sharedOutputBuffer
    ? graph.createDataView(countOutput.buffer, {
        format: 'uint32',
        length: Math.floor(countOutput.buffer.byteLength / UINT32_BYTE_LENGTH)
      })
    : undefined;
  const outputBindings = sharedOutputBuffer
    ? '@group(0) @binding(0) var<storage, read_write> outputValues: array<atomic<u32>>;'
    : `@group(0) @binding(0) var<storage, read_write> outputCounts: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> outputDurations: array<atomic<u32>>;`;
  const countTarget = sharedOutputBuffer ? 'outputValues' : 'outputCounts';
  const durationTarget = sharedOutputBuffer ? 'outputValues' : 'outputDurations';
  const source = /* wgsl */ `
const BUCKET_COUNT: u32 = ${countOutput.length}u;
const COUNT_OFFSET: u32 = ${sharedOutputBuffer ? countOutput.byteOffset / UINT32_BYTE_LENGTH : getViewElementOffset(countOutput)}u;
const DURATION_OFFSET: u32 = ${sharedOutputBuffer ? durationOutput.byteOffset / UINT32_BYTE_LENGTH : getViewElementOffset(durationOutput)}u;
${outputBindings}

@compute @workgroup_size(${TIME_BUCKET_WORKGROUP_SIZE}) fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, TIME_BUCKET_WORKGROUP_SIZE)}
  if (index < BUCKET_COUNT) {
    atomicStore(&${countTarget}[COUNT_OFFSET + index], 0u);
    atomicStore(&${durationTarget}[DURATION_OFFSET + index], 0u);
  }
}`;
  return getComputationNode<Parameters>({
    id: `${id}-clear`,
    source,
    resources: sharedOutputBuffer
      ? [{buffer: sharedOutputView!, usage: 'storage-write'}]
      : [
          {buffer: countOutput, usage: 'storage-write'},
          {buffer: durationOutput, usage: 'storage-write'}
        ],
    bindings: sharedOutputBuffer
      ? {outputValues: sharedOutputView!}
      : {outputCounts: countOutput, outputDurations: durationOutput},
    dispatchLayout
  });
}

function getAccumulateTimeBucketsNode<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    startTimes: GPUGraphDataView<'float32'>;
    durations: GPUGraphDataView<'float32'>;
    selection?: GPUGraphDataView<'uint32'>;
    countOutput: GPUGraphDataView<'uint32'>;
    durationOutput: GPUGraphDataView<'float32'>;
    domain: GPUTraceTimeBucketDomain;
    dispatchLayout: GPUBoundedDispatchLayout;
  }
) {
  const gpuDomain = props.domain instanceof GPUGraphDataView;
  const literalDomain = props.domain as readonly [number, number];
  const domainBinding = gpuDomain
    ? '@group(0) @binding(2) var<storage, read> domainValues: array<f32>;'
    : '';
  const selectionBindingIndex = gpuDomain ? 3 : 2;
  const selectionBinding = props.selection
    ? `@group(0) @binding(${selectionBindingIndex}) var<storage, read> selectionMask: array<u32>;`
    : '';
  const countBinding = selectionBindingIndex + Number(Boolean(props.selection));
  const sharedOutputBuffer = props.countOutput.buffer === props.durationOutput.buffer;
  const sharedOutputView = sharedOutputBuffer
    ? graph.createDataView(props.countOutput.buffer, {
        format: 'uint32',
        length: Math.floor(props.countOutput.buffer.byteLength / UINT32_BYTE_LENGTH)
      })
    : undefined;
  const outputBindings = sharedOutputBuffer
    ? `@group(0) @binding(${countBinding}) var<storage, read_write> outputValues: array<atomic<u32>>;`
    : `@group(0) @binding(${countBinding}) var<storage, read_write> outputCounts: array<atomic<u32>>;
@group(0) @binding(${countBinding + 1}) var<storage, read_write> outputDurations: array<atomic<u32>>;`;
  const countTarget = sharedOutputBuffer ? 'outputValues' : 'outputCounts';
  const durationTarget = sharedOutputBuffer ? 'outputValues' : 'outputDurations';
  const selectionCondition = props.selection
    ? `selectionMask[${getViewElementOffset(props.selection)}u + index * ${getScalarStride(props.selection)}u] != 0u`
    : 'true';
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.startTimes.length}u;
const BUCKET_COUNT: u32 = ${props.countOutput.length}u;
${gpuDomain ? `const DOMAIN_OFFSET: u32 = ${getViewElementOffset(props.domain as GPUGraphDataView)}u;` : ''}
const START_OFFSET: u32 = ${getViewElementOffset(props.startTimes)}u;
const DURATION_INPUT_OFFSET: u32 = ${getViewElementOffset(props.durations)}u;
const START_STRIDE: u32 = ${getScalarStride(props.startTimes)}u;
const DURATION_INPUT_STRIDE: u32 = ${getScalarStride(props.durations)}u;
const COUNT_OUTPUT_OFFSET: u32 = ${sharedOutputBuffer ? props.countOutput.byteOffset / UINT32_BYTE_LENGTH : getViewElementOffset(props.countOutput)}u;
const DURATION_OUTPUT_OFFSET: u32 = ${sharedOutputBuffer ? props.durationOutput.byteOffset / UINT32_BYTE_LENGTH : getViewElementOffset(props.durationOutput)}u;
@group(0) @binding(0) var<storage, read> inputStartTimes: array<f32>;
@group(0) @binding(1) var<storage, read> inputDurations: array<f32>;
${domainBinding}
${selectionBinding}
${outputBindings}

fn atomicAddFloat(destination: ptr<storage, atomic<u32>, read_write>, value: f32) {
  var oldBits = atomicLoad(destination);
  loop {
    let newBits = bitcast<u32>(bitcast<f32>(oldBits) + value);
    let result = atomicCompareExchangeWeak(destination, oldBits, newBits);
    if (result.exchanged) { break; }
    oldBits = result.old_value;
  }
}

@compute @workgroup_size(${TIME_BUCKET_WORKGROUP_SIZE}) fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(props.dispatchLayout, TIME_BUCKET_WORKGROUP_SIZE)}
  if (index >= ELEMENT_COUNT || !(${selectionCondition})) { return; }
  let domainMinimum = ${gpuDomain ? 'domainValues[DOMAIN_OFFSET]' : toWgslFloat(literalDomain[0])};
  let domainMaximum = ${gpuDomain ? 'domainValues[DOMAIN_OFFSET + 1u]' : toWgslFloat(literalDomain[1])};
  let bucketDuration = (domainMaximum - domainMinimum) / f32(BUCKET_COUNT);
  if (!(domainMaximum > domainMinimum)) { return; }
  let start = inputStartTimes[START_OFFSET + index * START_STRIDE];
  let duration = inputDurations[DURATION_INPUT_OFFSET + index * DURATION_INPUT_STRIDE];
  ${TRACE_TIME_OVERLAP_WGSL}
  if (!overlapsWindow) { return; }

  let firstBucket = min(u32(max(floor((start - domainMinimum) / bucketDuration), 0.0)), BUCKET_COUNT - 1u);
  let lastTime = max(start, end - max(abs(end), 1.0) * 1e-7);
  let lastBucket = min(u32(max(floor((lastTime - domainMinimum) / bucketDuration), 0.0)), BUCKET_COUNT - 1u);
  // BUCKET_COUNT is an independent safety bound for every storage access. Do not rely solely on
  // float-to-u32 endpoint conversion: an inclusive u32 loop can wrap and keep a GPU queue resident.
  for (var bucketIndex = firstBucket; bucketIndex < BUCKET_COUNT; bucketIndex++) {
    let bucketStart = domainMinimum + f32(bucketIndex) * bucketDuration;
    let bucketEnd = bucketStart + bucketDuration;
    let overlap = max(0.0, min(end, bucketEnd) - max(start, bucketStart));
    if (overlap > 0.0) {
      atomicAdd(&${countTarget}[COUNT_OUTPUT_OFFSET + bucketIndex], 1u);
      atomicAddFloat(&${durationTarget}[DURATION_OUTPUT_OFFSET + bucketIndex], overlap);
    }
    if (bucketIndex >= lastBucket) { break; }
  }
}`;
  return getComputationNode<Parameters>({
    id: `${props.id}-accumulate`,
    source,
    resources: [
      {buffer: props.startTimes, usage: 'storage-read'},
      {buffer: props.durations, usage: 'storage-read'},
      ...(gpuDomain
        ? ([
            {buffer: props.domain as GPUGraphDataView, usage: 'storage-read'}
          ] as GPUGraphBufferUse[])
        : []),
      ...(props.selection
        ? ([{buffer: props.selection, usage: 'storage-read'}] as GPUGraphBufferUse[])
        : []),
      {
        buffer: sharedOutputView ?? props.countOutput,
        usage: 'storage-read-write'
      },
      ...(sharedOutputBuffer
        ? []
        : ([{buffer: props.durationOutput, usage: 'storage-read-write'}] as GPUGraphBufferUse[]))
    ],
    bindings: {
      inputStartTimes: props.startTimes,
      inputDurations: props.durations,
      ...(gpuDomain ? {domainValues: props.domain as GPUGraphDataView} : {}),
      ...(props.selection ? {selectionMask: props.selection} : {}),
      ...(sharedOutputBuffer
        ? {outputValues: sharedOutputView!}
        : {outputCounts: props.countOutput, outputDurations: props.durationOutput})
    },
    dispatchLayout: props.dispatchLayout
  });
}

/** Derives normalized occupancy without reading clipped duration sums back to JavaScript. */
function getTimeBucketOccupancyNode<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: {
    id: string;
    domain: GPUTraceTimeBucketDomain;
    durationOutput: GPUGraphDataView<'float32'>;
    occupancy: GPUTraceTimeBucketOccupancy;
  }
) {
  const outputViews = [
    props.durationOutput,
    props.occupancy.averageConcurrencyOutput,
    props.occupancy.laneUtilizationOutput,
    props.occupancy.idleLaneTimeOutput
  ];
  const uniqueBufferViews: GPUGraphDataView<'uint32'>[] = [];
  const bufferNames = outputViews.map(view => {
    let bufferIndex = uniqueBufferViews.findIndex(candidate => candidate.buffer === view.buffer);
    if (bufferIndex < 0) {
      bufferIndex = uniqueBufferViews.length;
      uniqueBufferViews.push(
        graph.createDataView(view.buffer, {
          format: 'uint32',
          length: Math.floor(view.buffer.byteLength / UINT32_BYTE_LENGTH)
        })
      );
    }
    return `bucketValues${bufferIndex}`;
  });
  const gpuDomain = props.domain instanceof GPUGraphDataView;
  const literalDomain = props.domain as readonly [number, number];
  const domainBinding = gpuDomain
    ? '@group(0) @binding(0) var<storage, read> domainValues: array<f32>;'
    : '';
  const firstOutputBinding = Number(gpuDomain);
  const outputBindings = uniqueBufferViews
    .map(
      (_, bufferIndex) =>
        `@group(0) @binding(${firstOutputBinding + bufferIndex}) var<storage, read_write> bucketValues${bufferIndex}: array<u32>;`
    )
    .join('\n');
  const dispatchLayout = getTimeBucketDispatchLayout(graph, props.durationOutput.length);
  const source = /* wgsl */ `
const BUCKET_COUNT: u32 = ${props.durationOutput.length}u;
const LANE_COUNT: f32 = ${toWgslFloat(props.occupancy.laneCount)};
const DURATION_OFFSET: u32 = ${props.durationOutput.byteOffset / UINT32_BYTE_LENGTH}u;
const CONCURRENCY_OFFSET: u32 = ${props.occupancy.averageConcurrencyOutput.byteOffset / UINT32_BYTE_LENGTH}u;
const UTILIZATION_OFFSET: u32 = ${props.occupancy.laneUtilizationOutput.byteOffset / UINT32_BYTE_LENGTH}u;
const IDLE_OFFSET: u32 = ${props.occupancy.idleLaneTimeOutput.byteOffset / UINT32_BYTE_LENGTH}u;
${gpuDomain ? `const DOMAIN_OFFSET: u32 = ${getViewElementOffset(props.domain as GPUGraphDataView)}u;` : ''}
${domainBinding}
${outputBindings}

@compute @workgroup_size(${TIME_BUCKET_WORKGROUP_SIZE}) fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, TIME_BUCKET_WORKGROUP_SIZE)}
  if (index >= BUCKET_COUNT) { return; }
  let domainMinimum = ${gpuDomain ? 'domainValues[DOMAIN_OFFSET]' : toWgslFloat(literalDomain[0])};
  let domainMaximum = ${gpuDomain ? 'domainValues[DOMAIN_OFFSET + 1u]' : toWgslFloat(literalDomain[1])};
  let bucketDuration = max((domainMaximum - domainMinimum) / f32(BUCKET_COUNT), 0.0);
  let laneTimeCapacity = bucketDuration * LANE_COUNT;
  let occupiedLaneTime = bitcast<f32>(${bufferNames[0]}[DURATION_OFFSET + index]);
  let averageConcurrency = select(0.0, occupiedLaneTime / bucketDuration, bucketDuration > 0.0);
  let laneUtilization = select(0.0, clamp(occupiedLaneTime / laneTimeCapacity, 0.0, 1.0), laneTimeCapacity > 0.0);
  ${bufferNames[1]}[CONCURRENCY_OFFSET + index] = bitcast<u32>(averageConcurrency);
  ${bufferNames[2]}[UTILIZATION_OFFSET + index] = bitcast<u32>(laneUtilization);
  ${bufferNames[3]}[IDLE_OFFSET + index] = bitcast<u32>(max(laneTimeCapacity - occupiedLaneTime, 0.0));
}`;
  const bindings: Record<string, GPUGraphDataView> = {
    ...(gpuDomain ? {domainValues: props.domain as GPUGraphDataView} : {})
  };
  uniqueBufferViews.forEach((view, bufferIndex) => {
    bindings[`bucketValues${bufferIndex}`] = view;
  });
  return getComputationNode<Parameters>({
    id: `${props.id}-derive-occupancy`,
    source,
    resources: [
      ...(gpuDomain
        ? ([
            {buffer: props.domain as GPUGraphDataView, usage: 'storage-read'}
          ] as GPUGraphBufferUse[])
        : []),
      ...uniqueBufferViews.map(view => ({buffer: view, usage: 'storage-read-write' as const}))
    ],
    bindings,
    dispatchLayout
  });
}

function getComputationNode<Parameters>(props: {
  id: string;
  operation?: string;
  source: string;
  resources: GPUGraphBufferUse[];
  bindings: Record<string, GPUGraphDataView>;
  dispatchLayout: GPUBoundedDispatchLayout;
}) {
  const maximumWorkgroupCount =
    props.dispatchLayout.x * props.dispatchLayout.y * props.dispatchLayout.z;
  const node = createGPUComputeCommandNode<Parameters>({
    id: props.id,
    resources: props.resources,
    workload: {
      operation: props.operation ?? 'GPUTraceTimeBuckets',
      commandCount: 1,
      maximumWorkgroupCount,
      maximumInvocationCount: maximumWorkgroupCount * TIME_BUCKET_WORKGROUP_SIZE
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
          const kernelBindings = bindings;
          kernel.dispatch(computePass, {
            bindings: kernelBindings,
            x: props.dispatchLayout.x,
            y: props.dispatchLayout.y,
            z: props.dispatchLayout.z
          });
        },
        destroy: () => kernel.destroy()
      };
    }
  });
  return setGPUComputeDispatchWorkgroups(node, [
    props.dispatchLayout.x,
    props.dispatchLayout.y,
    props.dispatchLayout.z
  ]);
}

function getTimeBucketDispatchLayout<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  elementCount: number
): GPUBoundedDispatchLayout {
  return getBoundedDispatchLayout(
    'GPUTraceTimeBuckets',
    elementCount,
    TIME_BUCKET_WORKGROUP_SIZE,
    graph.device.limits.maxComputeWorkgroupsPerDimension
  );
}

function toWgslFloat(value: number): string {
  const literal = String(value);
  return /[.e]/.test(literal) ? literal : literal + '.0';
}
