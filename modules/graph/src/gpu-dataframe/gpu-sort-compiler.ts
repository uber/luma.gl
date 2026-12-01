// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import type {GPUTypeMap} from '@luma.gl/graph/gpu-data';
import {GPUBatchSort} from '../gpu-core/gpu-batch-sort';
import {
  type GPUCommandGraph,
  type GPUGraphBufferUse,
  type GPUGraphDataView
} from '../gpu-core/gpu-command-graph';
import {createTransientVectorView, getViewElementOffset} from '../gpu-core/graph-data-view-utils';
import {
  LU_ANALYTICS_WORKGROUP_SIZE,
  addGPUAnalyticsComputePass,
  getGPUAnalyticsShaderType,
  getGPUAnalyticsInvocationIndexSource,
  getGPUAnalyticsVector,
  validateGPUAnalyticsSource,
  type GPUAnalyticsScalarFormat
} from './gpu-analytics-compiler-utils';
import type {GPUDataFrame} from './gpu-data-frame';
import type {GPUDataFrameDerivedColumn} from './gpu-data-frame-query';
import type {GPUExpression} from './gpu-expression';
import {
  CompiledGPUDataFrameQuery,
  planGPUDataFrameExtendedQuery,
  type GPUDataFrameSortContribution,
  type CompiledGPUDataFrameQueryProps,
  type GPUDataFrameQueryExtensionContext,
  type GPUDataFrameQueryExtensionResult,
  type GPUDataFrameQueryParameters
} from './gpu-query-compiler';
import type {GPUDataFrameNormalizedSortOptions} from './gpu-sort-query';

const MAXIMUM_UINT32 = 0xffffffff;

type GPUSortChunk = {
  input: GPUGraphDataView<GPUAnalyticsScalarFormat>;
  selection: GPUGraphDataView<'uint32'>;
  validity?: GPUGraphDataView<'uint32'>;
  encodedKeys: GPUGraphDataView<'uint32'>;
  localIndices: GPUGraphDataView<'uint32'>;
  sortedKeys: GPUGraphDataView<'uint32'>;
  sortedIndices: GPUGraphDataView<'uint32'>;
};

/** Stable, source-batch-preserving numeric row ordering with optional per-batch top-K limits. */
export class CompiledGPUDataFrameSort<
  T extends GPUTypeMap = GPUTypeMap
> extends CompiledGPUDataFrameQuery<T> {
  /** Selected numeric source or derived column used to produce the row permutation. */
  readonly sortColumn: keyof T & string;
  /** Final order of valid numeric source values. */
  readonly direction: GPUDataFrameNormalizedSortOptions['direction'];
  /** Placement of explicitly null source rows, outside the numeric/NaN groups. */
  readonly nulls: GPUDataFrameNormalizedSortOptions['nulls'];
  /** Placement of NaN source rows within the non-null group. */
  readonly nans: GPUDataFrameNormalizedSortOptions['nans'];
  /** Stable sort algorithm requested independently for every source batch. */
  readonly algorithm: GPUDataFrameNormalizedSortOptions['algorithm'];
  /** Optional maximum number of retained rows in each original source batch. */
  readonly limit?: number;

  /** @internal */
  constructor(
    props: CompiledGPUDataFrameQueryProps<T>,
    column: keyof T & string,
    options: GPUDataFrameNormalizedSortOptions
  ) {
    super(props);
    this.sortColumn = column;
    this.direction = options.direction;
    this.nulls = options.nulls;
    this.nans = options.nans;
    this.algorithm = options.algorithm;
    this.limit = options.limit;
  }
}

/** Plans stable numeric ordering without repacking source batches. */
export function planGPUDataFrameSort<Source extends GPUTypeMap, Selection extends GPUTypeMap>(
  source: GPUDataFrame<Source>,
  predicates: readonly GPUExpression<boolean, string>[],
  selectedColumns: readonly (keyof Selection & string)[],
  derivedColumns: readonly GPUDataFrameDerivedColumn[],
  column: keyof Selection & string,
  options: GPUDataFrameNormalizedSortOptions
) {
  return planGPUDataFrameExtendedQuery<
    Source,
    Selection,
    Selection,
    CompiledGPUDataFrameSort<Selection>,
    Pick<GPUDataFrameSortContribution, 'ordering'>
  >(
    source,
    predicates,
    selectedColumns,
    derivedColumns,
    {prepare: context => addGPUBatchSortToGraph(context, column, options)},
    ({rowIndices, selectedCounts}) => ({ordering: {rowIndices, selectedCounts}}),
    () => {
      validateGPUAnalyticsSource(source, [column]);
      validateGPUSortSourceOffsets(source);
    }
  );
}

