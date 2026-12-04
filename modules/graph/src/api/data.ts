// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export {GPUConstant, type GPUConstantProps} from './gpu-constant';
export {
  GPUData,
  type GPUDataChild,
  type GPUDataChildAt,
  type GPUDataFromBufferProps,
  type GPUDataReadbackMetadata
} from './gpu-data';
export {
  getBufferLayoutFromGPUDataStructFormat,
  isGPUDataStructFormat,
  type BufferLayoutFromGPUDataStructFormatOptions,
  type GPUDataFormat,
  type GPUDataStructField,
  type GPUDataStructFields,
  type GPUDataStructFormat,
  type GPUDataStructLayout
} from './gpu-data-format';
export {
  GPUDataView,
  makeGPUDataViewFromAttribute,
  type GPUDataViewBuffer,
  type GPUDataViewFromAttributeProps,
  type GPUDataViewProps
} from './gpu-data-view';
export {
  GPUVector,
  type GPUVectorBufferProps,
  type GPUVectorCreateProps,
  type GPUVectorDynamicBufferProps,
  type GPUVectorFromAppendableProps,
  type GPUVectorFromBufferProps,
  type GPUVectorFromDataProps,
  type GPUVectorFromInterleavedProps
} from './gpu-vector';
export {
  getGPUDataBuffersForLayout,
  getGPUDataByteOffsetsForLayout,
  getGPUVectorBuffer,
  getGPUVectorBuffersForLayout,
  getGPUVectorData,
  getRequiredGPUVector,
  type GPUVectorCollection
} from './gpu-vector-utils';
export {
  getGPUVectorElementFormat,
  getGPUVectorFormatInfo,
  isFixedSizeListGPUVectorFormat,
  isGPUVectorFormatCompatibleWithShaderType,
  isValueListGPUVectorFormat,
  isVertexListGPUVectorFormat,
  type FixedSizeList,
  type GPUVectorFormat,
  type GPUVectorFormatInfo,
  type ValueList,
  type VertexList
} from './gpu-vector-format';
export {
  getDataTypeByteLength,
  getDataTypeFromTypedArray,
  getTypedArrayFromDataType
} from '@luma.gl/core/api';

export {getGPUVectorChunks, type GPUVectorChunk} from './gpu-vector-chunks';

export type {GPUVectorLike, GPUVectorInput} from './gpu-vector-like';

export {CPUData, type CPUDataProps} from './cpu-data';
export {CPUVector, type CPUVectorProps} from './cpu-vector';

export {makeGPUVectorFromCPUVector, makeCPUVectorFromGPUVector} from './cpu-gpu-vector-transfer';

export {
  getGPUVectorWGSLLayout,
  type GPUVectorWGSLFormat,
  type GPUVectorWGSLLayout,
  type GPUVectorWGSLScalarFormat
} from './gpu-vector-wgsl-layout';

export {convertCPUColors, resolveColorOutputFormat} from './color-conversion';
export type {ColorOutputFormat, ColorConversionOptions} from './color-conversion';

export {
  GPU_TABLE_INDEX_COLUMN_NAME,
  isGPUTableIndexColumnName,
  type GPUField,
  type GPUSchema,
  type GPUTypeMap
} from '../gpu-tables/table/gpu-schema';
export {
  GPURecordBatch,
  type GPUDataMap,
  type GPURecordBatchFromDataProps,
  type GPURecordBatchProps,
  type GPURecordBatchSourceInfo
} from '../gpu-tables/table/gpu-record-batch';
export {
  GPUTable,
  type GPUColumn,
  type GPUColumnMap,
  type GPUTableDetachBatchesOptions,
  type GPUTableFromBatchesProps,
  type GPUTableFromColumnsProps,
  type GPUTableFromSchemaProps,
  type GPUTableFromVectorsProps,
  type GPUTablePackBatchesOptions,
  type GPUTableProps
} from '../gpu-tables/table/gpu-table';

export {GPURenderable} from '../gpu-tables/engine/gpu-renderable';

export {
  GPUTableComputation,
  type GPUTableComputationBatch,
  type GPUTableComputationProps
} from '../gpu-tables/engine/gpu-table-computation';
export {
  getGPUInputAttributeNames,
  validateGPUInputVectors,
  type GPUInputColumns,
  type GPUInputDeclaration,
  type GPUInputKind,
  type GPUInputSchema,
  type GPUInputVectors
} from '../gpu-tables/engine/gpu-input-schema';
export {
  GPUTableShaderBindings,
  getGPUTableRowMultiplierFieldName,
  type GPUTableShaderBindingBatch,
  type GPUTableShaderBindingsProps
} from '../gpu-tables/engine/gpu-table-shader-bindings';
export {
  makeGPUSceneFromCPUScene,
  makeGPUScenePartitionsFromGPUTable,
  type GPUSceneCPUAdapterContext,
  type GPUSceneCPUAdapterProps,
  type GPUSceneTableAdapterProps,
  type GPUSceneTableAdapterResult,
  type GPUSceneTableAdapterStats,
  type GPUSceneTableColumnNames,
  type GPUSceneTablePartition
} from '../gpu-tables/engine/gpu-scene-adapters';
export {
  GPUTableBufferPlanner,
  type GPUTableBufferGroup,
  type GPUTableBufferGroupKind,
  type GPUTableBufferMapping,
  type GPUTableBufferPlan,
  type GPUTableBufferPlannerMode,
  type GPUTableBufferPlannerModelInfo,
  type GPUTableBufferPlannerProps,
  type GPUTableColumnDescriptor,
  type GPUTableColumnPriority,
  type GPUTablePlannedColumn
} from '../gpu-tables/utils/gpu-table-buffer-planner';
export {
  getGeneratedBufferBatchByteLimit,
  planGeneratedBufferBatches,
  type GeneratedBufferBatch,
  type GeneratedBufferBatchPlannerProps
} from '../gpu-tables/utils/generated-buffer-batches';

export {GPUBatchHashIndex} from '../gpu-core/gpu-batch-hash-index';

export {GPUBatchSort} from '../gpu-core/gpu-batch-sort';

export type {GPUBatchSortProps} from '../gpu-core/gpu-batch-sort';

export type {GPUBatchHashIndexProps} from '../gpu-core/gpu-batch-hash-index';

export {GPUBatchHashJoin} from '../gpu-core/gpu-batch-hash-join';
export type {GPUBatchHashJoinProps, GPUBatchHashJoinStats} from '../gpu-core/gpu-batch-hash-join';
