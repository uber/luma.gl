// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUGraphFrame} from './gpu-graph-frame-history';
import {graphDispose} from '../utils/graph-dispose';
import {readGPUResourcePreview, type GPUResourcePreview} from './gpu-resource-preview';
import {Buffer, Texture} from '@luma.gl/core/api';
import type {
  CommandEncoder,
  ComputePass,
  Device,
  ExternalTexture,
  Framebuffer,
  QuerySet,
  RenderPass,
  TextureFormat,
  TextureView
} from '@luma.gl/core/api';
import {DynamicBuffer, DynamicTexture} from '@luma.gl/core/dynamic';
import {
  type GPUData,
  type GPUVectorLike,
  type GPUVectorFormat,
  getGPUVectorFormatInfo,
  isValueListGPUVectorFormat,
  isVertexListGPUVectorFormat
} from '@luma.gl/graph/gpu-data';
import {
  compileGPUCommandGraph,
  compileGPUCommandGraphAsync,
  getBufferHandle,
  getTextureHandle,
  isGraphBufferUse,
  isGraphTextureUse,
  validateGraphNodeBufferBindingAliasing,
  type BufferTransientAllocation,
  type CompiledNode,
  type GPUCommandGraphCompilation,
  type TextureTransientAllocation
} from './gpu-command-graph-compiler';
import {
  GPUGraphBufferHandle,
  GPUGraphDataView,
  GPUGraphExternalTextureHandle,
  GPUGraphTextureHandle,
  GPUGraphTextureView,
  GPUGraphVectorView
} from './gpu-command-graph-types';
import {
  addGPUCommandNode,
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor,
  type GPUCommandGraphEntry
} from './gpu-command-node';
import type {GPUCommandGraphAutotuner} from './gpu-command-graph-autotuner';

import type {
  GPUCommandGraphComputeExecutable,
  GPUCommandGraphComputeNode,
  GPUCommandGraphCapabilities,
  GPUCommandGraphCopyExecutable,
  GPUCommandGraphCopyNode,
  GPUCommandGraphEncodeContext,
  GPUCommandGraphEncodeOptions,
  GPUCommandGraphEncodingStats,
  GPUCommandGraphNode,
  GPUCommandGraphNodeEncodingStats,
  GPUCommandGraphNodeTiming,
  GPUCommandGraphNodePreflight,
  GPUCommandGraphCompileOptions,
  GPUCommandGraphNodePublication,
  GPUCommandGraphPreflightReport,
  GPUCommandGraphRenderExecutable,
  GPUCommandGraphRenderNode,
  GPUCommandGraphStats,
  GPUCommandGraphTimingReport,
  GPUGraphBufferDescriptor,
  GPUGraphBufferUsage,
  GPUGraphExternalTextureBinding,
  GPUGraphExternalTextureDescriptor,
  GPUGraphFrameTextureBinding,
  GPUGraphImportedBuffer,
  GPUGraphImportedTexture,
  GPUGraphRenderPassAttachments,
  GPUGraphTextureAllocationDescriptor,
  GPUGraphTextureUsage,
  GPUGraphTextureUse,
  GPUGraphTextureViewProps,
  NormalizedGraphTextureDescriptor
} from './gpu-command-graph-types';

const UINT32_BYTE_LENGTH = 4;

export {
  GPUGraphBufferHandle,
  GPUGraphDataView,
  GPUGraphExternalTextureHandle,
  GPUGraphTextureHandle,
  GPUGraphTextureView,
  GPUGraphVectorView
} from './gpu-command-graph-types';
export type {
  GPUCommandGraphCompileContext,
  GPUCommandGraphCapabilities,
  GPUCommandGraphCPUCondition,
  GPUCommandGraphComputeExecutable,
  GPUCommandGraphComputeNode,
  GPUCommandGraphCopyExecutable,
  GPUCommandGraphCopyNode,
  GPUCommandGraphEncodeContext,
  GPUCommandGraphEncodeOptions,
  GPUCommandGraphGPUIndirectCondition,
  GPUCommandGraphNode,
  GPUCommandGraphNodeCondition,
  GPUCommandGraphNodeConditionPreflight,
  GPUCommandGraphNodeEncodingStats,
  GPUCommandGraphNodePreflight,
  GPUCommandGraphCompileOptions,
  GPUCommandGraphKernelMetadata,
  GPUCommandGraphResourceSummary,
  GPUCommandGraphNodePublication,
  GPUCommandGraphNodeTiming,
  GPUCommandGraphNodeType,
  GPUCommandGraphNodeWorkloadEstimate,
  GPUCommandGraphPreflightReport,
  GPUCommandGraphRenderExecutable,
  GPUCommandGraphRenderNode,
  GPUCommandGraphStats,
  GPUCommandGraphEncodingStats,
  GPUCommandGraphTimingReport,
  GPUGraphBufferDescriptor,
  GPUGraphBufferUsage,
  GPUGraphBufferUse,
  GPUGraphExternalTextureBinding,
  GPUGraphExternalTextureDescriptor,
  GPUGraphExternalTextureUse,
  GPUGraphFrameTextureBinding,
  GPUGraphImportedBuffer,
  GPUGraphImportedTexture,
  GPUGraphRenderPassAttachments,
  GPUGraphResourceUse,
  GPUGraphTextureAspect,
  GPUGraphTextureAllocationDescriptor,
  GPUGraphTextureDimension,
  GPUGraphTextureUsage,
  GPUGraphTextureUse,
  GPUGraphTextureViewProps
} from './gpu-command-graph-types';

/** Per-submission limits for a resumable command-graph execution. */
export type GPUCommandGraphExecutionBudget = {
  /** Maximum statically estimated shader invocations encoded in one step. */
  maximumInvocationCount: number;
  /** Optional hard cap on graph nodes encoded in one step. */
  maximumNodeCount?: number;
  /** Optional hard cap on commands encoded in one step. */
  maximumCommandCount?: number;
  /** Optional upper bound on bytes read by nodes encoded in one step. */
  maximumReadByteLength?: number;
  /** Optional upper bound on bytes written by nodes encoded in one step. */
  maximumWriteByteLength?: number;
};

/** Scheduling urgency attached to a resumable graph invocation. */
export type GPUCommandGraphExecutionLatencyPriority = 'interactive' | 'normal' | 'background';

/** Whether intermediate coherent-result boundaries should become separate publication steps. */
export type GPUCommandGraphExecutionPublicationPolicy = 'final' | 'progressive';

/** Scheduling policy for one immutable resumable execution plan. */
export type GPUCommandGraphExecutionOptions = {
  /** Start a new encoding step before this scheduled node, even when budget remains. */
  breakBeforeNode?: string;
  /** Urgency exposed to application schedulers and adaptive budget controllers. Default `normal`. */
  latencyPriority?: GPUCommandGraphExecutionLatencyPriority;
  /** Whether declared intermediate result boundaries should be surfaced. Default `final`. */
  publicationPolicy?: GPUCommandGraphExecutionPublicationPolicy;
};

/** Static workload totals for one dependency-ordered execution-plan step. */
export type GPUCommandGraphExecutionPlanStep = {
  /** Zero-based step index. */
  stepIndex: number;
  /** First scheduled node included in this step. */
  firstNodeIndex: number;
  /** Scheduled node index immediately after this step. */
  nextNodeIndex: number;
  /** Number of scheduled nodes included in this step. */
  nodeCount: number;
  /** Sum of direct and indirect commands annotated for this step. */
  commandCount: number;
  /** Sum of static shader-invocation bounds for this step. */
  maximumInvocationCount: number;
  /** Sum of static read-byte bounds for this step. */
  readByteLength: number;
  /** Sum of static write-byte bounds for this step. */
  writeByteLength: number;
  /** Number of conditionally executed nodes in this step. */
  conditionalNodeCount: number;
  /** Whether one indivisible node exceeds at least one requested budget. */
  exceedsBudget: boolean;
  /** Scheduling urgency inherited from the execution plan. */
  latencyPriority: GPUCommandGraphExecutionLatencyPriority;
  /** Coherent results that become safe after this step completes on the GPU queue. */
  publications: readonly Readonly<GPUCommandGraphNodePublication>[];
  /** Whether an application may publish new results after this step completes. */
  publishable: boolean;
};

/** Immutable dry-run plan for one resumable graph invocation. */
export type GPUCommandGraphExecutionPlan = {
  /** Total number of scheduled nodes. */
  nodeCount: number;
  /** Number of nodes carrying at least one workload estimate. */
  annotatedNodeCount: number;
  /** Number of nodes controlled by CPU or GPU state. */
  conditionalNodeCount: number;
  /** Number of bounded queue submissions required by the static plan. */
  stepCount: number;
  /** Sum of commands across the complete graph. */
  commandCount: number;
  /** Sum of shader-invocation upper bounds across the complete graph. */
  maximumInvocationCount: number;
  /** Sum of read-byte upper bounds across the complete graph. */
  readByteLength: number;
  /** Sum of write-byte upper bounds across the complete graph. */
  writeByteLength: number;
  /** Number of indivisible steps exceeding at least one requested budget. */
  oversizedStepCount: number;
  /** Scheduling urgency attached to every step. */
  latencyPriority: GPUCommandGraphExecutionLatencyPriority;
  /** Intermediate-result publication policy used to create this plan. */
  publicationPolicy: GPUCommandGraphExecutionPublicationPolicy;
  /** Number of declared coherent results surfaced by planned steps. */
  publicationCount: number;
  /** Dependency-ordered submission steps. */
  steps: readonly Readonly<GPUCommandGraphExecutionPlanStep>[];
};

/** Result of encoding one bounded step of a resumable command-graph execution. */
export type GPUCommandGraphExecutionStep = GPUCommandGraphExecutionPlanStep & {
  /** Encoding statistics for the nodes recorded by this step. */
  encoding: GPUCommandGraphEncoding;
  /** Fraction of scheduled nodes encoded so far. */
  progress: number;
  /** Whether every graph node has now been encoded exactly once. */
  completed: boolean;
  /** Fraction of planned submissions covered by the most recent safe publication. */
  publishedProgress: number;
};

type EncodeGPUCommandGraphNodeRange<Parameters> = (
  commandEncoder: CommandEncoder,
  options: GPUCommandGraphEncodeOptions<Parameters>,
  firstNodeIndex: number,
  nextNodeIndex: number
) => GPUCommandGraphEncoding;

/**
 * Cursor over one dependency-ordered graph execution.
 *
 * Each call records a contiguous node range whose annotated invocation bounds fit the requested
 * budget. A node remains atomic, so operations opt into finer scheduling by contributing bounded
 * partition nodes. Submitting steps to the same device queue preserves graph order across frames.
 */
export class GPUCommandGraphExecution<Parameters = void> {
  /** Total number of scheduled graph nodes in this execution. */
  readonly nodeCount: number;
  /** Per-step scheduling budget. */
  readonly budget: Readonly<GPUCommandGraphExecutionBudget>;
  /** Immutable dry-run plan used by this execution. */
  readonly plan: Readonly<GPUCommandGraphExecutionPlan>;

  private readonly encodeNodeRange: EncodeGPUCommandGraphNodeRange<Parameters>;
  private nextStepIndex = 0;
  private currentPublishedProgress = 0;

  /** @internal */
  constructor(props: {
    plan: GPUCommandGraphExecutionPlan;
    budget: GPUCommandGraphExecutionBudget;
    encodeNodeRange: EncodeGPUCommandGraphNodeRange<Parameters>;
  }) {
    validateGPUCommandGraphExecutionBudget(props.budget);
    this.plan = props.plan;
    this.nodeCount = props.plan.nodeCount;
    this.budget = Object.freeze({...props.budget});
    this.encodeNodeRange = props.encodeNodeRange;
  }

  /** Whether every scheduled node has been encoded. */
  get completed(): boolean {
    return this.nextStepIndex >= this.plan.stepCount;
  }

  /** Fraction of scheduled nodes already encoded. */
  get progress(): number {
    return this.plan.stepCount === 0 ? 1 : this.nextStepIndex / this.plan.stepCount;
  }

  /** Fraction of planned submissions whose results have reached a declared safe boundary. */
  get publishedProgress(): number {
    return this.currentPublishedProgress;
  }

  /** Records the next dependency-ordered step without finishing or submitting its encoder. */
  encodeNext(
    commandEncoder: CommandEncoder,
    options: GPUCommandGraphEncodeOptions<Parameters>
  ): GPUCommandGraphExecutionStep {
    if (this.completed) {
      throw new Error('GPUCommandGraph execution has already completed');
    }
    const plannedStep = this.plan.steps[this.nextStepIndex];
    const encoding = this.encodeNodeRange(
      commandEncoder,
      options,
      plannedStep.firstNodeIndex,
      plannedStep.nextNodeIndex
    );
    this.nextStepIndex++;
    if (plannedStep.publishable) this.currentPublishedProgress = this.progress;
    return {
      ...plannedStep,
      encoding,
      progress: this.progress,
      completed: this.completed,
      publishedProgress: this.publishedProgress
    };
  }
}

