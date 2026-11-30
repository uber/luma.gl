// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** GPU graph authoring and command execution. */
export {
  GPUCommandGraph,
  CompiledGPUCommandGraph,
  GPUCommandGraphEncoding,
  GPUCommandGraphExecution,
  getGPUCommandGraphExecutionPlan,
  GraphBufferHandle,
  GraphDataView,
  GraphExternalTextureHandle,
  GraphTextureHandle,
  GraphTextureView,
  GraphVectorView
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
  GraphBufferDescriptor,
  GraphBufferUsage,
  GraphBufferUse,
  GraphExternalTextureBinding,
  GraphExternalTextureDescriptor,
  GraphExternalTextureUse,
  GraphFrameTextureBinding,
  GraphImportedBuffer,
  GraphImportedTexture,
  GraphRenderPassAttachments,
  GraphResourceUse,
  GraphTextureAspect,
  GraphTextureDescriptor,
  GraphTextureDimension,
  GraphTextureUsage,
  GraphTextureUse,
  GraphTextureViewProps,
  GPUCommandGraphExecutionBudget,
  GPUCommandGraphExecutionLatencyPriority,
  GPUCommandGraphExecutionPublicationPolicy,
  GPUCommandGraphExecutionOptions,
  GPUCommandGraphExecutionPlanStep,
  GPUCommandGraphExecutionPlan,
  GPUCommandGraphExecutionStep,
  GPUCommandGraphBuilder
} from '../gpu-core/gpu-command-graph';

export {composite, GPUGraph} from '../gpu-core/gpu-graph';
export type {GPUGraphCompositeProps} from '../gpu-core/gpu-graph';
export {
  GPUGraphScalar,
  GPUGraphVector,
  GPUGraphTexture,
  GPUGraphTextureView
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
export {inspectGPUGraphCompilation} from '../gpu-core/gpu-graph-inspector';
export type {GPUGraphCompilationSummary} from '../gpu-core/gpu-graph-inspector';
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
  GPUGraphNode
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

export {cpuCallback, GPUCPUOperation} from '../gpu-core/gpu-cpu-operation';
export type {
  GPUCPUOperationProps,
  GPUCPUArray,
  GPUCPUVector,
  GPUCPUResult
} from '../gpu-core/gpu-cpu-operation';

export {
  gpuGroupAggregate,
  GPUGraphGroupAggregation,
  gpuReduce,
  GPUGraphReduction
} from '../gpu-core/gpu-semantic-aggregation-operation';
export type {
  GPUGraphGroupAggregationProps,
  GPUGraphReductionProps
} from '../gpu-core/gpu-semantic-aggregation-operation';

export {GPURenderInputs} from '../gpu-core/gpu-render-inputs';
export type {GPURenderInputsProps} from '../gpu-core/gpu-render-inputs';

export type {
  GPUGraphResultSelection,
  GPUGraphCompileOptions,
  GPUGraphSelectedResults
} from '../gpu-core/gpu-result-selection';

export type {
  GPUGraphOperation,
  GPUGraphOperationBindings
} from '../gpu-core/gpu-operation-definition';
