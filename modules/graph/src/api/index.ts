// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {valueDescriptors} from '../gpu-core/gpu-graph-value';

export * from './data';

/** GPU graph authoring and command execution. */
export {
  GPUCommandGraph,
  CompiledGPUCommandGraph,
  GPUCommandGraphEncoding,
  GPUCommandGraphExecution,
  getGPUCommandGraphExecutionPlan,
  GPUGraphBufferHandle,
  GPUGraphDataView,
  GPUGraphExternalTextureHandle,
  GPUGraphTextureHandle,
  GPUGraphTextureView,
  GPUGraphVectorView
} from '../gpu-core/gpu-command-graph';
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
  GPUGraphTextureViewProps,
  GPUCommandGraphExecutionBudget,
  GPUCommandGraphExecutionLatencyPriority,
  GPUCommandGraphExecutionPublicationPolicy,
  GPUCommandGraphExecutionOptions,
  GPUCommandGraphExecutionPlanStep,
  GPUCommandGraphExecutionPlan,
  GPUCommandGraphExecutionStep,
  GPUCommandGraphBuilder
} from '../gpu-core/gpu-command-graph';

export {GPUGraph} from '../gpu-core/gpu-graph';
export {
  GPUGraphScalar,
  GPUGraphVector,
  GPUGraphTexture,
  GPUGraphTextureViewRef
} from '../gpu-core/gpu-graph-value';
export type {
  GPUGraphScalarFormat,
  GPUGraphVectorFormat,
  GPUGraphTextureProps
} from '../gpu-core/gpu-graph-value';
export {GPUGraphCompiler} from '../gpu-core/gpu-graph-compiler';
export type {
  GPUGraphBindings,
  GPUGraphCompilation,
  GPUGraphLoweredNode,
  GPUGraphLoweringReport
} from '../gpu-core/gpu-graph-compiler';
export type {GPUGraphOperationLowering} from '../gpu-core/gpu-graph-lowering';
export type {
  GPUGraphOperationLowerer,
  GPUGraphOperationLoweringContext,
  GPUGraphOperationLoweringDecision,
  GPUGraphBackendCapabilities
} from '../gpu-core/gpu-graph-lowering';
export {validateGPUGraph} from '../gpu-core/gpu-graph-validation';
export type {
  GPUGraphValidationIssue,
  GPUGraphValidationReport
} from '../gpu-core/gpu-graph-validation';

export type {
  GPUGraphOperationContract,
  GPUGraphOperationValueReference,
  GPUGraphOperationValueUse,
  GPUGraphOperationVectorShape
} from '../gpu-core/gpu-operation-contract';
export {gpuCommandGraphContribution} from '../gpu-core/gpu-command-node';
export type {
  GPUCommandGraphContribution,
  GPUCommandGraphContributor,
  GPUCommandGraphEntry
} from '../gpu-core/gpu-command-node';
export type {
  GPUGraphStep,
  GPUGraphOperationInstance,
  GPUGraphCommandProducer
} from '../gpu-core/gpu-operation';

export type {
  GPUGraphScalarDescriptor,
  GPUGraphVectorDescriptor,
  GPUGraphValueDescriptor,
  GPUGraphValueRole
} from '../gpu-core/gpu-graph-value';
export type {GPUGraphExecutionBindings} from '../gpu-core/gpu-expression-plan';
export type {
  GPUGraphOperationOutputDeclarations,
  GPUGraphOperationContractContext
} from '../gpu-core/gpu-operation-contract';

export {CompiledGPUGraph, PreparedGPUGraphExecution} from '../gpu-core/compiled-gpu-graph';

export {cpuCallback} from '../gpu-core/gpu-cpu-operation';
export type {GPUCPUArray, GPUCPUVector, GPUCPUResult} from '../gpu-core/gpu-cpu-operation';

export {gpuGroupAggregate, gpuReduce} from '../gpu-core/gpu-semantic-aggregation-operation';

export type {GPUGraphFullscreenDrawNode} from '../gpu-core/gpu-fullscreen-command';
export {GPURenderInputs} from '../gpu-core/gpu-render-inputs';
export type {GPURenderInputsProps} from '../gpu-core/gpu-render-inputs';

export type {
  GPUGraphResultSelection,
  GPUGraphCompileOptions,
  GPUGraphSelectedResults
} from '../gpu-core/gpu-result-selection';