type GPUCommandGraphExecutionCost = {
  nodeCount: number;
  commandCount: number;
  maximumInvocationCount: number;
  readByteLength: number;
  writeByteLength: number;
  conditionalNodeCount: number;
};

/** Creates a device-independent bounded-submission plan from one compiled graph preflight. */
export function getGPUCommandGraphExecutionPlan(
  preflight: Pick<GPUCommandGraphPreflightReport, 'nodes' | 'annotatedNodeCount'>,
  budget: GPUCommandGraphExecutionBudget,
  options: GPUCommandGraphExecutionOptions = {}
): GPUCommandGraphExecutionPlan {
  validateGPUCommandGraphExecutionBudget(budget);
  const latencyPriority = options.latencyPriority ?? 'normal';
  const publicationPolicy = options.publicationPolicy ?? 'final';
  if (!['interactive', 'normal', 'background'].includes(latencyPriority)) {
    throw new Error(`GPUCommandGraph execution latency priority "${latencyPriority}" is invalid`);
  }
  if (!['final', 'progressive'].includes(publicationPolicy)) {
    throw new Error(
      `GPUCommandGraph execution publication policy "${publicationPolicy}" is invalid`
    );
  }
  const nodes = preflight.nodes;
  if (
    options.breakBeforeNode !== undefined &&
    !nodes.some(node => node.id === options.breakBeforeNode)
  ) {
    throw new Error(`Unknown execution boundary "${options.breakBeforeNode}"`);
  }
  const steps: Readonly<GPUCommandGraphExecutionPlanStep>[] = [];
  let nextNodeIndex = 0;
  while (nextNodeIndex < nodes.length) {
    const firstNodeIndex = nextNodeIndex;
    let cost = getEmptyGPUCommandGraphExecutionCost();
    while (nextNodeIndex < nodes.length) {
      const nextCost = addGPUCommandGraphExecutionCost(cost, nodes[nextNodeIndex]);
      if (
        nextNodeIndex > firstNodeIndex &&
        (nodes[nextNodeIndex].id === options.breakBeforeNode ||
          exceedsGPUCommandGraphExecutionBudget(nextCost, budget))
      ) {
        break;
      }
      cost = nextCost;
      nextNodeIndex++;
      if (publicationPolicy === 'progressive' && nodes[nextNodeIndex - 1].publication) break;
      if (reachesGPUCommandGraphExecutionBudget(cost, budget)) break;
    }
    const publications =
      publicationPolicy === 'progressive'
        ? Object.freeze(
            nodes
              .slice(firstNodeIndex, nextNodeIndex)
              .flatMap(node => (node.publication ? [node.publication] : []))
          )
        : Object.freeze([] as Readonly<GPUCommandGraphNodePublication>[]);
    const completed = nextNodeIndex === nodes.length;
    steps.push(
      Object.freeze({
        stepIndex: steps.length,
        firstNodeIndex,
        nextNodeIndex,
        ...cost,
        exceedsBudget: exceedsGPUCommandGraphExecutionBudget(cost, budget),
        latencyPriority,
        publications,
        publishable: completed || publications.length > 0
      })
    );
  }
  const totalCost = nodes.reduce(
    (cost, node) => addGPUCommandGraphExecutionCost(cost, node),
    getEmptyGPUCommandGraphExecutionCost()
  );
  return Object.freeze({
    ...totalCost,
    annotatedNodeCount: preflight.annotatedNodeCount,
    stepCount: steps.length,
    oversizedStepCount: steps.filter(step => step.exceedsBudget).length,
    latencyPriority,
    publicationPolicy,
    publicationCount: steps.reduce((count, step) => count + step.publications.length, 0),
    steps: Object.freeze(steps)
  });
}

function getEmptyGPUCommandGraphExecutionCost(): GPUCommandGraphExecutionCost {
  return {
    nodeCount: 0,
    commandCount: 0,
    maximumInvocationCount: 0,
    readByteLength: 0,
    writeByteLength: 0,
    conditionalNodeCount: 0
  };
}

function addGPUCommandGraphExecutionCost(
  cost: GPUCommandGraphExecutionCost,
  node: GPUCommandGraphNodePreflight
): GPUCommandGraphExecutionCost {
  return {
    nodeCount: cost.nodeCount + 1,
    commandCount: cost.commandCount + node.commandCount,
    maximumInvocationCount: cost.maximumInvocationCount + node.maximumInvocationCount,
    readByteLength: cost.readByteLength + node.readByteLength,
    writeByteLength: cost.writeByteLength + node.writeByteLength,
    conditionalNodeCount: cost.conditionalNodeCount + (node.condition ? 1 : 0)
  };
}

function exceedsGPUCommandGraphExecutionBudget(
  cost: GPUCommandGraphExecutionCost,
  budget: GPUCommandGraphExecutionBudget
): boolean {
  return (
    cost.maximumInvocationCount > budget.maximumInvocationCount ||
    (budget.maximumNodeCount !== undefined && cost.nodeCount > budget.maximumNodeCount) ||
    (budget.maximumCommandCount !== undefined && cost.commandCount > budget.maximumCommandCount) ||
    (budget.maximumReadByteLength !== undefined &&
      cost.readByteLength > budget.maximumReadByteLength) ||
    (budget.maximumWriteByteLength !== undefined &&
      cost.writeByteLength > budget.maximumWriteByteLength)
  );
}

function reachesGPUCommandGraphExecutionBudget(
  cost: GPUCommandGraphExecutionCost,
  budget: GPUCommandGraphExecutionBudget
): boolean {
  return (
    cost.maximumInvocationCount >= budget.maximumInvocationCount ||
    (budget.maximumNodeCount !== undefined && cost.nodeCount >= budget.maximumNodeCount) ||
    (budget.maximumCommandCount !== undefined && cost.commandCount >= budget.maximumCommandCount) ||
    (budget.maximumReadByteLength !== undefined &&
      cost.readByteLength >= budget.maximumReadByteLength) ||
    (budget.maximumWriteByteLength !== undefined &&
      cost.writeByteLength >= budget.maximumWriteByteLength)
  );
}

function validateGPUCommandGraphExecutionBudget(budget: GPUCommandGraphExecutionBudget): void {
  const limits = [
    ['maximumInvocationCount', budget.maximumInvocationCount],
    ['maximumNodeCount', budget.maximumNodeCount],
    ['maximumCommandCount', budget.maximumCommandCount],
    ['maximumReadByteLength', budget.maximumReadByteLength],
    ['maximumWriteByteLength', budget.maximumWriteByteLength]
  ] as const;
  for (const [name, value] of limits) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) {
      throw new Error(`GPUCommandGraph execution ${name} must be a positive safe integer`);
    }
  }
}

type CachedTextureView = {
  logicalView: GPUGraphTextureView;
  texture: Texture;
  view: TextureView;
  frameId?: number;
};

type CachedFramebuffer = {
  nodeId: string;
  colorAttachments: TextureView[];
  depthStencilAttachment?: TextureView;
  framebuffer: Framebuffer;
};

type GPUCommandGraphNodeTimestamp = {
  querySet: QuerySet;
  snapshot?: ReturnType<NonNullable<CommandEncoder['captureTimestampQuerySet']>>;
  beginIndex: number;
  endIndex: number;
};

type EncodedGPUCommandGraphNode = {
  stats: GPUCommandGraphNodeEncodingStats;
  timestamp?: GPUCommandGraphNodeTimestamp;
};

type GPUIndirectConditionalComputePass = {
  computePass: ComputePass;
  assertDispatched: () => void;
};