/** Ensures stable source-row identifiers remain exactly representable by uint32 output vectors. */
function validateGPUSortSourceOffsets<Source extends GPUTypeMap>(
  source: GPUDataFrame<Source>
): void {
  let sourceOffset = 0;
  for (const batch of source.batches) {
    const offset = batch.sourceInfo?.sourceRowIndexOffset ?? sourceOffset;
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > MAXIMUM_UINT32 ||
      offset + Math.max(batch.numRows - 1, 0) > MAXIMUM_UINT32
    ) {
      throw new Error('GPUDataFrame sort source-row identities must fit uint32');
    }
    sourceOffset += batch.numRows;
  }
}

/** Composes one stable full-width numeric sort and one stable selected/null/NaN class sort. */
function addGPUBatchSortToGraph<Selection extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  column: keyof Selection & string,
  options: GPUDataFrameNormalizedSortOptions
): GPUDataFrameQueryExtensionResult<Selection, CompiledGPUDataFrameSort<Selection>> {
  const graph = context.graph;
  const id = `${context.queryId}-sort`;
  const vector = getGPUAnalyticsVector(context, column);
  const input = graph.importGPUVector(`${id}-input`, vector);
  const field = context.table.schema.fields.find(candidate => candidate.name === column);
  const validityVector = field?.nullable ? context.validity[column] : undefined;
  if (field?.nullable && !validityVector && input.length > 0) {
    throw new Error(`GPUDataFrame nullable sort column "${column}" requires GPU validity`);
  }
  const validity = validityVector
    ? graph.importGPUVector(`${id}-source-validity`, validityVector)
    : undefined;

  const encodedKeys = createTransientVectorView(graph, `${id}-encoded-keys`, context.selectionMask);
  const localIndices = createTransientVectorView(
    graph,
    `${id}-local-indices`,
    context.selectionMask
  );
  const sortedKeys = createTransientVectorView(graph, `${id}-sorted-keys`, context.selectionMask);
  const sortedIndices = createTransientVectorView(
    graph,
    `${id}-sorted-indices`,
    context.selectionMask
  );

  for (const [batchIndex, values] of input.data.entries()) {
    if (values.length === 0) {
      continue;
    }
    addGPUSortEncodeKeysPass(graph, `${id}-encode-batch-${batchIndex}`, {
      input: values,
      selection: context.selectionMask.data[batchIndex],
      validity: validity?.data[batchIndex],
      encodedKeys: encodedKeys.data[batchIndex],
      localIndices: localIndices.data[batchIndex],
      sortedKeys: sortedKeys.data[batchIndex],
      sortedIndices: sortedIndices.data[batchIndex]
    });
  }

  graph.add(
    new GPUBatchSort({
      id: `${id}-numeric`,
      keys: encodedKeys,
      values: localIndices,
      outputKeys: sortedKeys,
      outputValues: sortedIndices,
      direction: options.direction,
      algorithm: options.algorithm
    })
  );

  for (const [batchIndex, values] of input.data.entries()) {
    if (values.length === 0) {
      continue;
    }
    addGPUSortEncodeClassesPass(
      graph,
      `${id}-classify-batch-${batchIndex}`,
      {
        input: values,
        selection: context.selectionMask.data[batchIndex],
        validity: validity?.data[batchIndex],
        encodedKeys: encodedKeys.data[batchIndex],
        localIndices: localIndices.data[batchIndex],
        sortedKeys: sortedKeys.data[batchIndex],
        sortedIndices: sortedIndices.data[batchIndex]
      },
      options
    );
  }

  graph.add(
    new GPUBatchSort({
      id: `${id}-classes`,
      keys: sortedKeys,
      values: sortedIndices,
      outputKeys: encodedKeys,
      outputValues: localIndices,
      direction: 'ascending',
      algorithm: options.algorithm
    })
  );

  let sourceOffset = 0;
  for (const [batchIndex, batch] of context.table.batches.entries()) {
    if (batch.numRows > 0) {
      addGPUSortPublishPermutationPass(graph, `${id}-publish-batch-${batchIndex}`, {
        sortedClasses: encodedKeys.data[batchIndex],
        sortedIndices: localIndices.data[batchIndex],
        selection: context.selectionMask.data[batchIndex],
        outputIndices: context.rowIndices.data[batchIndex],
        selectedCount: context.selectedCounts.data[batchIndex],
        sourceOffset: batch.sourceInfo?.sourceRowIndexOffset ?? sourceOffset,
        limit: options.limit ?? MAXIMUM_UINT32
      });
    }
    sourceOffset += batch.numRows;
  }

  return {
    table: context.table,
    validity: context.validity,
    dictionaries: context.dictionaries,
    createCompiled: props => new CompiledGPUDataFrameSort(props, column, options)
  };
}

