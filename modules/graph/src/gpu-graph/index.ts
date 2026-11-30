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

export {
  getGPUCommandGraphAdapterIdentity,
  type GPUCommandGraphAdapterIdentity,
  type GPUCommandGraphKernelCandidate,
  type GPUCommandGraphKernelCalibration,
  type GPUCommandGraphAutotuningProfile,
  type GPUCommandGraphAutotunerProps,
  type GPUCommandGraphKernelSelectionRequest,
  type GPUCommandGraphKernelSelection,
  type GPUCommandGraphKernelObservation,
  GPUCommandGraphAutotuner
} from '../gpu-core/gpu-command-graph-autotuner';

export {
  type GPUCommandGraphExecutionBudgetControllerProps,
  type GPUCommandGraphExecutionBudgetObservation,
  GPUCommandGraphExecutionBudgetController
} from '../gpu-core/gpu-command-graph-budget-controller';

export {
  type GPUCommandGraphInspectorGraph,
  type GPUCommandGraphInspectorEncoding,
  type GPUCommandGraphInspectorObservableGraph,
  type GPUCommandGraphInspectorObservation,
  type GPUCommandGraphInspectorNodeIdentity,
  type GPUCommandGraphInspectorProps,
  type GPUCommandGraphInspectorDurationSnapshot,
  type GPUCommandGraphInspectorCounterSnapshot,
  type GPUCommandGraphInspectorNodeSnapshot,
  type GPUCommandGraphInspectorStatsSnapshot,
  type GPUCommandGraphInspectorGraphSnapshot,
  type GPUCommandGraphInspectorSnapshot,
  GPUCommandGraphInspector
} from '../gpu-core/gpu-command-graph-inspector';

export {gpuExpression, GPUExpressionOperation} from '../gpu-core/gpu-expression-operation';

export type {
  GPUExpressionProps,
  GPUExpressionOperationProps,
  GPUExpressionAST
} from '../gpu-core/gpu-expression-operation';

export type {GPUGraphRunBindings, GPUGraphRunOptions} from '../gpu-core/gpu-expression-plan';

export {
  gpuUpload,
  GPUUploadOperation,
  gpuCopy,
  GPUCopyOperation
} from '../gpu-core/gpu-transfer-operation';

export {
  gpuDrawFullscreen,
  GPUFullscreenDrawOperation
} from '../gpu-core/gpu-fullscreen-draw-operation';

export type {
  GPUDrawFullscreenProps,
  GPUFullscreenDrawOperationProps
} from '../gpu-core/gpu-fullscreen-draw-operation';

export type {
  GPUUploadProps,
  GPUUploadOperationProps,
  GPUCopyProps,
  GPUCopyOperationProps
} from '../gpu-core/gpu-transfer-operation';

export {gpuCompact, GPUCompactionOperation} from '../gpu-core/gpu-compaction-operation';

export type {
  GPUCompactProps,
  GPUCompactionOperationProps
} from '../gpu-core/gpu-compaction-operation';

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

export {gpuCommand, GPUCommandOperation} from '../gpu-core/gpu-command-operation';

export type {
  GPUCommandProps,
  GPUCommandOperationProps,
  GPUCommandOperationContext
} from '../gpu-core/gpu-command-operation';

export {GPUBufferCapture} from '../gpu-core/gpu-buffer-capture';

export type {GPUBufferCaptureProps} from '../gpu-core/gpu-buffer-capture';

export {GPUCommandGraphSubmissionPacer} from '../gpu-core/gpu-command-graph-submission-pacer';

export type {GPUCommandNodeProducer, GPURenderCommandNode} from '../gpu-core/gpu-command-node';

export {GPUGraphFrame, GPUGraphFrameHistory} from '../gpu-core/gpu-graph-frame-history';

export type {GPUGraphFrameHistoryTexture} from '../gpu-core/gpu-graph-frame-history';

export {GPUGraphScalarLiteral} from '../gpu-core/gpu-semantic-state-operation';

export {GPUGraphTraversal} from '../gpu-core/gpu-graph-traversal';

export {
  GPUGraphVectorMADD,
  gpuDotProduct,
  gpuMultiplyAdd
} from '../gpu-core/gpu-semantic-vector-operation';

export type {GPUIncrementalBatch} from '../gpu-core/gpu-incremental-execution';

export {GPUIncrementalExecution} from '../gpu-core/gpu-incremental-execution';

export {GPUIterationBatch} from '../gpu-core/gpu-iteration-batch';

export {GPURenderOperation} from '../gpu-core/gpu-render-operation';

export type {GPURenderOperationResources} from '../gpu-core/gpu-render-operation';

export type {GPUResourcePreview} from '../gpu-core/gpu-resource-preview';

export {GPUTextureHistory} from '../gpu-core/gpu-texture-history';

export {addGPUCommandNodes} from '../gpu-core/gpu-command-node';

export {
  createTransientView,
  getViewBinding,
  getViewBindingRange,
  getViewElementOffset
} from '../gpu-core/graph-data-view-utils';

export {gpuIf, gpuLoop} from '../gpu-core/gpu-control-flow-operation';
export type {
  GPUIfProps,
  GPULoopProps,
  GPUOperationPredicate
} from '../gpu-core/gpu-control-flow-operation';
export {gpuScalarLiteral} from '../gpu-core/gpu-semantic-state-operation';
export type {GPUScalarLiteralProps} from '../gpu-core/gpu-semantic-state-operation';
export {scalarArithmetic, scalarCompare} from '../gpu-core/gpu-semantic-scalar-operation';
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

export type {GPUCommandGraphSubmissionPacerProps} from '../gpu-core/gpu-command-graph-submission-pacer';

export type {
  GPUIterationBatchProps,
  GPUIterationBatchResult
} from '../gpu-core/gpu-iteration-batch';