/** Redirects one direct dispatch to a GPU-written indirect command without exposing a fake skip. */
function makeGPUIndirectConditionalComputePass(
  computePass: ComputePass,
  indirectBuffer: Buffer,
  indirectByteOffset: number,
  nodeId: string
): GPUIndirectConditionalComputePass {
  let dispatchCount = 0;
  const conditionalPass = new Proxy(computePass, {
    get(target, property) {
      if (property === 'dispatch') {
        return () => {
          if (dispatchCount > 0) {
            throw new Error(
              `GPUCommandGraph GPU-conditional compute node "${nodeId}" must encode exactly one dispatch`
            );
          }
          dispatchCount++;
          target.dispatchIndirect(indirectBuffer, indirectByteOffset);
        };
      }
      if (property === 'dispatchIndirect') {
        return () => {
          throw new Error(
            `GPUCommandGraph GPU-conditional compute node "${nodeId}" must use dispatch(); the graph supplies its indirect command`
          );
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  return {
    computePass: conditionalPass,
    assertDispatched: () => {
      if (dispatchCount !== 1) {
        throw new Error(
          `GPUCommandGraph GPU-conditional compute node "${nodeId}" must encode exactly one dispatch`
        );
      }
    }
  };
}

/**
 * Synchronous encoding statistics plus optional explicit GPU timing readback.
 *
 * Creating this result never maps a buffer, submits commands, or waits for the GPU. Call
 * `readTimings()` and `readResource()` only after the caller submits the encoded command buffer.
 * Resource reads inspect current allocations and may submit separate diagnostic copies.
 */
export class GPUCommandGraphEncoding {
  /** CPU encoding statistics available immediately after `encode()`. */
  readonly stats: GPUCommandGraphEncodingStats;
  /** Whether at least one render or compute node recorded a GPU timestamp pair. */
  readonly canReadGPUTimings: boolean;

  private readonly nodes: EncodedGPUCommandGraphNode[];

  /** @internal */
  constructor(
    nodes: EncodedGPUCommandGraphNode[],
    cpuEncodeTimeMilliseconds: number,
    computePassCount = nodes.filter(
      node => node.stats.type === 'compute' && node.stats.condition?.outcome !== 'skipped'
    ).length,
    cpuEncodeStartTimeMilliseconds?: number,
    cpuEncodeEndTimeMilliseconds?: number,
    readonly readResource?: (nodeId: string, resourceIndex: number) => Promise<GPUResourcePreview>
  ) {
    this.nodes = nodes;
    this.canReadGPUTimings = nodes.some(node => node.timestamp !== undefined);
    const executedNodes = nodes.filter(node => node.stats.condition?.outcome !== 'skipped');
    const computeNodeCount = executedNodes.filter(node => node.stats.type === 'compute').length;
    this.stats = {
      cpuEncodeTimeMilliseconds,
      cpuEncodeStartTimeMilliseconds,
      cpuEncodeEndTimeMilliseconds,
      nodeCount: executedNodes.length,
      skippedNodeCount: nodes.length - executedNodes.length,
      computePassCount,
      coalescedComputeNodeCount: computeNodeCount - computePassCount,
      timestampedNodeCount: nodes.filter(node => node.timestamp !== undefined).length,
      nodes: nodes.map(node => node.stats)
    };
  }

  /**
   * Explicitly reads available per-pass GPU timestamp pairs after submission.
   *
   * Copy nodes currently report CPU encoding cost only because the portable command-encoder API
   * does not expose standalone timestamp writes.
   */
  async readTimings(): Promise<GPUCommandGraphTimingReport> {
    const nodes: GPUCommandGraphNodeTiming[] = await Promise.all(
      this.nodes.map(async ({stats, timestamp}) => {
        if (!timestamp) {
          return {...stats};
        }
        const {querySet, snapshot, beginIndex, endIndex} = timestamp;
        if (querySet.device.type !== 'webgpu') {
          return {
            ...stats,
            gpuTimeMilliseconds: await querySet.readTimestampDuration(beginIndex, endIndex)
          };
        }
        const results = await (snapshot ?? querySet).readResults({
          firstQuery: beginIndex,
          queryCount: endIndex - beginIndex + 1
        });
        const startTime = results[0];
        const endTime = results[results.length - 1];
        return {
          ...stats,
          gpuStartTimeMilliseconds: Number(startTime) / 1e6,
          gpuEndTimeMilliseconds: Number(endTime) / 1e6,
          gpuTimeMilliseconds: Number(endTime - startTime) / 1e6
        };
      })
    );
    const timestampedNodes = nodes.filter(node => node.gpuTimeMilliseconds !== undefined);
    const spans = nodes.filter(node => node.gpuStartTimeMilliseconds !== undefined);
    const correlations = this.nodes.flatMap(node =>
      node.timestamp?.snapshot?.clockCorrelation ? [node.timestamp.snapshot.clockCorrelation] : []
    );
    const clockCorrelation = correlations.sort(
      (first, second) => first.uncertaintyMilliseconds - second.uncertaintyMilliseconds
    )[0];
    return {
      ...(clockCorrelation ? {clockCorrelation} : {}),
      cpuEncodeStartTimeMilliseconds: this.stats.cpuEncodeStartTimeMilliseconds,
      cpuEncodeEndTimeMilliseconds: this.stats.cpuEncodeEndTimeMilliseconds,
      ...(spans.length > 0
        ? {
            gpuStartTimeMilliseconds: Math.min(
              ...spans.map(node => node.gpuStartTimeMilliseconds!)
            ),
            gpuEndTimeMilliseconds: Math.max(...spans.map(node => node.gpuEndTimeMilliseconds!))
          }
        : {}),
      cpuEncodeTimeMilliseconds: this.stats.cpuEncodeTimeMilliseconds,
      ...(timestampedNodes.length > 0
        ? {
            gpuTimeMilliseconds: timestampedNodes.reduce(
              (total, node) => total + (node.gpuTimeMilliseconds ?? 0),
              0
            )
          }
        : {}),
      nodes
    };
  }
}

type GPUCommandGraphContributionSource<Result extends object = object> = {
  [gpuCommandGraphContribution](...args: never[]): GPUCommandGraphContribution<Result>;
};

type GPUCommandGraphContributionEntry = {
  contributor: GPUCommandGraphContributionSource;
  contribution: GPUCommandGraphContribution;
};

/**
 * Declarative WebGPU command graph with explicit resource access and ownership.
 *
 * The graph compiles resource hazards, transient lifetimes, and node resources,
 * but encoding and submission remain controlled by the application.
 */
/** @internal Shared resource planner and executor builder used by SimpleGraph render passes. */
export class GPUCommandGraphBuilder<Parameters = void> {
  /** Device that owns compilation and transient resources. */
  readonly device: Device;
  /** Identifier used as a prefix for graph-owned GPU resources. */
  readonly id: string;
  /** Optional adapter-local equivalent-kernel selector shared by graph contributors. */
  readonly autotuner?: GPUCommandGraphAutotuner;

  private readonly buffers = new Map<string, GPUGraphBufferHandle>();
  private readonly textures = new Map<string, GPUGraphTextureHandle>();
  private readonly externalTextures = new Map<string, GPUGraphExternalTextureHandle>();
  private readonly importedBufferHandles = new Map<Buffer, GPUGraphBufferHandle>();
  private readonly dynamicBufferHandles = new Map<DynamicBuffer, GPUGraphBufferHandle>();
  private readonly nodes: GPUCommandGraphNode<Parameters>[] = [];
  private readonly nodeIds = new Set<string>();
  private contributions = new Map<string, GPUCommandGraphContributionEntry | undefined>();
  private compiled = false;
  private destroyed = false;

  /**
   * Creates a mutable graph definition.
   *
   * @param device Device used to compile and execute the graph.
   * @param props Optional graph identity and generic adaptive-kernel selector.
   */
  constructor(device: Device, props: {id?: string; autotuner?: GPUCommandGraphAutotuner} = {}) {
    assertDeviceAvailable(device, 'construction');
    this.device = device;
    this.id = props.id ?? 'gpu-command-graph';
    this.autotuner = props.autotuner;
  }

  /**
   * Declares a caller-owned buffer that can be supplied now or for each encoding.
   *
   * Represent one physical buffer with one logical handle whenever a graph access may write to
   * it. Distinct active imported handles may share a physical buffer only when every graph access
   * is read-only because write hazards are tracked by handle identity.
   *
   * @param descriptor Required capacity and usage.
   * @param defaultBuffer Optional default binding used when an encoding supplies no override.
   * @returns An opaque logical handle used by graph nodes and data views.
   */
  importBuffer(
    descriptor: GPUGraphBufferDescriptor,
    defaultBuffer?: GPUGraphImportedBuffer
  ): GPUGraphBufferHandle {
    this.assertMutable();
    validateGraphBufferDescriptor(descriptor, this.device);
    if (defaultBuffer) {
      validateImportedBuffer(defaultBuffer, descriptor, this.device);
    }
    const handle = this.addBuffer(new GPUGraphBufferHandle(this, descriptor, false, defaultBuffer));
    if (defaultBuffer) {
      const coreBuffer = getCoreBuffer(defaultBuffer);
      if (!this.importedBufferHandles.has(coreBuffer)) {
        this.importedBufferHandles.set(coreBuffer, handle);
      }
      if (defaultBuffer instanceof DynamicBuffer && !this.dynamicBufferHandles.has(defaultBuffer)) {
        this.dynamicBufferHandles.set(defaultBuffer, handle);
      }
    }
    return handle;
  }

  /**
   * Declares one graph-owned scratch buffer.
   *
   * Compatible transient buffers with disjoint compiled lifetimes may share a physical allocation.
   */
  createTransientBuffer(descriptor: GPUGraphBufferDescriptor): GPUGraphBufferHandle {
    this.assertMutable();
    validateGraphBufferDescriptor(descriptor, this.device);
    return this.addBuffer(new GPUGraphBufferHandle(this, descriptor, true));
  }

  /** Choose a compiler-owned resource name without treating diagnostic labels as unique. @internal */
  getUniqueResourceId(label: string): string {
    let id = label;
    let suffix = 1;
    while (this.buffers.has(id) || this.textures.has(id) || this.externalTextures.has(id)) {
      id = `${label}-${suffix++}`;
    }
    return id;
  }

  /**
   * Creates one typed range over a graph buffer.
   *
   * The view is non-owning. Its layout is validated against the logical buffer capacity.
   */
  createDataView<T extends GPUVectorFormat>(
    buffer: GPUGraphBufferHandle,
    props: {
      format: T;
      length: number;
      byteOffset?: number;
      byteStride?: number;
      rowByteLength?: number;
      /** Borrowed CPU validity metadata, with one bit per view row. */
      nullBitmap?: Uint8Array;
    }
  ): GPUGraphDataView<T> {
    this.assertBuffer(buffer);
    const formatInfo = getGPUVectorFormatInfo(props.format);
    const byteOffset = props.byteOffset ?? 0;
    const rowByteLength = props.rowByteLength ?? formatInfo.byteLength;
    const byteStride = props.byteStride ?? rowByteLength;
    validateGraphDataView(buffer, {
      length: props.length,
      byteOffset,
      byteStride,
      rowByteLength
    });
    return new GPUGraphDataView(buffer, {
      format: props.format,
      length: props.length,
      byteOffset,
      byteStride,
      rowByteLength,
      nullBitmap: props.nullBitmap
    });
  }

  /**
   * Imports one borrowed `GPUData` chunk and returns a typed view preserving its layout.
   *
   * The graph never destroys the imported buffer.
   */
  importGPUData<T extends GPUVectorFormat>(id: string, data: GPUData<T>): GPUGraphDataView<T> {
    return this.importGPUDataView(id, data);
  }

  /**
   * Imports all chunks of one fixed-width `GPUVector` without packing them.
   *
   * Shared physical buffers map to one graph handle while each chunk retains its own offset and
   * layout. Interleaved and variable-length vectors are rejected.
   */
  importGPUVector<T extends GPUVectorFormat>(
    id: string,
    vector: GPUVectorLike<T>
  ): GPUGraphVectorView<T> {
    if (vector.bufferLayout) {
      throw new Error(`GPUCommandGraph import "${id}" does not accept interleaved GPUVector data`);
    }
    const format = vector.format ?? vector.data[0]?.format;
    if (!format) {
      throw new Error(`GPUCommandGraph import "${id}" requires GPUVector.format`);
    }
    if (isVertexListGPUVectorFormat(format) || isValueListGPUVectorFormat(format)) {
      throw new Error(`GPUCommandGraph import "${id}" requires a fixed-width GPUVector format`);
    }
    const formatInfo = getGPUVectorFormatInfo(format);
    const data = vector.data.map((chunk, chunkIndex) => {
      if (chunk.format !== format) {
        throw new Error(`GPUCommandGraph import "${id}" requires matching GPUVector chunk formats`);
      }
      const chunkId = vector.data.length === 1 ? id : `${id}-chunk-${chunkIndex}`;
      return this.importGPUDataView(chunkId, chunk);
    });
    return new GPUGraphVectorView({
      id,
      name: vector.name ?? id,
      format,
      length: vector.length,
      valueLength:
        vector.valueLength ?? vector.data.reduce((sum, chunk) => sum + chunk.valueLength, 0),
      stride:
        vector.stride ??
        vector.data[0]?.stride ??
        formatInfo.components * (formatInfo.listSize ?? 1),
      byteStride: vector.byteStride ?? data[0]?.byteStride ?? formatInfo.byteLength,
      rowByteLength: vector.rowByteLength ?? data[0]?.rowByteLength ?? formatInfo.byteLength,
      data
    });
  }

  /**
   * Declares a caller-owned fixed-size texture supplied now or while encoding.
   *
   * Replacements must exactly match format, dimension, extent, mip count, and sample count.
   */
  importTexture<Format extends TextureFormat>(
    descriptor: GPUGraphTextureAllocationDescriptor<Format>,
    defaultTexture?: GPUGraphImportedTexture
  ): GPUGraphTextureHandle<Format> {
    this.assertMutable();
    const normalizedDescriptor = normalizeGraphTextureDescriptor(descriptor, this.device);
    if (defaultTexture) {
      validateImportedTexture(defaultTexture, normalizedDescriptor, this.device);
    }
    return this.addTexture(
      new GPUGraphTextureHandle(this, normalizedDescriptor, false, defaultTexture)
    );
  }

  /**
   * Declares a caller-acquired texture that is valid for exactly one numbered encoding frame.
   *
   * Frame textures have no default and must be supplied through `encode({frameTextures})` with a
   * strictly increasing frame ID. The graph borrows but never acquires, presents, or destroys them.
   */
  importFrameTexture<Format extends TextureFormat>(
    descriptor: GPUGraphTextureAllocationDescriptor<Format>
  ): GPUGraphTextureHandle<Format> {
    this.assertMutable();
    const normalizedDescriptor = normalizeGraphTextureDescriptor(descriptor, this.device);
    return this.addTexture(
      new GPUGraphTextureHandle(this, normalizedDescriptor, false, undefined, true)
    );
  }

  /**
   * Declares a sampled external image that must be replaced for every numbered encoding frame.
   *
   * Media scheduling and acquisition remain caller-owned. The graph borrows each fresh binding
   * for one encoding and never destroys it.
   */
  importExternalTexture(
    descriptor: GPUGraphExternalTextureDescriptor
  ): GPUGraphExternalTextureHandle {
    this.assertMutable();
    validateGraphExternalTextureDescriptor(descriptor, this.device);
    return this.addExternalTexture(new GPUGraphExternalTextureHandle(this, descriptor));
  }

  /**
   * Declares one graph-owned fixed-size transient texture.
   *
   * Descriptor-compatible textures with disjoint compiled lifetimes may share an allocation.
   */
  createTransientTexture<Format extends TextureFormat>(
    descriptor: GPUGraphTextureAllocationDescriptor<Format>
  ): GPUGraphTextureHandle<Format> {
    this.assertMutable();
    const normalizedDescriptor = normalizeGraphTextureDescriptor(descriptor, this.device);
    return this.addTexture(new GPUGraphTextureHandle(this, normalizedDescriptor, true));
  }

  /**
   * Creates one logical mip, layer, and aspect range over a graph texture.
   *
   * The normalized range is used for texture hazard inference and concrete view creation.
   */
  createTextureView<Format extends TextureFormat>(
    texture: GPUGraphTextureHandle<Format>,
    props: GPUGraphTextureViewProps = {}
  ): GPUGraphTextureView<Format> {
    this.assertTexture(texture);
    const normalizedProps = normalizeGraphTextureView(texture, props);
    return new GPUGraphTextureView(texture, normalizedProps);
  }

  /** Expands groups and primitives, scheduling concrete command nodes in depth-first order. */
  add(node: GPUCommandGraphEntry<Parameters>): this;
  /** Adds configured work and takes ownership of its contribution. */
  add<Options extends {id: string}>(
    contributor: GPUCommandGraphContributor<Parameters, Options>,
    options: Options
  ): this;
  add<Options extends {id: string}>(
    ...args:
      | [GPUCommandGraphEntry<Parameters>]
      | [GPUCommandGraphContributor<Parameters, Options>, Options]
  ): this {
    this.assertMutable();
    if (args.length === 2) {
      this.addContribution(...args);
      return this;
    }
    const [node] = args;
    if ('getNodes' in node) {
      for (const child of node.getNodes()) this.add(child);
    } else if ('getCommandNodes' in node) {
      for (const child of node.getCommandNodes(this)) this.add(child);
    } else if ('command' in node || 'type' in node) {
      addGPUCommandNode(this, node);
    } else {
      for (const child of node) this.add(child);
    }
    return this;
  }

  /**
   * Gets a borrowed contribution result before compilation. Pass the same definition or query
   * passed to add() to check its identity and infer the result type.
   */
  getContribution<Result extends object>(
    id: string,
    contributor?: GPUCommandGraphContributionSource<Result>
  ): Result {
    this.assertMutable();
    const entry = this.contributions.get(id);
    if (!entry) throw new Error(`Unknown GPU command graph contribution "${id}"`);
    if (contributor && entry.contributor !== contributor) {
      throw new Error(`GPU command graph contribution "${id}" has a different contributor`);
    }
    return entry.contribution.result as Result;
  }

  /** Releases contributions if the builder is abandoned before compilation. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const contributions = this.contributions;
    this.contributions = new Map();
    destroyGraphContributions(Array.from(contributions.values(), entry => entry?.contribution));
  }

  /** Releases resources still owned by this builder at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  private addContribution<Options extends {id: string}>(
    contributor: GPUCommandGraphContributor<Parameters, Options>,
    options: Options
  ): void {
    const {id} = options;
    if (!id || this.contributions.has(id)) {
      throw new Error(`Invalid or duplicate GPU command graph contribution ID "${id}"`);
    }
    const workCount = this.getDeclaredWorkCount();
    this.contributions.set(id, undefined);
    try {
      const contribution = contributor[gpuCommandGraphContribution](this, options);
      if (this.destroyed) {
        contribution.destroy?.();
        throw new Error('GPU command graph was destroyed while adding a contribution');
      }
      this.contributions.set(id, {contributor, contribution});
    } catch (error) {
      this.contributions.delete(id);
      // A partial contribution can leave nodes referencing resources it already released.
      if (workCount !== this.getDeclaredWorkCount()) this.destroy();
      throw error;
    }
  }

  private getDeclaredWorkCount(): number {
    return (
      this.nodes.length +
      this.buffers.size +
      this.textures.size +
      this.externalTextures.size +
      this.contributions.size
    );
  }

  private beginCompilation(): GPUCommandGraphContribution[] {
    this.assertMutable();
    const contributions = Array.from(this.contributions.values(), entry => entry?.contribution);
    if (!contributions.every(contribution => contribution !== undefined))
      throw new Error('Cannot compile a command graph while adding a contribution');
    this.compiled = true;
    this.contributions.clear();
    return contributions;
  }

  /**
   * Adds a compute node.
   *
   * The graph opens and closes the compute pass; the compiled executable only records commands.
   * Declared resource uses participate in automatic dependency inference.
   */
  addComputePass(node: Omit<GPUCommandGraphComputeNode<Parameters>, 'type'>): void {
    this.addNode({...node, type: 'compute'});
  }

  /**
   * Adds a render node.
   *
   * Graph attachments are validated, added to the node's resource uses, and resolved to a cached
   * framebuffer at encode time. The graph opens and closes the render pass.
   */
  addRenderPass(node: Omit<GPUCommandGraphRenderNode<Parameters>, 'type'>): void {
    if (
      this.device.type !== 'webgpu' &&
      node.inputs
        ?.getResourceUses()
        .some(use => 'buffer' in use && use.usage.startsWith('storage-'))
    ) {
      throw new Error('Storage render inputs require WebGPU');
    }
    if (node.attachments) {
      this.validateRenderAttachments(node.id, node.attachments);
    }
    const attachmentUses: GPUGraphTextureUse[] = node.attachments
      ? [
          ...node.attachments.colorAttachments.map(texture => ({
            texture,
            usage: 'render-attachment' as const
          })),
          ...(node.attachments.resolveTargets ?? [])
            .filter((texture): texture is GPUGraphTextureView => texture !== null)
            .map(texture => ({texture, usage: 'render-attachment' as const})),
          ...(node.attachments.depthStencilAttachment
            ? [
                {
                  texture: node.attachments.depthStencilAttachment,
                  usage: 'render-attachment' as const
                }
              ]
            : [])
        ]
      : [];
    this.addNode({
      ...node,
      resources: [
        ...(node.resources ?? []),
        ...(node.inputs?.getResourceUses() ?? []),
        ...attachmentUses
      ],
      type: 'render'
    });
  }

  /**
   * Adds a copy or pass-independent node.
   *
   * Its executable records directly into the caller-owned command encoder.
   */
  addCopyPass(node: Omit<GPUCommandGraphCopyNode<Parameters>, 'type'>): void {
    this.addNode({...node, type: 'copy'});
  }

  /**
   * Compiles scheduling, transient allocations, and executable node resources.
   *
   * Compilation freezes this graph. A graph can be compiled only once.
   *
   * @returns An executable graph that owns compiled node state and transient allocations.
   */
  compile(options: GPUCommandGraphCompileOptions = {}): CompiledGPUCommandGraph<Parameters> {
    const contributions = this.beginCompilation();
    try {
      assertDeviceAvailable(this.device, 'compilation');
      return new CompiledGPUCommandGraph(
        compileGPUCommandGraph({
          device: this.device,
          id: this.id,
          buffers: this.buffers,
          textures: this.textures,
          externalTextures: this.externalTextures,
          nodes: this.nodes,
          kernelMetadata: options.kernelMetadata
        }),
        contributions
      );
    } catch (error) {
      destroyGraphContributions(contributions);
      throw error;
    }
  }

  /**
   * Compiles graph resources with asynchronous backend pipeline creation.
   *
   * Every node's asynchronous compile callback is started before compilation waits for any one
   * node. This lets independent WebGPU pipelines compile concurrently. Nodes that do not provide
   * an asynchronous callback use their existing synchronous compile callback.
   *
   * Compilation freezes this graph immediately. A graph can be compiled only once, including when
   * asynchronous compilation rejects.
   *
   * @returns An executable graph whose pipelines are ready before the promise resolves.
   */
  async compileAsync(
    options: GPUCommandGraphCompileOptions = {}
  ): Promise<CompiledGPUCommandGraph<Parameters>> {
    const contributions = this.beginCompilation();
    try {
      assertDeviceAvailable(this.device, 'compilation');
      return new CompiledGPUCommandGraph(
        await compileGPUCommandGraphAsync({
          device: this.device,
          id: this.id,
          buffers: this.buffers,
          textures: this.textures,
          externalTextures: this.externalTextures,
          nodes: this.nodes,
          kernelMetadata: options.kernelMetadata
        }),
        contributions
      );
    } catch (error) {
      destroyGraphContributions(contributions);
      throw error;
    }
  }

  private addNode(node: GPUCommandGraphNode<Parameters>): void {
    // SimpleGraph only exposes render passes on WebGL. Compute requires WebGPU.
    if (this.device.type !== 'webgpu' && node.type !== 'render') {
      throw new Error('WebGL graphs support render passes only');
    }
    this.assertMutable();
    if (!node.id) {
      throw new Error('GPUCommandGraph node id is required');
    }
    if (this.nodeIds.has(node.id)) {
      throw new Error(`GPUCommandGraph node id "${node.id}" is already in use`);
    }
    for (const [name, value] of Object.entries(node.workload ?? {})) {
      if (name === 'operation' || name === 'variant') {
        if (typeof value !== 'string' || !value) {
          throw new Error(`GPUCommandGraph node "${node.id}" workload ${name} must be nonempty`);
        }
      } else if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw new Error(
          `GPUCommandGraph node "${node.id}" workload ${name} must be a nonnegative safe integer`
        );
      }
    }
    if (node.condition) {
      if (!node.condition.id) {
        throw new Error(`GPUCommandGraph node "${node.id}" condition id is required`);
      }
      if (node.condition.source === 'cpu') {
        if (typeof node.condition.evaluate !== 'function') {
          throw new Error(
            `GPUCommandGraph node "${node.id}" CPU condition requires an evaluate function`
          );
        }
      } else {
        const gpuCondition = node.condition;
        if (node.type !== 'compute' || gpuCondition.mode !== 'indirect') {
          throw new Error(
            `GPUCommandGraph node "${node.id}" GPU conditions require an indirect compute node`
          );
        }
        if (!gpuCondition.buffer) {
          throw new Error(
            `GPUCommandGraph node "${node.id}" GPU condition requires an indirect command buffer`
          );
        }
        this.assertBuffer(gpuCondition.buffer);
        const byteOffset = gpuCondition.byteOffset ?? 0;
        if (!Number.isSafeInteger(byteOffset) || byteOffset < 0 || byteOffset % 4 !== 0) {
          throw new Error(
            `GPUCommandGraph node "${node.id}" GPU condition byteOffset must be a nonnegative multiple of 4`
          );
        }
        if (byteOffset + 3 * UINT32_BYTE_LENGTH > gpuCondition.buffer.byteLength) {
          throw new Error(
            `GPUCommandGraph node "${node.id}" GPU condition indirect command exceeds buffer "${gpuCondition.buffer.id}"`
          );
        }
        if (
          !(node.resources ?? []).some(
            resource =>
              isGraphBufferUse(resource) &&
              getBufferHandle(resource.buffer) === gpuCondition.buffer &&
              resource.usage === 'indirect'
          )
        ) {
          node = {
            ...node,
            resources: [...(node.resources ?? []), {buffer: gpuCondition.buffer, usage: 'indirect'}]
          };
        }
      }
    }
    if (node.publication) {
      if (node.condition) {
        throw new Error(
          `GPUCommandGraph node "${node.id}" cannot combine conditional execution with a publication boundary`
        );
      }
      if (!node.publication.id) {
        throw new Error(`GPUCommandGraph node "${node.id}" publication id is required`);
      }
      if (!['partial', 'complete'].includes(node.publication.completeness)) {
        throw new Error(`GPUCommandGraph node "${node.id}" publication completeness is invalid`);
      }
    }
    for (const resource of node.resources ?? []) {
      if (isGraphBufferUse(resource)) {
        const buffer = getBufferHandle(resource.buffer);
        this.assertBuffer(buffer);
        validateBufferUseAgainstDescriptor(buffer, resource.usage);
      } else if (isGraphTextureUse(resource)) {
        const texture = getTextureHandle(resource.texture);
        this.assertTexture(texture);
        validateTextureUseAgainstDescriptor(texture, resource.usage);
        validateTextureViewForUsage(resource.texture, resource.usage);
        // WebGL sampler bindings use the underlying texture, not a selected view range.
        if (
          this.device.type === 'webgl' &&
          resource.usage === 'sampled' &&
          resource.texture instanceof GPUGraphTextureView &&
          !isDefaultGraphTextureView(resource.texture)
        ) {
          throw new Error('WebGL sampled textures require a full-resource view');
        }
      } else {
        this.assertExternalTexture(resource.externalTexture);
        if (resource.usage !== 'sampled') {
          throw new Error('GPUCommandGraph external textures support sampled access only');
        }
        if (node.type !== 'render') {
          throw new Error('GPUCommandGraph external textures can be sampled only by render nodes');
        }
      }
    }
    validateGraphNodeBufferBindingAliasing(node);
    this.nodeIds.add(node.id);
    this.nodes.push(node);
  }

  private addBuffer(buffer: GPUGraphBufferHandle): GPUGraphBufferHandle {
    if (
      this.buffers.has(buffer.id) ||
      this.textures.has(buffer.id) ||
      this.externalTextures.has(buffer.id)
    ) {
      throw new Error(`GPUCommandGraph resource id "${buffer.id}" is already in use`);
    }
    this.buffers.set(buffer.id, buffer);
    return buffer;
  }

  private addTexture<Format extends TextureFormat>(
    texture: GPUGraphTextureHandle<Format>
  ): GPUGraphTextureHandle<Format> {
    if (
      this.buffers.has(texture.id) ||
      this.textures.has(texture.id) ||
      this.externalTextures.has(texture.id)
    ) {
      throw new Error(`GPUCommandGraph resource id "${texture.id}" is already in use`);
    }
    this.textures.set(texture.id, texture);
    return texture;
  }

  private addExternalTexture(
    texture: GPUGraphExternalTextureHandle
  ): GPUGraphExternalTextureHandle {
    if (
      this.buffers.has(texture.id) ||
      this.textures.has(texture.id) ||
      this.externalTextures.has(texture.id)
    ) {
      throw new Error(`GPUCommandGraph resource id "${texture.id}" is already in use`);
    }
    this.externalTextures.set(texture.id, texture);
    return texture;
  }

  private importGPUDataView<T extends GPUVectorFormat>(
    id: string,
    data: GPUData<T>
  ): GPUGraphDataView<T> {
    if (!data.format) {
      throw new Error(`GPUCommandGraph import "${id}" requires GPUData.format`);
    }
    const coreBuffer = getCoreBuffer(data.buffer);
    const requirements = {
      byteLength: getGPUDataEndByteOffset(data),
      usage: coreBuffer.usage
    };
    let handle =
      data.buffer instanceof DynamicBuffer
        ? this.getDynamicBufferHandle(data.buffer, requirements)
        : this.getImportedBufferHandle(coreBuffer, requirements);
    if (!handle) {
      handle = this.importBuffer(
        {id, byteLength: coreBuffer.byteLength, usage: coreBuffer.usage},
        data.buffer
      );
      if (data.buffer instanceof DynamicBuffer) {
        this.dynamicBufferHandles.set(data.buffer, handle);
      } else {
        this.importedBufferHandles.set(coreBuffer, handle);
      }
    }
    return this.createDataView(handle, {
      format: data.format,
      length: data.length,
      byteOffset: data.byteOffset,
      byteStride: data.byteStride,
      rowByteLength: data.rowByteLength,
      nullBitmap: data.nullBitmap
    });
  }

  private getDynamicBufferHandle(
    buffer: DynamicBuffer,
    requirements: Pick<GPUGraphBufferDescriptor, 'byteLength' | 'usage'>
  ): GPUGraphBufferHandle | undefined {
    const cachedHandle = this.dynamicBufferHandles.get(buffer);
    if (
      cachedHandle?.defaultBuffer === buffer &&
      doesGraphBufferHandleCoverRequirements(cachedHandle, requirements)
    ) {
      return cachedHandle;
    }
    this.dynamicBufferHandles.delete(buffer);
    for (const handle of this.buffers.values()) {
      if (
        handle.defaultBuffer === buffer &&
        doesGraphBufferHandleCoverRequirements(handle, requirements)
      ) {
        this.dynamicBufferHandles.set(buffer, handle);
        return handle;
      }
    }
    return undefined;
  }

  private getImportedBufferHandle(
    buffer: Buffer,
    requirements: Pick<GPUGraphBufferDescriptor, 'byteLength' | 'usage'>
  ): GPUGraphBufferHandle | undefined {
    const cachedHandle = this.importedBufferHandles.get(buffer);
    if (
      cachedHandle?.defaultBuffer &&
      getCoreBuffer(cachedHandle.defaultBuffer) === buffer &&
      doesGraphBufferHandleCoverRequirements(cachedHandle, requirements)
    ) {
      return cachedHandle;
    }
    this.importedBufferHandles.delete(buffer);
    for (const [dynamicBuffer, handle] of this.dynamicBufferHandles) {
      if (
        dynamicBuffer.buffer === buffer &&
        doesGraphBufferHandleCoverRequirements(handle, requirements)
      ) {
        this.importedBufferHandles.set(buffer, handle);
        return handle;
      }
    }
    for (const handle of this.buffers.values()) {
      if (
        handle.defaultBuffer === buffer &&
        doesGraphBufferHandleCoverRequirements(handle, requirements)
      ) {
        this.importedBufferHandles.set(buffer, handle);
        return handle;
      }
    }
    return undefined;
  }

  private assertBuffer(buffer: GPUGraphBufferHandle): void {
    if (buffer.graph !== this || this.buffers.get(buffer.id) !== buffer) {
      throw new Error(`Graph buffer "${buffer.id}" does not belong to ${this.id}`);
    }
  }

  private assertTexture(texture: GPUGraphTextureHandle): void {
    if (texture.graph !== this || this.textures.get(texture.id) !== texture) {
      throw new Error(`Graph texture "${texture.id}" does not belong to ${this.id}`);
    }
  }

  private assertExternalTexture(texture: GPUGraphExternalTextureHandle): void {
    if (texture.graph !== this || this.externalTextures.get(texture.id) !== texture) {
      throw new Error(`Graph external texture "${texture.id}" does not belong to ${this.id}`);
    }
  }

  private assertMutable(): void {
    if (this.destroyed) throw new Error(`GPUCommandGraph "${this.id}" has been destroyed`);
    if (this.compiled) {
      throw new Error(`GPUCommandGraph "${this.id}" has already been compiled`);
    }
  }

  private validateRenderAttachments(id: string, attachments: GPUGraphRenderPassAttachments): void {
    if (attachments.colorAttachments.length === 0 && !attachments.depthStencilAttachment) {
      throw new Error(`GPUCommandGraph render node "${id}" requires at least one attachment`);
    }
    const allAttachments = [
      ...attachments.colorAttachments,
      ...(attachments.depthStencilAttachment ? [attachments.depthStencilAttachment] : [])
    ];
    for (const attachment of allAttachments) {
      this.assertTexture(attachment.texture);
      if (
        attachment.dimension !== '2d' ||
        attachment.mipLevelCount !== 1 ||
        attachment.arrayLayerCount !== 1
      ) {
        throw new Error(
          `GPUCommandGraph render node "${id}" attachments must be single-mip, single-layer 2d views`
        );
      }
    }
    const [first, ...remaining] = allAttachments;
    for (const attachment of remaining) {
      if (
        attachment.width !== first.width ||
        attachment.height !== first.height ||
        attachment.texture.samples !== first.texture.samples
      ) {
        throw new Error(
          `GPUCommandGraph render node "${id}" attachments must have matching extent and samples`
        );
      }
    }
    this.validateResolveTargets(id, attachments);
  }

  private validateResolveTargets(id: string, attachments: GPUGraphRenderPassAttachments): void {
    const resolveTargets = attachments.resolveTargets;
    if (!resolveTargets) {
      return;
    }
    if (this.device.type !== 'webgpu') {
      throw new Error(`GPUCommandGraph render node "${id}" resolve targets require WebGPU`);
    }
    if (resolveTargets.length !== attachments.colorAttachments.length) {
      throw new Error(
        `GPUCommandGraph render node "${id}" requires one resolve entry per color attachment`
      );
    }
    for (let index = 0; index < resolveTargets.length; index++) {
      const target = resolveTargets[index];
      if (!target) {
        continue;
      }
      const source = attachments.colorAttachments[index];
      this.assertTexture(target.texture);
      if (
        source.texture.samples <= 1 ||
        target.texture.samples !== 1 ||
        source.format !== target.format ||
        source.width !== target.width ||
        source.height !== target.height
      ) {
        throw new Error(
          `GPUCommandGraph render node "${id}" resolve target ${index} must match a multisampled source and be single-sampled`
        );
      }
      if (
        target.dimension !== '2d' ||
        target.aspect !== 'all' ||
        target.mipLevelCount !== 1 ||
        target.arrayLayerCount !== 1
      ) {
        throw new Error(
          `GPUCommandGraph render node "${id}" resolve targets must be single-mip, single-layer 2d color views`
        );
      }
    }
  }
}

function destroyGraphContributions(
  contributions: Iterable<GPUCommandGraphContribution | undefined>
): void {
  const errors: unknown[] = [];
  for (const contribution of Array.from(contributions).reverse()) {
    try {
      contribution?.destroy?.();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1)
    throw new AggregateError(errors, 'Command graph contribution cleanup failed');
}

/**
 * Executable, fixed-capacity command graph.
 *
 * The compiled graph owns transient allocations, compiled node state, and cached views and
 * framebuffers. Imported buffers and textures remain caller-owned.
 */
export class CompiledGPUCommandGraph<Parameters = void> {
  /** WebGPU device that owns the compiled resources. */
  readonly device: Device;
  /** Identifier inherited from the graph definition. */
  readonly id: string;
  /** Scheduling and transient-allocation statistics. */
  readonly stats: GPUCommandGraphStats;
  /** Static resource and workload bounds for application-defined preflight policy. */
  readonly preflight: GPUCommandGraphPreflightReport;
  /** Adapter capabilities and limits relevant to graph execution. */
  readonly capabilities: GPUCommandGraphCapabilities;

  private readonly buffers: Map<string, GPUGraphBufferHandle>;
  private readonly textures: Map<string, GPUGraphTextureHandle>;
  private readonly externalTextures: Map<string, GPUGraphExternalTextureHandle>;
  private readonly compiledNodes: CompiledNode<Parameters>[];
  private readonly activeImportedBufferHandles = new Set<GPUGraphBufferHandle>();
  private readonly writableImportedBufferHandles = new Set<GPUGraphBufferHandle>();
  private readonly activeImportedTextureHandles = new Set<GPUGraphTextureHandle>();
  private readonly writableImportedTextureHandles = new Set<GPUGraphTextureHandle>();
  private readonly transientBuffers: Map<GPUGraphBufferHandle, Buffer>;
  private readonly transientTextures: Map<GPUGraphTextureHandle, Texture>;
  private readonly bufferTransientAllocations: BufferTransientAllocation[];
  private readonly textureTransientAllocations: TextureTransientAllocation[];
  private readonly cachedTextureViews: CachedTextureView[] = [];
  private readonly cachedFramebuffers: CachedFramebuffer[] = [];
  private readonly lastFrameIds = new Map<GPUGraphTextureHandle, number>();
  private readonly lastExternalTextureFrameIds = new Map<GPUGraphExternalTextureHandle, number>();
  private readonly consumedExternalTextures = new WeakSet<ExternalTexture>();
  private destroyed = false;

  /** String tag used by object inspectors and developer tools. */
  get [Symbol.toStringTag](): string {
    return 'CompiledGPUCommandGraph';
  }

  /** Compact graph summary that avoids recursively printing GPU resources. */
  toString(): string {
    const state = this.destroyed ? 'destroyed' : 'active';
    return `${this[Symbol.toStringTag]}:"${this.id}":${this.stats.nodeOrder.length} nodes:${this.stats.physicalTransientResourceBytes}B transient:${state}`;
  }

  /** Compact serialization for assertion diffs and structured debug logs. */
  toJSON(): string {
    return this.toString();
  }

  /** @internal */
  constructor(
    props: GPUCommandGraphCompilation<Parameters>,
    private readonly contributions: GPUCommandGraphContribution[] = []
  ) {
    this.device = props.device;
    this.id = props.id;
    this.buffers = props.buffers;
    this.textures = props.textures;
    this.externalTextures = props.externalTextures;
    this.compiledNodes = props.compiledNodes;
    for (const {node} of this.compiledNodes) {
      for (const resource of node.resources ?? []) {
        if (isGraphBufferUse(resource)) {
          const handle = getBufferHandle(resource.buffer);
          if (!handle.transient) {
            this.activeImportedBufferHandles.add(handle);
            if (
              resource.usage === 'storage-write' ||
              resource.usage === 'storage-read-write' ||
              resource.usage === 'copy-destination'
            ) {
              this.writableImportedBufferHandles.add(handle);
            }
          }
        } else if (isGraphTextureUse(resource)) {
          const handle = getTextureHandle(resource.texture);
          if (!handle.transient) {
            this.activeImportedTextureHandles.add(handle);
            if (
              resource.usage === 'storage-write' ||
              resource.usage === 'storage-read-write' ||
              resource.usage === 'render-attachment' ||
              resource.usage === 'copy-destination'
            ) {
              this.writableImportedTextureHandles.add(handle);
            }
          }
        }
      }
    }
    this.transientBuffers = props.transientBuffers;
    this.transientTextures = props.transientTextures;
    this.bufferTransientAllocations = props.bufferTransientAllocations;
    this.textureTransientAllocations = props.textureTransientAllocations;
    this.stats = props.stats;
    this.preflight = props.preflight;
    this.capabilities = getGPUCommandGraphCapabilities(this.device);
  }

  /**
   * Records every graph node into a caller-owned command encoder.
   *
   * Imported resources are resolved from per-encoding overrides first, then from defaults supplied
   * at graph construction. Distinct active buffer or texture handles must not alias one physical
   * resource when either handle is written. This method records only; it does not finish or submit
   * the encoder.
   *
   * @param target Encoder or frame that receives all graph commands.
   * @param options Per-encoding parameters and optional imported-resource replacements.
   */
  encode(
    target: CommandEncoder | GPUGraphFrame,
    options: GPUCommandGraphEncodeOptions<Parameters>
  ): GPUCommandGraphEncoding {
    if (!(target instanceof GPUGraphFrame)) {
      return this.encodeNodeRange(target, options, 0, this.compiledNodes.length);
    }
    target.assertRecording();
    try {
      return this.encodeNodeRange(
        target.commandEncoder,
        options,
        0,
        this.compiledNodes.length,
        target
      );
    } catch (error) {
      target.fail();
      throw error;
    }
  }

  /**
   * Creates an immutable dry-run plan for one resumable graph invocation.
   *
   * The plan exposes submission count, static cost totals, and indivisible oversized steps before
   * any commands are encoded. Applications can therefore reject, explain, or retune expensive
   * work without first placing it on the GPU queue.
   */
  getExecutionPlan(
    budget: GPUCommandGraphExecutionBudget,
    options: GPUCommandGraphExecutionOptions = {}
  ): GPUCommandGraphExecutionPlan {
    return getGPUCommandGraphExecutionPlan(this.preflight, budget, options);
  }

  /**
   * Creates a resumable dependency-ordered execution governed by static workload estimates.
   *
   * The graph does not own a frame loop or submit command buffers. Callers encode and submit one
   * step whenever their scheduler admits more work. Nodes without an invocation estimate are
   * treated as zero-cost, while an individual node larger than the budget is encoded alone to
   * guarantee progress.
   */
  createExecution(
    budget: GPUCommandGraphExecutionBudget,
    options: GPUCommandGraphExecutionOptions = {}
  ): GPUCommandGraphExecution<Parameters> {
    return new GPUCommandGraphExecution({
      plan: this.getExecutionPlan(budget, options),
      budget,
      encodeNodeRange: (commandEncoder, options, firstNodeIndex, nextNodeIndex) =>
        this.encodeNodeRange(commandEncoder, options, firstNodeIndex, nextNodeIndex)
    });
  }

  private encodeNodeRange(
    commandEncoder: CommandEncoder,
    options: GPUCommandGraphEncodeOptions<Parameters>,
    firstNodeIndex: number,
    nextNodeIndex: number,
    frame?: GPUGraphFrame
  ): GPUCommandGraphEncoding {
    if (this.destroyed) {
      throw new Error(`CompiledGPUCommandGraph "${this.id}" has been destroyed`);
    }
    assertDeviceAvailable(this.device, 'encoding');
    if (!frame && this.compiledNodes.some(({node}) => node.requiresFrame)) {
      throw new Error('GPUCommandGraph requires a graph frame');
    }
    if (commandEncoder.device !== this.device) {
      throw new Error('GPUCommandGraph command encoder must belong to the graph device');
    }

    const encodingStartTime = getTimestampMilliseconds();
    const importedBuffers = this.resolveImportedBuffers(options.buffers ?? {});
    validateEncodingFrameId(options.frameTextures ?? {}, options.externalTextures ?? {});
    const importedTextureResult = this.resolveImportedTextures(
      options.textures ?? {},
      options.frameTextures ?? {}
    );
    const externalTextureResult = this.resolveExternalTextures(options.externalTextures ?? {});
    for (const [handle, nextFrameId] of importedTextureResult.frameIds) {
      this.lastFrameIds.set(handle, nextFrameId);
    }
    for (const [handle, nextFrameId] of externalTextureResult.frameIds) {
      this.lastExternalTextureFrameIds.set(handle, nextFrameId);
    }
    for (const texture of externalTextureResult.textures.values()) {
      this.consumedExternalTextures.add(texture);
    }
    const importedTextures = importedTextureResult.textures;
    const getBuffer = (bufferOrView: GPUGraphBufferHandle | GPUGraphDataView): Buffer => {
      const handle = getBufferHandle(bufferOrView);
      const buffer = handle.transient
        ? this.transientBuffers.get(handle)
        : importedBuffers.get(handle);
      if (!buffer) {
        throw new Error(`GPUCommandGraph buffer "${handle.id}" is not bound`);
      }
      return buffer;
    };
    const getTexture = (textureOrView: GPUGraphTextureHandle | GPUGraphTextureView): Texture => {
      const handle = getTextureHandle(textureOrView);
      const texture = handle.transient
        ? this.transientTextures.get(handle)
        : importedTextures.get(handle);
      if (!texture) {
        throw new Error(`GPUCommandGraph texture "${handle.id}" is not bound`);
      }
      return texture;
    };
    const getTextureView = (
      textureOrView: GPUGraphTextureHandle | GPUGraphTextureView
    ): TextureView => {
      const texture = getTexture(textureOrView);
      if (
        textureOrView instanceof GPUGraphTextureHandle ||
        isDefaultGraphTextureView(textureOrView)
      ) {
        return texture.view;
      }
      if (textureOrView.texture.frameScoped) {
        const frameId = this.lastFrameIds.get(textureOrView.texture);
        for (let index = this.cachedTextureViews.length - 1; index >= 0; index--) {
          const entry = this.cachedTextureViews[index];
          if (entry.logicalView === textureOrView && entry.frameId !== frameId) {
            this.destroyFramebuffersUsingView(entry.view);
            entry.view.destroy();
            this.cachedTextureViews.splice(index, 1);
          }
        }
      }
      const cached = this.cachedTextureViews.find(
        entry =>
          entry.logicalView === textureOrView &&
          entry.texture === texture &&
          (!textureOrView.texture.frameScoped ||
            entry.frameId === this.lastFrameIds.get(textureOrView.texture))
      );
      if (cached) {
        return cached.view;
      }
      const view = texture.createView({
        format: textureOrView.format,
        dimension: textureOrView.dimension,
        aspect: textureOrView.aspect,
        baseMipLevel: textureOrView.baseMipLevel,
        mipLevelCount: textureOrView.mipLevelCount,
        baseArrayLayer: textureOrView.baseArrayLayer,
        arrayLayerCount: textureOrView.arrayLayerCount
      });
      this.cachedTextureViews.push({
        logicalView: textureOrView,
        texture,
        view,
        ...(textureOrView.texture.frameScoped
          ? {frameId: this.lastFrameIds.get(textureOrView.texture)}
          : {})
      });
      return view;
    };
    const getExternalTexture = (handle: GPUGraphExternalTextureHandle): ExternalTexture => {
      const texture = externalTextureResult.textures.get(handle);
      if (!texture) {
        throw new Error(`GPUCommandGraph external texture "${handle.id}" is not bound`);
      }
      return texture;
    };

    const sharedContext: GPUCommandGraphEncodeContext<Parameters> = {
      commandEncoder,
      frame,
      parameters: options.parameters,
      getBuffer,
      getTexture,
      getTextureView,
      getExternalTexture
    };

    const encodedNodes: EncodedGPUCommandGraphNode[] = [];
    let activeComputePass: ComputePass | undefined;
    let computePassCount = 0;
    let coalesceComputePasses =
      options.coalesceComputePasses !== false && commandEncoder.getTimeProfilingQuerySet() === null;
    const endActiveComputePass = (): void => {
      const computePass = activeComputePass;
      activeComputePass = undefined;
      computePass?.end();
    };

    try {
      for (let nodeIndex = firstNodeIndex; nodeIndex < nextNodeIndex; nodeIndex++) {
        const {node, executable} = this.compiledNodes[nodeIndex];
        const nodeStartTime = getTimestampMilliseconds();
        if (node.condition?.source === 'cpu') {
          let shouldExecute = false;
          try {
            shouldExecute = node.condition.evaluate(options.parameters);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(
              `GPUCommandGraph CPU condition "${node.condition.id}" failed for node "${node.id}": ${message}`
            );
          }
          if (!shouldExecute) {
            const nodeEndTime = getTimestampMilliseconds();
            encodedNodes.push({
              stats: {
                id: node.id,
                description: node.description,
                resources: this.preflight.nodes[nodeIndex].resources,
                operation: node.workload?.operation,
                type: node.type,
                cpuEncodeStartTimeMilliseconds: nodeStartTime,
                cpuEncodeEndTimeMilliseconds: nodeEndTime,
                cpuEncodeTimeMilliseconds: nodeEndTime - nodeStartTime,
                hasGPUTimestamps: false,
                condition: {id: node.condition.id, source: 'cpu', outcome: 'skipped'}
              }
            });
            continue;
          }
        }
        const baseContext: GPUCommandGraphEncodeContext<Parameters> = externalTextureResult.textures
          .size
          ? {
              ...sharedContext,
              getExternalTexture: handle => {
                if (
                  !node.resources?.some(
                    use => 'externalTexture' in use && use.externalTexture === handle
                  )
                ) {
                  throw new Error(
                    `GPUCommandGraph node "${node.id}" did not declare external texture "${handle.id}"`
                  );
                }
                return getExternalTexture(handle);
              }
            }
          : sharedContext;
        if ('prepare' in executable && executable.prepare) {
          endActiveComputePass();
          executable.prepare(baseContext);
        }
        let timestamp: GPUCommandGraphNodeTimestamp | undefined;
        switch (node.type) {
          case 'compute': {
            if (!activeComputePass) {
              activeComputePass = commandEncoder.beginComputePass({id: node.id});
              computePassCount++;
            }
            const computePass = activeComputePass;
            timestamp = getPassTimestamp(computePass, commandEncoder);
            if (timestamp) {
              coalesceComputePasses = false;
            }
            computePass.pushDebugGroup(node.id);
            try {
              const gpuCondition = node.condition?.source === 'gpu' ? node.condition : undefined;
              const conditionalPass = gpuCondition
                ? makeGPUIndirectConditionalComputePass(
                    computePass,
                    getBuffer(gpuCondition.buffer),
                    gpuCondition.byteOffset ?? 0,
                    node.id
                  )
                : undefined;
              (executable as GPUCommandGraphComputeExecutable<Parameters>).encode({
                ...baseContext,
                computePass: conditionalPass?.computePass ?? computePass
              });
              conditionalPass?.assertDispatched();
            } finally {
              computePass.popDebugGroup();
            }
            if (!coalesceComputePasses) {
              endActiveComputePass();
            }
            break;
          }
          case 'render': {
            endActiveComputePass();
            const renderExecutable = executable as GPUCommandGraphRenderExecutable<Parameters>;
            const renderPassProps = renderExecutable.getRenderPassProps?.(baseContext) ?? {
              id: node.id
            };
            if (node.attachments && renderPassProps.framebuffer !== undefined) {
              throw new Error(
                `GPUCommandGraph render node "${node.id}" cannot supply framebuffer with graph attachments`
              );
            }
            if (node.attachments?.resolveTargets && renderPassProps.resolveTargets !== undefined) {
              throw new Error(
                `GPUCommandGraph render node "${node.id}" cannot supply resolveTargets with graph attachments`
              );
            }
            const framebuffer = node.attachments
              ? this.getFramebuffer(node.id, node.attachments, getTextureView)
              : undefined;
            const resolveTargets = node.attachments?.resolveTargets?.map(target =>
              target ? getTextureView(target) : null
            );
            const renderPass = commandEncoder.beginRenderPass({
              ...renderPassProps,
              ...(framebuffer ? {framebuffer} : {}),
              ...(resolveTargets ? {resolveTargets} : {})
            });
            timestamp = getPassTimestamp(renderPass, commandEncoder);
            renderPass.pushDebugGroup(node.id);
            try {
              renderExecutable.encode({...baseContext, renderPass});
            } finally {
              renderPass.popDebugGroup();
              renderPass.end();
            }
            break;
          }
          case 'copy':
            endActiveComputePass();
            (executable as GPUCommandGraphCopyExecutable<Parameters>).encode(baseContext);
            break;
        }
        const nodeEndTime = getTimestampMilliseconds();
        encodedNodes.push({
          stats: {
            id: node.id,
            description: node.description,
            resources: this.preflight.nodes[nodeIndex].resources,
            operation: node.workload?.operation,
            type: node.type,
            cpuEncodeStartTimeMilliseconds: nodeStartTime,
            cpuEncodeEndTimeMilliseconds: nodeEndTime,
            cpuEncodeTimeMilliseconds: nodeEndTime - nodeStartTime,
            hasGPUTimestamps: timestamp !== undefined,
            ...(node.condition
              ? {
                  condition: {
                    id: node.condition.id,
                    source: node.condition.source,
                    outcome:
                      node.condition.source === 'gpu'
                        ? ('gpu-resolved' as const)
                        : ('executed' as const)
                  }
                }
              : {})
          },
          timestamp
        });
      }
    } finally {
      endActiveComputePass();
    }
    const encodingEndTime = getTimestampMilliseconds();
    return new GPUCommandGraphEncoding(
      encodedNodes,
      encodingEndTime - encodingStartTime,
      computePassCount,
      encodingStartTime,
      encodingEndTime,
      async (nodeId, resourceIndex) => {
        if (this.destroyed) throw new Error('Graph has been destroyed.');
        const nodeIndex = this.compiledNodes.findIndex(({node}) => node.id === nodeId);
        const use = this.compiledNodes[nodeIndex]?.node.resources?.[resourceIndex];
        const summary = this.preflight.nodes[nodeIndex]?.resources?.[resourceIndex];
        if (!use || !summary) throw new Error('Resource is unavailable.');
        if ('externalTexture' in use) throw new Error('External images cannot be read back.');
        const handle =
          'buffer' in use ? getBufferHandle(use.buffer) : getTextureHandle(use.texture);
        if ('frameScoped' in handle && handle.frameScoped)
          throw new Error('Frame textures expire after presentation.');
        const resource = 'buffer' in use ? getBuffer(use.buffer) : getTexture(use.texture);
        // A pooled allocation may now hold a later logical resource. Never label those bytes as this resource.
        const aliases = resource instanceof Buffer ? this.transientBuffers : this.transientTextures;
        if (
          handle.transient &&
          [...aliases].some(
            ([candidate, allocation]) => candidate !== handle && allocation === resource
          )
        )
          throw new Error(
            'Transient allocation is reused; logical contents are no longer available.'
          );
        return readGPUResourcePreview(resource, summary);
      }
    );
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /**
   * Releases compiled node state, cached views, transients, and owned contributions.
   *
   * Ordinary imported resources remain caller-owned. Repeated calls are safe.
   */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    try {
      for (const {executable} of this.compiledNodes) {
        executable.destroy?.();
      }
      for (const cached of this.cachedFramebuffers) {
        cached.framebuffer.destroy();
      }
      for (const cached of this.cachedTextureViews) {
        cached.view.destroy();
      }
      for (const allocation of this.bufferTransientAllocations) {
        allocation.buffer?.destroy();
      }
      for (const allocation of this.textureTransientAllocations) {
        allocation.texture?.destroy();
      }
    } finally {
      destroyGraphContributions(this.contributions.splice(0));
    }
  }

  private resolveImportedBuffers(
    overrides: Record<string, GPUGraphImportedBuffer>
  ): Map<GPUGraphBufferHandle, Buffer> {
    const resolved = new Map<GPUGraphBufferHandle, Buffer>();
    const activePhysicalBuffers = new Map<object, GPUGraphBufferHandle>();
    for (const [id, handle] of this.buffers) {
      if (handle.transient) {
        continue;
      }
      const importedBuffer = overrides[id] ?? handle.defaultBuffer;
      if (!importedBuffer) {
        throw new Error(`GPUCommandGraph imported buffer "${id}" is required`);
      }
      validateImportedBuffer(importedBuffer, handle, this.device);
      const coreBuffer = getCoreBuffer(importedBuffer);
      if (this.activeImportedBufferHandles.has(handle)) {
        const physicalHandle = coreBuffer.handle;
        const physicalBuffer =
          (typeof physicalHandle === 'object' && physicalHandle !== null) ||
          typeof physicalHandle === 'function'
            ? physicalHandle
            : coreBuffer;
        const previousHandle = activePhysicalBuffers.get(physicalBuffer);
        if (
          previousHandle &&
          (this.writableImportedBufferHandles.has(previousHandle) ||
            this.writableImportedBufferHandles.has(handle))
        ) {
          throw new Error(
            `GPUCommandGraph imported buffers "${previousHandle.id}" and "${id}" resolve to the same physical buffer`
          );
        }
        if (!previousHandle) {
          activePhysicalBuffers.set(physicalBuffer, handle);
        }
      }
      resolved.set(handle, coreBuffer);
    }
    for (const id of Object.keys(overrides)) {
      const handle = this.buffers.get(id);
      if (!handle || handle.transient) {
        throw new Error(`GPUCommandGraph has no imported buffer named "${id}"`);
      }
    }
    return resolved;
  }

  private resolveImportedTextures(
    overrides: Record<string, GPUGraphImportedTexture>,
    frameBindings: Record<string, GPUGraphFrameTextureBinding>
  ): {
    textures: Map<GPUGraphTextureHandle, Texture>;
    frameIds: Map<GPUGraphTextureHandle, number>;
  } {
    const resolved = new Map<GPUGraphTextureHandle, Texture>();
    const nextFrameIds = new Map<GPUGraphTextureHandle, number>();
    for (const [id, handle] of this.textures) {
      if (handle.transient) {
        continue;
      }
      if (handle.frameScoped) {
        const binding = frameBindings[id];
        if (!binding) {
          throw new Error(`GPUCommandGraph frame texture "${id}" is required`);
        }
        const lastFrameId = this.lastFrameIds.get(handle);
        if (lastFrameId !== undefined && binding.frameId <= lastFrameId) {
          throw new Error(
            `GPUCommandGraph frame texture "${id}" frameId ${binding.frameId} is stale; expected greater than ${lastFrameId}`
          );
        }
        validateImportedTexture(binding.texture, handle, this.device);
        resolved.set(handle, getCoreTexture(binding.texture));
        nextFrameIds.set(handle, binding.frameId);
        continue;
      }
      const importedTexture = overrides[id] ?? handle.defaultTexture;
      if (!importedTexture) {
        throw new Error(`GPUCommandGraph imported texture "${id}" is required`);
      }
      validateImportedTexture(importedTexture, handle, this.device);
      resolved.set(handle, getCoreTexture(importedTexture));
    }
    for (const id of Object.keys(overrides)) {
      const handle = this.textures.get(id);
      if (!handle || handle.transient || handle.frameScoped) {
        throw new Error(`GPUCommandGraph has no imported texture named "${id}"`);
      }
    }
    for (const id of Object.keys(frameBindings)) {
      const handle = this.textures.get(id);
      if (!handle?.frameScoped) {
        throw new Error(`GPUCommandGraph has no frame texture named "${id}"`);
      }
    }
    const activePhysicalTextures = new Map<object, GPUGraphTextureHandle>();
    for (const [handle, texture] of resolved) {
      if (!this.activeImportedTextureHandles.has(handle)) {
        continue;
      }
      const physicalHandle = texture.handle;
      const physicalTexture =
        (typeof physicalHandle === 'object' && physicalHandle !== null) ||
        typeof physicalHandle === 'function'
          ? physicalHandle
          : texture;
      const previousHandle = activePhysicalTextures.get(physicalTexture);
      if (
        previousHandle &&
        (this.writableImportedTextureHandles.has(previousHandle) ||
          this.writableImportedTextureHandles.has(handle))
      ) {
        throw new Error(
          `GPUCommandGraph imported textures "${previousHandle.id}" and "${handle.id}" resolve to the same physical texture`
        );
      }
      if (!previousHandle) {
        activePhysicalTextures.set(physicalTexture, handle);
      }
    }
    return {textures: resolved, frameIds: nextFrameIds};
  }

  private resolveExternalTextures(bindings: Record<string, GPUGraphExternalTextureBinding>): {
    textures: Map<GPUGraphExternalTextureHandle, ExternalTexture>;
    frameIds: Map<GPUGraphExternalTextureHandle, number>;
  } {
    const textures = new Map<GPUGraphExternalTextureHandle, ExternalTexture>();
    const frameIds = new Map<GPUGraphExternalTextureHandle, number>();
    for (const [id, handle] of this.externalTextures) {
      const binding = bindings[id];
      if (!binding) {
        throw new Error(`GPUCommandGraph external texture "${id}" is required`);
      }
      const lastFrameId = this.lastExternalTextureFrameIds.get(handle);
      if (lastFrameId !== undefined && binding.frameId <= lastFrameId) {
        throw new Error(
          `GPUCommandGraph external texture "${id}" frameId ${binding.frameId} is stale; expected greater than ${lastFrameId}`
        );
      }
      if (this.consumedExternalTextures.has(binding.texture)) {
        throw new Error(
          `GPUCommandGraph external texture "${id}" requires a fresh binding for each frame`
        );
      }
      validateImportedExternalTexture(binding.texture, handle, this.device);
      textures.set(handle, binding.texture);
      frameIds.set(handle, binding.frameId);
    }
    for (const id of Object.keys(bindings)) {
      if (!this.externalTextures.has(id)) {
        throw new Error(`GPUCommandGraph has no external texture named "${id}"`);
      }
    }
    return {textures, frameIds};
  }

  private getFramebuffer(
    nodeId: string,
    attachments: GPUGraphRenderPassAttachments,
    getTextureView: (texture: GPUGraphTextureView) => TextureView
  ): Framebuffer {
    const colorAttachments = attachments.colorAttachments.map(getTextureView);
    const depthStencilAttachment = attachments.depthStencilAttachment
      ? getTextureView(attachments.depthStencilAttachment)
      : undefined;
    const cached = this.cachedFramebuffers.find(
      entry =>
        entry.nodeId === nodeId &&
        entry.depthStencilAttachment === depthStencilAttachment &&
        entry.colorAttachments.length === colorAttachments.length &&
        entry.colorAttachments.every((view, index) => view === colorAttachments[index])
    );
    if (cached) {
      return cached.framebuffer;
    }
    const firstLogicalAttachment =
      attachments.colorAttachments[0] ?? attachments.depthStencilAttachment!;
    const framebuffer = this.device.createFramebuffer({
      id: `${this.id}-${nodeId}-framebuffer-${this.cachedFramebuffers.length}`,
      width: firstLogicalAttachment.width,
      height: firstLogicalAttachment.height,
      colorAttachments,
      depthStencilAttachment: depthStencilAttachment ?? null
    });
    this.cachedFramebuffers.push({
      nodeId,
      colorAttachments,
      depthStencilAttachment,
      framebuffer
    });
    return framebuffer;
  }

  private destroyFramebuffersUsingView(view: TextureView): void {
    for (let index = this.cachedFramebuffers.length - 1; index >= 0; index--) {
      const cached = this.cachedFramebuffers[index];
      if (
        cached.depthStencilAttachment === view ||
        cached.colorAttachments.some(attachment => attachment === view)
      ) {
        cached.framebuffer.destroy();
        this.cachedFramebuffers.splice(index, 1);
      }
    }
  }
}

/** Unwraps a dynamic import to the concrete buffer used for validation and encoding. */
function getCoreBuffer(buffer: GPUGraphImportedBuffer): Buffer {
  return buffer instanceof DynamicBuffer ? buffer.buffer : buffer;
}

/** Returns the exclusive physical byte offset required by one typed GPU data import. */
function getGPUDataEndByteOffset(data: GPUData): number {
  const byteLength =
    data.length === 0 ? 0 : (data.length - 1) * data.byteStride + data.rowByteLength;
  return data.byteOffset + byteLength;
}

/** Returns whether one canonical handle covers a typed import's capacity and usage. */
function doesGraphBufferHandleCoverRequirements(
  handle: GPUGraphBufferHandle,
  requirements: Pick<GPUGraphBufferDescriptor, 'byteLength' | 'usage'>
): boolean {
  return (
    handle.byteLength >= requirements.byteLength &&
    (handle.usage & requirements.usage) === requirements.usage
  );
}

/** Unwraps a ready dynamic import to the concrete texture used for validation and encoding. */
function getCoreTexture(texture: GPUGraphImportedTexture): Texture {
  if (texture instanceof DynamicTexture) {
    if (!texture.isReady) {
      throw new Error(`GPUCommandGraph dynamic texture "${texture.id}" is not ready`);
    }
    return texture.texture;
  }
  return texture;
}

/** Ensures all ephemeral image imports belong to one explicit application frame. */
function validateEncodingFrameId(
  frameTextures: Record<string, GPUGraphFrameTextureBinding>,
  externalTextures: Record<string, GPUGraphExternalTextureBinding>
): void {
  let encodingFrameId: number | undefined;
  for (const [id, binding] of [
    ...Object.entries(frameTextures),
    ...Object.entries(externalTextures)
  ]) {
    if (!Number.isSafeInteger(binding.frameId) || binding.frameId < 0) {
      throw new Error(`GPUCommandGraph frame resource "${id}" requires a valid frameId`);
    }
    if (encodingFrameId !== undefined && binding.frameId !== encodingFrameId) {
      throw new Error('GPUCommandGraph frame resources must share one frameId per encoding');
    }
    encodingFrameId = binding.frameId;
  }
}

/** Returns a portable timestamp pair recorded by one render or compute pass. */
function getPassTimestamp(
  pass: ComputePass | RenderPass,
  commandEncoder: CommandEncoder
): GPUCommandGraphNodeTimestamp | undefined {
  const {timestampQuerySet, beginTimestampIndex, endTimestampIndex} = pass.props;
  return timestampQuerySet &&
    Number.isSafeInteger(beginTimestampIndex) &&
    Number.isSafeInteger(endTimestampIndex) &&
    beginTimestampIndex >= 0 &&
    endTimestampIndex > beginTimestampIndex
    ? {
        querySet: timestampQuerySet,
        snapshot:
          timestampQuerySet.device.type === 'webgpu'
            ? commandEncoder.captureTimestampQuerySet?.(timestampQuerySet)
            : undefined,
        beginIndex: beginTimestampIndex,
        endIndex: endTimestampIndex
      }
    : undefined;
}

/** Captures graph-relevant adapter limits without requiring backend-specific handles. */
function getGPUCommandGraphCapabilities(device: Device): GPUCommandGraphCapabilities {
  return Object.freeze({
    timestampQueries: device.features.has('timestamp-query'),
    subgroups: device.features.has('subgroups'),
    subgroupId: device.wgslLanguageFeatures.has('subgroup_id'),
    subgroupMinSize: device.info.subgroupMinSize,
    subgroupMaxSize: device.info.subgroupMaxSize,
    softwareAdapter:
      device.info.gpu === 'software' ||
      device.info.gpuType === 'cpu' ||
      Boolean(device.info.fallback),
    maxBufferByteLength: device.limits.maxBufferSize,
    maxStorageBufferBindingByteLength: device.limits.maxStorageBufferBindingSize,
    maxComputeInvocationsPerWorkgroup: device.limits.maxComputeInvocationsPerWorkgroup,
    maxComputeWorkgroupsPerDimension: device.limits.maxComputeWorkgroupsPerDimension
  });
}

/** Rejects graph work after a WebGPU device has been lost. */
function assertDeviceAvailable(device: Device, operation: string): void {
  if (device.isLost) {
    throw new Error(`GPUCommandGraph cannot perform ${operation} after device loss`);
  }
}

/** Returns a monotonic timestamp for synchronous CPU encoding diagnostics. */
function getTimestampMilliseconds(): number {
  return globalThis.performance?.now() ?? Date.now();
}

/** Validates graph identity, capacity, and usage fields for a logical buffer. */
function validateGraphBufferDescriptor(descriptor: GPUGraphBufferDescriptor, device: Device): void {
  if (!descriptor.id) {
    throw new Error('GPUCommandGraph buffer id is required');
  }
  if (!Number.isSafeInteger(descriptor.byteLength) || descriptor.byteLength < 0) {
    throw new Error(`GPUCommandGraph buffer "${descriptor.id}" requires a valid byteLength`);
  }
  if (descriptor.byteLength > device.limits.maxBufferSize) {
    throw new Error(`GPUCommandGraph buffer "${descriptor.id}" exceeds the device buffer limit`);
  }
  if (!Number.isSafeInteger(descriptor.usage) || descriptor.usage <= 0) {
    throw new Error(`GPUCommandGraph buffer "${descriptor.id}" requires buffer usage flags`);
  }
}

/** Validates the stable metadata used to check successive external-image snapshots. */
function validateGraphExternalTextureDescriptor(
  descriptor: GPUGraphExternalTextureDescriptor,
  device: Device
): void {
  if (!descriptor.id) {
    throw new Error('GPUCommandGraph external texture id is required');
  }
  for (const [name, value] of Object.entries({
    width: descriptor.width,
    height: descriptor.height
  })) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(
        `GPUCommandGraph external texture "${descriptor.id}" ${name} must be a positive safe integer`
      );
    }
  }
  if (
    descriptor.width > device.limits.maxTextureDimension2D ||
    descriptor.height > device.limits.maxTextureDimension2D
  ) {
    throw new Error(
      `GPUCommandGraph external texture "${descriptor.id}" exceeds device dimension limits`
    );
  }
}

/** Applies texture defaults and validates limits and dimension-specific invariants. */
function normalizeGraphTextureDescriptor<Format extends TextureFormat>(
  descriptor: GPUGraphTextureAllocationDescriptor<Format>,
  device: Device
): NormalizedGraphTextureDescriptor<Format> {
  if (!descriptor.id) {
    throw new Error('GPUCommandGraph texture id is required');
  }
  const dimension = descriptor.dimension ?? '2d';
  const depth = dimension === 'cube' ? 6 : (descriptor.depth ?? 1);
  const mipLevels = descriptor.mipLevels ?? 1;
  const samples = descriptor.samples ?? 1;
  for (const [name, value] of Object.entries({
    width: descriptor.width,
    height: descriptor.height,
    depth,
    mipLevels,
    samples
  })) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(
        `GPUCommandGraph texture "${descriptor.id}" ${name} must be a positive safe integer`
      );
    }
  }
  if (!Number.isSafeInteger(descriptor.usage) || descriptor.usage <= 0) {
    throw new Error(`GPUCommandGraph texture "${descriptor.id}" requires texture usage flags`);
  }
  if (!device.isTextureFormatSupported(descriptor.format)) {
    throw new Error(
      `GPUCommandGraph texture "${descriptor.id}" format ${descriptor.format} is unsupported`
    );
  }
  if (dimension === '1d' && (descriptor.height !== 1 || depth !== 1)) {
    throw new Error(`GPUCommandGraph 1d texture "${descriptor.id}" requires height and depth 1`);
  }
  if (dimension === 'cube' && descriptor.width !== descriptor.height) {
    throw new Error(`GPUCommandGraph cube texture "${descriptor.id}" must be square`);
  }
  if (dimension === 'cube-array' && (descriptor.width !== descriptor.height || depth % 6 !== 0)) {
    throw new Error(
      `GPUCommandGraph cube-array texture "${descriptor.id}" must be square with depth divisible by 6`
    );
  }
  if (
    mipLevels >
    device.getMipLevelCount(descriptor.width, descriptor.height, dimension === '3d' ? depth : 1)
  ) {
    throw new Error(`GPUCommandGraph texture "${descriptor.id}" declares too many mip levels`);
  }
  const maximumWidth =
    dimension === '1d'
      ? device.limits.maxTextureDimension1D
      : dimension === '3d'
        ? device.limits.maxTextureDimension3D
        : device.limits.maxTextureDimension2D;
  const maximumHeight =
    dimension === '3d' ? device.limits.maxTextureDimension3D : device.limits.maxTextureDimension2D;
  const maximumDepth =
    dimension === '3d' ? device.limits.maxTextureDimension3D : device.limits.maxTextureArrayLayers;
  if (
    descriptor.width > maximumWidth ||
    descriptor.height > maximumHeight ||
    depth > maximumDepth
  ) {
    throw new Error(`GPUCommandGraph texture "${descriptor.id}" exceeds device dimension limits`);
  }
  return {
    id: descriptor.id,
    format: descriptor.format,
    width: descriptor.width,
    height: descriptor.height,
    usage: descriptor.usage,
    dimension,
    depth,
    mipLevels,
    samples
  };
}

/** Applies view defaults, validates subresource bounds, and computes the selected extent. */
function normalizeGraphTextureView<Format extends TextureFormat>(
  texture: GPUGraphTextureHandle<Format>,
  props: GPUGraphTextureViewProps
): Required<GPUGraphTextureViewProps> & {width: number; height: number; depth: number} {
  const dimension = props.dimension ?? texture.dimension;
  const aspect = props.aspect ?? 'all';
  const baseMipLevel = props.baseMipLevel ?? 0;
  const mipLevelCount = props.mipLevelCount ?? texture.mipLevels - baseMipLevel;
  const baseArrayLayer = props.baseArrayLayer ?? 0;
  const maximumArrayLayerCount = texture.dimension === '3d' ? 1 : texture.depth;
  const arrayLayerCount = props.arrayLayerCount ?? maximumArrayLayerCount - baseArrayLayer;
  for (const [name, value] of Object.entries({
    baseMipLevel,
    mipLevelCount,
    baseArrayLayer,
    arrayLayerCount
  })) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`Graph texture view ${name} must be a non-negative safe integer`);
    }
  }
  if (mipLevelCount === 0 || baseMipLevel + mipLevelCount > texture.mipLevels) {
    throw new Error(`Graph texture view exceeds texture "${texture.id}" mip levels`);
  }
  if (
    arrayLayerCount === 0 ||
    baseArrayLayer + arrayLayerCount > maximumArrayLayerCount ||
    (texture.dimension === '3d' && (baseArrayLayer !== 0 || arrayLayerCount !== 1))
  ) {
    throw new Error(`Graph texture view exceeds texture "${texture.id}" array layers`);
  }
  const width = Math.max(1, texture.width >> baseMipLevel);
  const height = texture.dimension === '1d' ? 1 : Math.max(1, texture.height >> baseMipLevel);
  const depth =
    texture.dimension === '3d' ? Math.max(1, texture.depth >> baseMipLevel) : arrayLayerCount;
  return {
    dimension,
    aspect,
    baseMipLevel,
    mipLevelCount,
    baseArrayLayer,
    arrayLayerCount,
    width,
    height,
    depth
  };
}