/** Encodes signed/floating order into the complete unsigned domain and preserves stable ties. */
function addGPUSortEncodeKeysPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  chunk: GPUSortChunk
): void {
  const shaderType = getGPUAnalyticsShaderType(chunk.input.format);
  const nullable = Boolean(chunk.validity);
  const validityBinding = nullable
    ? '@group(0) @binding(1) var<storage, read> validityValues: array<u32>;'
    : '';
  const keyBindingIndex = nullable ? 2 : 1;
  const validityOffset = chunk.validity ? getViewElementOffset(chunk.validity) : 0;
  const isNull = nullable ? 'validityValues[VALIDITY_OFFSET + index] == 0u' : 'false';
  const nanExpression =
    chunk.input.format === 'float32'
      ? '(bitcast<u32>(value) & 0x7fffffffu) > 0x7f800000u'
      : 'false';
  const key = getGPUSortNumericKeyExpression(chunk.input.format);
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${chunk.input.length}u;
const INPUT_OFFSET: u32 = ${getViewElementOffset(chunk.input)}u;
const VALIDITY_OFFSET: u32 = ${validityOffset}u;
const KEY_OFFSET: u32 = ${getViewElementOffset(chunk.encodedKeys)}u;
const INDEX_OFFSET: u32 = ${getViewElementOffset(chunk.localIndices)}u;
@group(0) @binding(0) var<storage, read> inputValues: array<${shaderType}>;
${validityBinding}
@group(0) @binding(${keyBindingIndex}) var<storage, read_write> outputKeys: array<u32>;
@group(0) @binding(${keyBindingIndex + 1}) var<storage, read_write> outputIndices: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, chunk.input.length)}
  if (index < ELEMENT_COUNT) {
    let value = inputValues[INPUT_OFFSET + index];
    let isNull = ${isNull};
    let isNaN = ${nanExpression};
    outputKeys[KEY_OFFSET + index] = select(${key}, 0u, isNull || isNaN);
    outputIndices[INDEX_OFFSET + index] = index;
  }
}`;
  const resources: GPUGraphBufferUse[] = [{buffer: chunk.input, usage: 'storage-read'}];
  const bindings: Record<string, GPUGraphDataView> = {inputValues: chunk.input};
  if (chunk.validity) {
    resources.push({buffer: chunk.validity, usage: 'storage-read'});
    bindings['validityValues'] = chunk.validity;
  }
  resources.push(
    {buffer: chunk.encodedKeys, usage: 'storage-write'},
    {buffer: chunk.localIndices, usage: 'storage-write'}
  );
  bindings['outputKeys'] = chunk.encodedKeys;
  bindings['outputIndices'] = chunk.localIndices;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources,
    bindings,
    length: chunk.input.length
  });
}

/** Maps numeric storage formats into monotonic unsigned keys without dropping any value bits. */
function getGPUSortNumericKeyExpression(format: GPUAnalyticsScalarFormat): string {
  switch (format) {
    case 'uint32':
      return 'value';
    case 'sint32':
      return 'bitcast<u32>(value) ^ 0x80000000u';
    case 'float32':
      return 'select(bitcast<u32>(value), 0u, value == 0.0) ^ select(0x80000000u, 0xffffffffu, (bitcast<u32>(value) & 0x80000000u) != 0u && value != 0.0)';
  }
}

/** Stably ranks selected numeric, NaN, null, and rejected rows after the numeric permutation. */
function addGPUSortEncodeClassesPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  chunk: GPUSortChunk,
  options: GPUDataFrameNormalizedSortOptions
): void {
  const shaderType = getGPUAnalyticsShaderType(chunk.input.format);
  const nullable = Boolean(chunk.validity);
  const validityBinding = nullable
    ? '@group(0) @binding(3) var<storage, read> validityValues: array<u32>;'
    : '';
  const outputBindingIndex = nullable ? 4 : 3;
  const validityOffset = chunk.validity ? getViewElementOffset(chunk.validity) : 0;
  const isNull = nullable ? 'validityValues[VALIDITY_OFFSET + localIndex] == 0u' : 'false';
  const nanExpression =
    chunk.input.format === 'float32'
      ? '(bitcast<u32>(value) & 0x7fffffffu) > 0x7f800000u'
      : 'false';
  const nullRank = options.nulls === 'first' ? 0 : 2;
  const nanRank =
    options.nulls === 'first'
      ? options.nans === 'first'
        ? 1
        : 2
      : options.nans === 'first'
        ? 0
        : 1;
  const numericRank =
    options.nulls === 'first'
      ? options.nans === 'first'
        ? 2
        : 1
      : options.nans === 'first'
        ? 1
        : 0;
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${chunk.input.length}u;
const INPUT_OFFSET: u32 = ${getViewElementOffset(chunk.input)}u;
const SELECTION_OFFSET: u32 = ${getViewElementOffset(chunk.selection)}u;
const INDEX_OFFSET: u32 = ${getViewElementOffset(chunk.sortedIndices)}u;
const VALIDITY_OFFSET: u32 = ${validityOffset}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(chunk.sortedKeys)}u;
@group(0) @binding(0) var<storage, read> inputValues: array<${shaderType}>;
@group(0) @binding(1) var<storage, read> selectionMask: array<u32>;
@group(0) @binding(2) var<storage, read> sortedIndices: array<u32>;
${validityBinding}
@group(0) @binding(${outputBindingIndex}) var<storage, read_write> outputClasses: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, chunk.input.length)}
  if (index < ELEMENT_COUNT) {
    let localIndex = sortedIndices[INDEX_OFFSET + index];
    let value = inputValues[INPUT_OFFSET + localIndex];
    let isNull = ${isNull};
    let isNaN = ${nanExpression};
    var rank = ${numericRank}u;
    if (isNaN) { rank = ${nanRank}u; }
    if (isNull) { rank = ${nullRank}u; }
    if (selectionMask[SELECTION_OFFSET + localIndex] == 0u) { rank = 3u; }
    outputClasses[OUTPUT_OFFSET + index] = rank;
  }
}`;
  const resources: GPUGraphBufferUse[] = [
    {buffer: chunk.input, usage: 'storage-read'},
    {buffer: chunk.selection, usage: 'storage-read'},
    {buffer: chunk.sortedIndices, usage: 'storage-read'}
  ];
  const bindings: Record<string, GPUGraphDataView> = {
    inputValues: chunk.input,
    selectionMask: chunk.selection,
    sortedIndices: chunk.sortedIndices
  };
  if (chunk.validity) {
    resources.push({buffer: chunk.validity, usage: 'storage-read'});
    bindings['validityValues'] = chunk.validity;
  }
  resources.push({buffer: chunk.sortedKeys, usage: 'storage-write'});
  bindings['outputClasses'] = chunk.sortedKeys;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources,
    bindings,
    length: chunk.input.length
  });
}