export {
  defineGPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
export type {
  GPUGraphOperation,
  GPUGraphOperationBindings
} from '../gpu-core/gpu-operation-definition';

export {gpuExpression} from '../gpu-core/gpu-expression-operation';

export type {GPUExpressionProps, GPUExpressionAST} from '../gpu-core/gpu-expression-operation';

export type {GPUGraphRunBindings, GPUGraphRunOptions} from '../gpu-core/gpu-expression-plan';

export {gpuUpload, gpuCopy} from '../gpu-core/gpu-transfer-operation';

export {gpuDrawFullscreen} from '../gpu-core/gpu-fullscreen-draw-operation';

export type {GPUDrawFullscreenProps} from '../gpu-core/gpu-fullscreen-draw-operation';

export type {GPUUploadProps, GPUCopyProps} from '../gpu-core/gpu-transfer-operation';

export {gpuCompact} from '../gpu-core/gpu-compaction-operation';

export type {GPUCompactProps} from '../gpu-core/gpu-compaction-operation';

export {GPUGraphState} from '../gpu-core/gpu-graph-state';

export type {GPUGraphStateBindings, GPUGraphStateOptions} from '../gpu-core/gpu-graph-state';

export type {GPUGraphTextureDescriptor, GPUGraphTextureExtent} from '../gpu-core/gpu-graph-value';

export type {
  GPUGraphTextureBinding,
  GPUGraphOutput,
  GPUGraphOutputs
} from '../gpu-core/gpu-texture-plan';

export type {CPUCallbackProps} from '../gpu-core/gpu-cpu-operation';

export type {
  GPUGroupAggregateProps,
  GPUReduceProps
} from '../gpu-core/gpu-semantic-aggregation-operation';

export {gpuCommand} from '../gpu-core/gpu-command-operation';

export type {
  GPUCommandOperation,
  GPUCommandProps,
  GPUCommandContext
} from '../gpu-core/gpu-command-operation';

export type {GPUCommandGraphNodeProducer} from '../gpu-core/gpu-command-node';

export {GPUGraphFrame, GPUGraphFrameHistory} from '../gpu-core/gpu-graph-frame-history';

export type {GPUGraphFrameHistoryTexture} from '../gpu-core/gpu-graph-frame-history';

export {GPUGraphTraversal} from '../gpu-core/gpu-graph-traversal';

export {gpuDotProduct, gpuMultiplyAdd} from '../gpu-core/gpu-semantic-vector-operation';

export type {GPUIncrementalBatch} from '../gpu-core/gpu-incremental-execution';

export {GPUIncrementalExecution} from '../gpu-core/gpu-incremental-execution';

export {GPUIterationBatch} from '../gpu-core/gpu-iteration-batch';

export type {
  GPURenderOperation,
  GPURenderOperationResources
} from '../gpu-core/gpu-render-operation';

export {GPUTextureHistory} from '../gpu-core/gpu-texture-history';

export {addGPUCommandNodes} from '../gpu-core/gpu-command-node';

export {
  createTransientView,
  getViewBinding,
  getViewBindingRange,
  getViewElementOffset
} from '../gpu-core/graph-data-view-utils';

export type {GPUGraphPredicate} from '../gpu-core/gpu-control-flow-operation';
export {gpuScalarLiteral} from '../gpu-core/gpu-semantic-state-operation';
export type {GPUScalarLiteralProps} from '../gpu-core/gpu-semantic-state-operation';
export {gpuScalarArithmetic, gpuScalarCompare} from '../gpu-core/gpu-semantic-scalar-operation';
export type {
  GPUScalarArithmeticProps,
  GPUScalarCompareProps
} from '../gpu-core/gpu-semantic-scalar-operation';
export type {
  GPUDotProductProps,
  GPUMultiplyAddProps
} from '../gpu-core/gpu-semantic-vector-operation';
export {GPUGraphCSRMatrix, gpuSparseMatVec} from '../gpu-core/gpu-semantic-spmv';
export type {GPUSparseMatVecProps} from '../gpu-core/gpu-semantic-spmv';
export {gpuRender} from '../gpu-core/gpu-render-operation';
export type {GPURenderProps} from '../gpu-core/gpu-render-operation';

export type {GPUTextureHistoryProps} from '../gpu-core/gpu-texture-history';

export type {GPUGraphTraversalProps} from '../gpu-core/gpu-graph-traversal';

export type {GPUIncrementalExecutionProps} from '../gpu-core/gpu-incremental-execution';

export type {
  GPUIterationBatchProps,
  GPUIterationBatchResult
} from '../gpu-core/gpu-iteration-batch';

export type {
  KernelProps,
  KernelDispatchOptions,
  KernelDispatchIndirectOptions
} from '../execution/compute/kernel';

export {Kernel} from '../execution/compute/kernel';

export {RenderKernel} from '../execution/compute/render-kernel';

export type {
  RenderKernelProps,
  RenderKernelDrawOptions,
  RenderKernelIndirectDrawOptions
} from '../execution/compute/render-kernel';

export {getPlatformInfo} from '../execution/utils/get-platform-info';

export {DispatchCommandBuffer} from '../gpu-core/dispatch-command-buffer';

export {DrawCommandBuffer} from '../gpu-core/draw-command-buffer';

export type {DrawCommandBufferView} from '../gpu-core/draw-command-buffer';

export {GPUReadbackRing, GPUReadbackTicket} from '../gpu-core/gpu-readback-ring';

export type {GPUReadbackRingProps} from '../gpu-core/gpu-readback-ring';

export type {DrawCommandBufferProps} from '../gpu-core/draw-command-buffer';

export type {DispatchCommandBufferProps} from '../gpu-core/dispatch-command-buffer';

export type {
  GPUGraphCopyRowsNode,
  GPUGraphCopyTextureNode,
  GPUGraphDispatchNode,
  GPUGraphWriteBufferNode
} from '../gpu-core/gpu-declarative-command';

// Deprecated Deck alpha.3 compatibility exports. Keep on the 10.0 patch line.
/** @deprecated Pass scalar, vector or texture descriptors directly to the graph. */
export const gpuGraph = {...valueDescriptors};

/** @deprecated Use `graph.add(gpuGroupAggregate, props)`. */
export {GPUGraphGroupAggregation} from '../gpu-core/gpu-semantic-aggregation-operation';

export {GPUGraphScope} from '../gpu-core/gpu-graph-scope';
export type {
  GPUGraphIfOptions,
  GPUGraphLoopOptions,
  GPUGraphScopeOptions
} from '../gpu-core/gpu-graph-scope';

export {
  DynamicBuffer,
  type DynamicBufferProps,
  DynamicTexture,
  type DynamicTextureProps
} from './dynamic-resources/index';