/** Validates a strided logical range against its buffer capacity. */
function validateGraphDataView(
  buffer: GPUGraphBufferHandle,
  props: {length: number; byteOffset: number; byteStride: number; rowByteLength: number}
): void {
  for (const [name, value] of Object.entries(props)) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`Graph data view ${name} must be a non-negative safe integer`);
    }
  }
  if (props.length > 1 && props.byteStride === 0) {
    throw new Error('Graph data view byteStride must be positive for multiple rows');
  }
  if (props.rowByteLength > props.byteStride && props.length > 1) {
    throw new Error('Graph data view rowByteLength cannot exceed byteStride');
  }
  const byteLength =
    props.length === 0 ? 0 : (props.length - 1) * props.byteStride + props.rowByteLength;
  const endByteOffset = props.byteOffset + byteLength;
  if (!Number.isSafeInteger(byteLength) || !Number.isSafeInteger(endByteOffset)) {
    throw new Error('Graph data view byte range exceeds safe integer precision');
  }
  if (endByteOffset > buffer.byteLength) {
    throw new Error(`Graph data view exceeds buffer "${buffer.id}" byte length`);
  }
}

/** Validates an imported buffer's device, capacity, and usage against its logical descriptor. */
function validateImportedBuffer(
  importedBuffer: GPUGraphImportedBuffer,
  descriptor: Pick<GPUGraphBufferDescriptor, 'id' | 'byteLength' | 'usage'>,
  device: Device
): void {
  const buffer = getCoreBuffer(importedBuffer);
  if (buffer.device !== device) {
    throw new Error(`GPUCommandGraph buffer "${descriptor.id}" belongs to another device`);
  }
  if (buffer.byteLength < descriptor.byteLength) {
    throw new Error(`GPUCommandGraph buffer "${descriptor.id}" is smaller than compiled capacity`);
  }
  if ((buffer.usage & descriptor.usage) !== descriptor.usage) {
    throw new Error(`GPUCommandGraph buffer "${descriptor.id}" has incompatible usage flags`);
  }
}