/** Publishes stable source identities and keeps masks/counts consistent with each batch's top-K. */
function addGPUSortPublishPermutationPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  props: {
    sortedClasses: GPUGraphDataView<'uint32'>;
    sortedIndices: GPUGraphDataView<'uint32'>;
    selection: GPUGraphDataView<'uint32'>;
    outputIndices: GPUGraphDataView<'uint32'>;
    selectedCount: GPUGraphDataView<'uint32'>;
    sourceOffset: number;
    limit: number;
  }
): void {
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.sortedIndices.length}u;
const CLASS_OFFSET: u32 = ${getViewElementOffset(props.sortedClasses)}u;
const LOCAL_INDEX_OFFSET: u32 = ${getViewElementOffset(props.sortedIndices)}u;
const MASK_OFFSET: u32 = ${getViewElementOffset(props.selection)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.outputIndices)}u;
const COUNT_OFFSET: u32 = ${getViewElementOffset(props.selectedCount)}u;
const SOURCE_OFFSET: u32 = ${props.sourceOffset}u;
const ROW_LIMIT: u32 = ${props.limit}u;
@group(0) @binding(0) var<storage, read> sortedClasses: array<u32>;
@group(0) @binding(1) var<storage, read> sortedIndices: array<u32>;
@group(0) @binding(2) var<storage, read_write> selectionMask: array<u32>;
@group(0) @binding(3) var<storage, read_write> outputIndices: array<u32>;
@group(0) @binding(4) var<storage, read_write> selectedCounts: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, props.sortedIndices.length)}
  if (index < ELEMENT_COUNT) {
    let localIndex = sortedIndices[LOCAL_INDEX_OFFSET + index];
    let selected = sortedClasses[CLASS_OFFSET + index] != 3u && index < ROW_LIMIT;
    selectionMask[MASK_OFFSET + localIndex] = select(0u, 1u, selected);
    outputIndices[OUTPUT_OFFSET + index] = select(0u, SOURCE_OFFSET + localIndex, selected);
    if (index == 0u) {
      selectedCounts[COUNT_OFFSET] = min(selectedCounts[COUNT_OFFSET], ROW_LIMIT);
    }
  }
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: props.sortedClasses, usage: 'storage-read'},
      {buffer: props.sortedIndices, usage: 'storage-read'},
      {buffer: props.selection, usage: 'storage-write'},
      {buffer: props.outputIndices, usage: 'storage-write'},
      {buffer: props.selectedCount, usage: 'storage-read-write'}
    ],
    bindings: {
      sortedClasses: props.sortedClasses,
      sortedIndices: props.sortedIndices,
      selectionMask: props.selection,
      outputIndices: props.outputIndices,
      selectedCounts: props.selectedCount
    },
    length: props.sortedIndices.length
  });
}