/** Validates an imported texture's exact shape and format plus required usage flags. */
function validateImportedTexture(
  importedTexture: GPUGraphImportedTexture,
  descriptor: NormalizedGraphTextureDescriptor,
  device: Device
): void {
  const texture = getCoreTexture(importedTexture);
  if (texture.device !== device) {
    throw new Error(`GPUCommandGraph texture "${descriptor.id}" belongs to another device`);
  }
  for (const [name, expected, actual] of [
    ['format', descriptor.format, texture.format],
    ['dimension', descriptor.dimension, texture.dimension],
    ['width', descriptor.width, texture.width],
    ['height', descriptor.height, texture.height],
    ['depth', descriptor.depth, texture.depth],
    ['mipLevels', descriptor.mipLevels, texture.mipLevels],
    ['samples', descriptor.samples, texture.samples]
  ] as const) {
    if (actual !== expected) {
      throw new Error(
        `GPUCommandGraph texture "${descriptor.id}" has incompatible ${name} (${actual} !== ${expected})`
      );
    }
  }
  if ((texture.props.usage & descriptor.usage) !== descriptor.usage) {
    throw new Error(`GPUCommandGraph texture "${descriptor.id}" has incompatible usage flags`);
  }
}

/** Validates one opaque, sampled-only external-image snapshot. */
function validateImportedExternalTexture(
  texture: ExternalTexture,
  descriptor: GPUGraphExternalTextureHandle,
  device: Device
): void {
  if (texture.device !== device) {
    throw new Error(
      `GPUCommandGraph external texture "${descriptor.id}" belongs to another device`
    );
  }
  if (texture.destroyed) {
    throw new Error(`GPUCommandGraph external texture "${descriptor.id}" has been destroyed`);
  }
  if (texture.width !== descriptor.width || texture.height !== descriptor.height) {
    throw new Error(
      `GPUCommandGraph external texture "${descriptor.id}" has incompatible dimensions (${texture.width}x${texture.height} !== ${descriptor.width}x${descriptor.height})`
    );
  }
}

/** Checks that a logical buffer descriptor permits a node's declared access mode. */
function validateBufferUseAgainstDescriptor(
  buffer: GPUGraphBufferHandle,
  usage: GPUGraphBufferUsage
): void {
  const requiredUsage = getRequiredBufferUsage(usage);
  if ((buffer.usage & requiredUsage) !== requiredUsage) {
    throw new Error(
      `GPUCommandGraph buffer "${buffer.id}" does not declare usage required by ${usage}`
    );
  }
}

/** Checks that a logical texture descriptor permits a node's declared access mode. */
function validateTextureUseAgainstDescriptor(
  texture: GPUGraphTextureHandle,
  usage: GPUGraphTextureUsage
): void {
  const requiredUsage = getRequiredTextureUsage(usage);
  if ((texture.usage & requiredUsage) !== requiredUsage) {
    throw new Error(
      `GPUCommandGraph texture "${texture.id}" does not declare usage required by ${usage}`
    );
  }
}

/** Validates view restrictions imposed by the declared texture access mode. */
function validateTextureViewForUsage(
  textureOrView: GPUGraphTextureHandle | GPUGraphTextureView,
  usage: GPUGraphTextureUsage
): void {
  if (
    textureOrView instanceof GPUGraphTextureView &&
    usage.startsWith('storage-') &&
    textureOrView.mipLevelCount !== 1
  ) {
    throw new Error('GPUCommandGraph storage texture views must contain exactly one mip level');
  }
}

/** Maps a graph access mode to its required luma.gl buffer usage flag. */
function getRequiredBufferUsage(usage: GPUGraphBufferUsage): number {
  switch (usage) {
    case 'storage-read':
    case 'storage-write':
    case 'storage-read-write':
      return Buffer.STORAGE;
    case 'uniform':
      return Buffer.UNIFORM;
    case 'copy-source':
      return Buffer.COPY_SRC;
    case 'copy-destination':
      return Buffer.COPY_DST;
    case 'indirect':
      return Buffer.INDIRECT;
    case 'vertex':
      return Buffer.VERTEX;
    case 'index':
      return Buffer.INDEX;
  }
}

/** Maps a graph access mode to its required luma.gl texture usage flag. */
function getRequiredTextureUsage(usage: GPUGraphTextureUsage): number {
  switch (usage) {
    case 'sampled':
      return Texture.SAMPLE;
    case 'storage-read':
    case 'storage-write':
    case 'storage-read-write':
      return Texture.STORAGE;
    case 'render-attachment':
      return Texture.RENDER;
    case 'copy-source':
      return Texture.COPY_SRC;
    case 'copy-destination':
      return Texture.COPY_DST;
  }
}

/** Returns whether a logical view is exactly the texture's default full-resource view. */
function isDefaultGraphTextureView(view: GPUGraphTextureView): boolean {
  const texture = view.texture;
  return (
    view.dimension === texture.dimension &&
    view.aspect === 'all' &&
    view.baseMipLevel === 0 &&
    view.mipLevelCount === texture.mipLevels &&
    view.baseArrayLayer === 0 &&
    view.arrayLayerCount === (texture.dimension === '3d' ? 1 : texture.depth)
  );
}

/** WebGPU command graph. SimpleGraph reuses its resource planner for portable render passes. */
export class GPUCommandGraph<Parameters = void> extends GPUCommandGraphBuilder<Parameters> {
  /**
   * Creates an empty execution graph for a WebGPU device, with an optional ID and kernel
   * autotuner.
   */
  constructor(device: Device, props: {id?: string; autotuner?: GPUCommandGraphAutotuner} = {}) {
    if (device.type !== 'webgpu') {
      throw new Error('GPUCommandGraph requires a WebGPU device');
    }
    super(device, props);
  }
}
