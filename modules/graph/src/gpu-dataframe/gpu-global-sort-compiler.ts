// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import {assert} from '@luma.gl/core/api';
import {type GPUVector, type GPUTypeMap} from '@luma.gl/graph/gpu-data';
import {GPUScan} from '../gpu-core/gpu-scan';
import {createTransientVectorView} from '../gpu-core/graph-data-view-utils';
import {
  type GPUCommandGraph,
  type GPUGraphBufferUse,
  type GPUGraphDataView
} from '../gpu-core/gpu-command-graph';
import {GPUReduction} from '../gpu-core/gpu-reduction';
import {GPUSort} from '../gpu-core/gpu-sort';
import {GPUVisibilityWorkflow} from '../gpu-core/gpu-visibility-workflow';
import {createTransientView, getViewElementOffset} from '../gpu-core/graph-data-view-utils';
import {
  LU_ANALYTICS_WORKGROUP_SIZE,
  addGPUAnalyticsComputePass,
  createGPUAnalyticsOutputVector,
  getGPUAnalyticsInvocationIndexSource,
  getGPUAnalyticsShaderType,
  getGPUAnalyticsVector,
  validateGPUAnalyticsOutputLength,
  validateGPUAnalyticsSource,
  type GPUAnalyticsScalarFormat
} from './gpu-analytics-compiler-utils';
import type {GPUDataFrame} from './gpu-data-frame';
import type {GPUDataFrameDerivedColumn} from './gpu-data-frame-query';
import type {GPUExpression} from './gpu-expression';
import {
  CompiledGPUDataFrameQuery,
  planGPUDataFrameExtendedQuery,
  projectGPUDataFrameQueryResult,
  type CompiledGPUDataFrameQueryProps,
  type GPUDataFrameContributionSelection,
  type GPUDataFrameSortContribution,
  type GPUDataFrameQueryExtensionContext,
  type GPUDataFrameQueryExtensionResult,
  type GPUDataFrameQueryParameters
} from './gpu-query-compiler';
import {CompiledGPUDataFrameSort} from './gpu-sort-compiler';
import type {GPUDataFrameNormalizedSortOptions} from './gpu-sort-query';

const MAXIMUM_UINT32 = 0xffffffff;
const MAXIMUM_GLOBAL_SORT_ROWS = 0x80000000;

type GPUGlobalSortScratch = {
  encodedKeys: GPUGraphDataView<'uint32'>;
  sourceOrdinals: GPUGraphDataView<'uint32'>;
  sortedKeys: GPUGraphDataView<'uint32'>;
  sortedOrdinals: GPUGraphDataView<'uint32'>;
  sourceClasses: GPUGraphDataView<'uint32'>;
  sourceRows: GPUGraphDataView<'uint32'>;
};

/** Stable cross-batch ordering with explicit GPU-owned global row identities and selected count. */
export class CompiledGPUDataFrameGlobalSort<
  T extends GPUTypeMap = GPUTypeMap
> extends CompiledGPUDataFrameSort<T> {
  /** One dense globally ordered source-row permutation; only the selected prefix is meaningful. */
  readonly globalRowIndices: GPUVector<'uint32'>;
  /** One GPU-resident count of selected rows after applying the optional global page. */
  readonly globalSelectedCount: GPUVector<'uint32'>;

  /** @internal */
  constructor(
    props: CompiledGPUDataFrameQueryProps<T>,
    column: keyof T & string,
    options: GPUDataFrameNormalizedSortOptions,
    globalRowIndices: GPUVector<'uint32'>,
    globalSelectedCount: GPUVector<'uint32'>
  ) {
    super(props, column, options);
    this.globalRowIndices = globalRowIndices;
    this.globalSelectedCount = globalSelectedCount;
  }
}

/** One globally ordered column and its stable sort controls. @internal */
export type GPUGlobalSortKey<Column extends string = string> = Readonly<{
  column: Column;
  options: GPUDataFrameNormalizedSortOptions;
}>;

/** Adds explicit globally stable ordering while leaving source buffers and batches untouched. */
export function planGPUDataFrameGlobalSort<Source extends GPUTypeMap, Selection extends GPUTypeMap>(
  source: GPUDataFrame<Source>,
  predicates: readonly GPUExpression<boolean, string>[],
  selectedColumns: readonly (keyof Selection & string)[],
  derivedColumns: readonly GPUDataFrameDerivedColumn[],
  column: keyof Selection & string,
  options: GPUDataFrameNormalizedSortOptions,
  resultColumns?: readonly (keyof Selection & string)[],
  additionalKeys: readonly GPUGlobalSortKey<keyof Selection & string>[] = []
) {
  const keys = [{column, options}, ...additionalKeys];
  return planGPUDataFrameExtendedQuery<
    Source,
    Selection,
    Selection,
    CompiledGPUDataFrameGlobalSort<Selection>,
    GPUDataFrameContributionSelection & Pick<GPUDataFrameSortContribution, 'ordering'>
  >(
    source,
    predicates,
    selectedColumns,
    derivedColumns,
    {
      prepare: context => addGPUGlobalSortToGraph(context, keys, resultColumns)
    },
    (views, _selection, ordering) => {
      // Global sorting always publishes a separate permutation and count.
      assert(ordering);
      return {...views, ordering};
    },
    graph => {
      validateGPUAnalyticsSource(
        source,
        keys.map(key => key.column)
      );
      validateGPUGlobalSortCapacity(source, graph);
    }
  );
}

/** Compacts the filtered source-order page without sorting or reading GPU counts on the CPU. */
export function planGPUDataFrameSourcePage<Selection extends GPUTypeMap>(
  source: GPUDataFrame,
  predicates: readonly GPUExpression<boolean, string>[],
  columns: readonly (keyof Selection & string)[],
  derivedColumns: readonly GPUDataFrameDerivedColumn[],
  offset: number,
  limit: number
) {
  return planGPUDataFrameExtendedQuery<
    GPUTypeMap,
    Selection,
    Selection,
    CompiledGPUDataFrameQuery<Selection>,
    GPUDataFrameContributionSelection
  >(
    source,
    predicates,
    columns,
    derivedColumns,
    {
      prepare: context => {
        addGPUDataFrameSourcePage(context, offset, limit);
        return {
          table: context.table,
          validity: context.validity,
          dictionaries: context.dictionaries,
          createCompiled: props => new CompiledGPUDataFrameQuery(props)
        };
      }
    },
    views => views,
    () => {
      if (source.numRows > MAXIMUM_UINT32)
        throw new Error('GPUDataFrame source pagination requires a Uint32 source row count');
    }
  );
}

/** Applies a source-order window to an existing GPU selection and recompacts its batches. @internal */
export function addGPUDataFrameSourcePage<Selection extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  offset: number,
  limit: number
): void {
  const {graph} = context;
  if (context.selectionMask.length === 0) return;
  /** Transient exclusive rank of each row among the WHERE-selected rows. */
  const ranks = createTransientVectorView(
    graph,
    context.queryId + '-page-ranks',
    context.selectionMask
  );
  graph.add(
    new GPUScan({
      id: context.queryId + '-page-scan',
      input: context.selectionMask,
      output: ranks
    })
  );
  /** Fallback source IDs for batches without an explicit offset. */
  let sourceOffset = 0;
  for (const [batchIndex, batch] of context.table.batches.entries()) {
    /** Filters the existing mask using the global source-order rank. */
    const selection = context.selectionMask.data[batchIndex];
    if (selection.length) {
      /** Ensures unselected rows stay unselected even if their prefix is in the page. */
      const id = context.queryId + '-page-' + batchIndex;
      addGPUGlobalTopKSelectionPass(graph, id, {
        ranks: ranks.data[batchIndex],
        selection,
        globalOffset: 0,
        offset,
        limit,
        preserveSelection: true
      });
      graph.add(
        new GPUVisibilityWorkflow({
          id: id + '-compact',
          predicates: [{kind: 'selection', mask: selection}],
          outputMask: selection,
          output: context.rowIndices.data[batchIndex],
          count: context.selectedCounts.data[batchIndex],
          firstSourceIndex: batch.sourceInfo?.sourceRowIndexOffset ?? sourceOffset
        })
      );
    }
    sourceOffset += batch.numRows;
  }
}

/** Validates source identity, packed sort length, and storage capacity before GPU allocations. */
export function validateGPUGlobalSortCapacity<Source extends GPUTypeMap>(
  source: GPUDataFrame<Source>,
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>
): void {
  if (source.numRows > MAXIMUM_GLOBAL_SORT_ROWS) {
    throw new Error('GPUDataFrame global sorting supports at most 2147483648 source rows');
  }
  if (source.numRows > 0) {
    validateGPUAnalyticsOutputLength(graph, source.numRows);
  }
  let fallbackOffset = 0;
  for (const batch of source.batches) {
    const offset = batch.sourceInfo?.sourceRowIndexOffset ?? fallbackOffset;
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > MAXIMUM_UINT32 ||
      offset + Math.max(batch.numRows - 1, 0) > MAXIMUM_UINT32
    ) {
      throw new Error('GPUDataFrame global sort source-row identities must fit uint32');
    }
    fallbackOffset += batch.numRows;
  }
}

/** Stages keys and identities explicitly, then stably orders numeric values and null/NaN classes. */
function addGPUGlobalSortToGraph<Selection extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  keys: readonly GPUGlobalSortKey<keyof Selection & string>[],
  resultColumns?: readonly (keyof Selection & string)[]
): GPUDataFrameQueryExtensionResult<Selection, CompiledGPUDataFrameGlobalSort<Selection>> {
  const prefix = `${context.queryId}-global-sort`;
  const ownedVectors: GPUVector[] = [];

  try {
    const {column, options} = keys[0];
    const {globalRowIndices, globalSelectedCount} = addGPUGlobalOrdering(
      context,
      keys,
      ownedVectors,
      prefix
    );

    const projection = resultColumns && projectGPUDataFrameQueryResult(context, resultColumns);
    return {
      table: projection?.table ?? context.table,
      validity: projection?.validity ?? context.validity,
      dictionaries: projection?.dictionaries ?? context.dictionaries,
      ownedTables: projection ? [projection] : [],
      ownedVectors,
      resultOrdering: {rowIndices: globalRowIndices, selectedCounts: globalSelectedCount},
      createCompiled: props =>
        new CompiledGPUDataFrameGlobalSort(
          props,
          column,
          options,
          globalRowIndices,
          globalSelectedCount
        )
    };
  } catch (error) {
    for (const vector of ownedVectors) {
      vector.destroy();
    }
    throw error;
  }
}

/** Orders a prepared table and its selection within the caller's open graph. @internal */
export function addGPUGlobalOrdering<Selection extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  keys: readonly GPUGlobalSortKey<keyof Selection & string>[],
  ownedVectors: GPUVector[],
  prefix: string
): {globalRowIndices: GPUVector<'uint32'>; globalSelectedCount: GPUVector<'uint32'>} {
  const {graph} = context;
  const {options} = keys[0];
  const length = context.table.numRows;
  const globalRowIndices = createGPUAnalyticsOutputVector(
    graph.device,
    `${prefix}-row-indices`,
    'uint32',
    length
  );
  ownedVectors.push(globalRowIndices);
  const globalSelectedCount = createGPUAnalyticsOutputVector(
    graph.device,
    `${prefix}-selected-count`,
    'uint32',
    1
  );
  ownedVectors.push(globalSelectedCount);
  const globalRows = graph.importGPUVector(`${prefix}-row-vector`, globalRowIndices).data[0];
  const selectedCount = graph.importGPUVector(`${prefix}-count-vector`, globalSelectedCount)
    .data[0];

  graph.add(
    new GPUReduction({
      id: `${prefix}-count-selected`,
      input: context.selectedCounts,
      output: selectedCount,
      operation: 'sum'
    })
  );

  if (length > 0) {
    const scratch = createGPUGlobalSortScratch(graph, prefix, length);
    // Stable sorts transfer the ordering of less significant keys through ties.
    for (let index = keys.length - 1; index >= 0; index--) {
      addGPUGlobalSortKeyPasses(
        context,
        `${prefix}-key-${index}`,
        keys[index],
        scratch,
        index === keys.length - 1
      );
    }

    addGPUGlobalSortPublishPass(graph, `${prefix}-publish`, {
      scratch,
      output: globalRows,
      count: selectedCount,
      offset: options.offset ?? 0,
      limit: options.limit ?? MAXIMUM_UINT32
    });

    if (options.offset || options.limit !== undefined) {
      let globalOffset = 0;
      let fallbackOffset = 0;
      for (const [batchIndex, batch] of context.table.batches.entries()) {
        if (batch.numRows > 0) {
          const selection = context.selectionMask.data[batchIndex];
          addGPUGlobalTopKSelectionPass(graph, `${prefix}-select-batch-${batchIndex}`, {
            ranks: scratch.sourceClasses,
            selection,
            globalOffset,
            offset: options.offset ?? 0,
            limit: options.limit ?? MAXIMUM_UINT32
          });
          graph.add(
            new GPUVisibilityWorkflow({
              id: `${prefix}-visibility-batch-${batchIndex}`,
              predicates: [{kind: 'selection', mask: selection}],
              outputMask: selection,
              output: context.rowIndices.data[batchIndex],
              count: context.selectedCounts.data[batchIndex],
              firstSourceIndex: batch.sourceInfo?.sourceRowIndexOffset ?? fallbackOffset
            })
          );
        }
        globalOffset += batch.numRows;
        fallbackOffset += batch.numRows;
      }
    }
  }
  return {globalRowIndices, globalSelectedCount};
}

/** Stages and stably sorts one key, starting from the permutation of less significant keys. */
function addGPUGlobalSortKeyPasses<Selection extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  prefix: string,
  {column, options}: GPUGlobalSortKey<keyof Selection & string>,
  scratch: GPUGlobalSortScratch,
  initialize: boolean
): void {
  const graph = context.graph;
  const input = graph.importGPUVector(`${prefix}-input`, getGPUAnalyticsVector(context, column));
  const field = context.table.schema.fields.find(candidate => candidate.name === column);
  const validityVector = field?.nullable ? context.validity[column] : undefined;
  if (field?.nullable && !validityVector && input.length > 0) {
    throw new Error(`GPUDataFrame nullable global sort column "${column}" requires GPU validity`);
  }
  const validity = validityVector
    ? graph.importGPUVector(`${prefix}-source-validity`, validityVector)
    : undefined;

  let globalOffset = 0;
  let fallbackOffset = 0;
  for (const [batchIndex, batch] of context.table.batches.entries()) {
    if (batch.numRows > 0) {
      addGPUGlobalSortStagePass(graph, `${prefix}-stage-batch-${batchIndex}`, {
        input: input.data[batchIndex],
        selection: context.selectionMask.data[batchIndex],
        validity: validity?.data[batchIndex],
        scratch,
        globalOffset,
        sourceOffset: batch.sourceInfo?.sourceRowIndexOffset ?? fallbackOffset,
        options,
        initialize
      });
    }
    globalOffset += batch.numRows;
    fallbackOffset += batch.numRows;
  }

  if (!initialize) {
    addGPUGlobalSortGatherPass(graph, `${prefix}-gather-keys`, {
      ordinals: scratch.sourceOrdinals,
      input: scratch.encodedKeys,
      output: scratch.sortedKeys
    });
  }
  graph.add(
    new GPUSort({
      id: `${prefix}-numeric`,
      keys: initialize ? scratch.encodedKeys : scratch.sortedKeys,
      values: scratch.sourceOrdinals,
      outputKeys: initialize ? scratch.sortedKeys : scratch.encodedKeys,
      outputValues: scratch.sortedOrdinals,
      direction: options.direction,
      algorithm: options.algorithm
    })
  );

  addGPUGlobalSortGatherPass(graph, `${prefix}-gather-classes`, {
    ordinals: scratch.sortedOrdinals,
    input: scratch.sourceClasses,
    output: scratch.sortedKeys
  });
  graph.add(
    new GPUSort({
      id: `${prefix}-classes`,
      keys: scratch.sortedKeys,
      values: scratch.sortedOrdinals,
      outputKeys: scratch.encodedKeys,
      outputValues: scratch.sourceOrdinals,
      direction: 'ascending',
      algorithm: options.algorithm
    })
  );
}

/** Allocates only explicit global permutation scratch; original dataframe vectors remain intact. */
function createGPUGlobalSortScratch(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  prefix: string,
  length: number
): GPUGlobalSortScratch {
  return {
    encodedKeys: createTransientView(graph, `${prefix}-encoded-keys`, 'uint32', length),
    sourceOrdinals: createTransientView(graph, `${prefix}-source-ordinals`, 'uint32', length),
    sortedKeys: createTransientView(graph, `${prefix}-sorted-keys`, 'uint32', length),
    sortedOrdinals: createTransientView(graph, `${prefix}-sorted-ordinals`, 'uint32', length),
    sourceClasses: createTransientView(graph, `${prefix}-source-classes`, 'uint32', length),
    sourceRows: createTransientView(graph, `${prefix}-source-rows`, 'uint32', length)
  };
}

/** Encodes one preserved source batch into explicit global numeric, identity, and class scratch. */
function addGPUGlobalSortStagePass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  props: {
    input: GPUGraphDataView<GPUAnalyticsScalarFormat>;
    selection: GPUGraphDataView<'uint32'>;
    validity?: GPUGraphDataView<'uint32'>;
    scratch: GPUGlobalSortScratch;
    globalOffset: number;
    sourceOffset: number;
    initialize: boolean;
    options: GPUDataFrameNormalizedSortOptions;
  }
): void {
  const format = props.input.format;
  const nullable = Boolean(props.validity);
  const validityBinding = nullable
    ? '@group(0) @binding(2) var<storage, read> validityValues: array<u32>;'
    : '';
  const outputBinding = nullable ? 3 : 2;
  const validityOffset = props.validity ? getViewElementOffset(props.validity) : 0;
  const nullExpression = nullable ? 'validityValues[VALIDITY_OFFSET + index] == 0u' : 'false';
  const nanExpression =
    format === 'float32' ? '(bitcast<u32>(value) & 0x7fffffffu) > 0x7f800000u' : 'false';
  const keyExpression = getGPUGlobalSortNumericKeyExpression(format);
  const nullRank = props.options.nulls === 'first' ? 0 : 2;
  const nanRank =
    props.options.nulls === 'first'
      ? props.options.nans === 'first'
        ? 1
        : 2
      : props.options.nans === 'first'
        ? 0
        : 1;
  const numericRank =
    props.options.nulls === 'first'
      ? props.options.nans === 'first'
        ? 2
        : 1
      : props.options.nans === 'first'
        ? 1
        : 0;
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.input.length}u;
const INPUT_OFFSET: u32 = ${getViewElementOffset(props.input)}u;
const SELECTION_OFFSET: u32 = ${getViewElementOffset(props.selection)}u;
const VALIDITY_OFFSET: u32 = ${validityOffset}u;
const GLOBAL_OFFSET: u32 = ${props.globalOffset}u;
const SOURCE_OFFSET: u32 = ${props.sourceOffset}u;
const KEY_OFFSET: u32 = ${getViewElementOffset(props.scratch.encodedKeys)}u;
const ORDINAL_OFFSET: u32 = ${getViewElementOffset(props.scratch.sourceOrdinals)}u;
const CLASS_OFFSET: u32 = ${getViewElementOffset(props.scratch.sourceClasses)}u;
const ROW_OFFSET: u32 = ${getViewElementOffset(props.scratch.sourceRows)}u;
@group(0) @binding(0) var<storage, read> inputValues: array<${getGPUAnalyticsShaderType(format)}>;
@group(0) @binding(1) var<storage, read> selectionMask: array<u32>;
${validityBinding}
@group(0) @binding(${outputBinding}) var<storage, read_write> encodedKeys: array<u32>;
${props.initialize ? `@group(0) @binding(${outputBinding + 1}) var<storage, read_write> sourceOrdinals: array<u32>;` : ''}
@group(0) @binding(${outputBinding + (props.initialize ? 2 : 1)}) var<storage, read_write> sourceClasses: array<u32>;
${props.initialize ? `@group(0) @binding(${outputBinding + 3}) var<storage, read_write> sourceRows: array<u32>;` : ''}

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, props.input.length)}
  if (index >= ELEMENT_COUNT) { return; }
  let value = inputValues[INPUT_OFFSET + index];
  let isNull = ${nullExpression};
  let isNaN = ${nanExpression};
  let ordinal = GLOBAL_OFFSET + index;
  var rank = ${numericRank}u;
  if (isNaN) { rank = ${nanRank}u; }
  if (isNull) { rank = ${nullRank}u; }
  if (selectionMask[SELECTION_OFFSET + index] == 0u) { rank = 3u; }
  encodedKeys[KEY_OFFSET + ordinal] = select(${keyExpression}, 0u, isNull || isNaN);
  ${props.initialize ? 'sourceOrdinals[ORDINAL_OFFSET + ordinal] = ordinal;' : ''}
  sourceClasses[CLASS_OFFSET + ordinal] = rank;
  ${props.initialize ? 'sourceRows[ROW_OFFSET + ordinal] = SOURCE_OFFSET + index;' : ''}
}`;
  const resources: GPUGraphBufferUse[] = [
    {buffer: props.input, usage: 'storage-read'},
    {buffer: props.selection, usage: 'storage-read'}
  ];
  const bindings: Record<string, GPUGraphDataView> = {
    inputValues: props.input,
    selectionMask: props.selection
  };
  if (props.validity) {
    resources.push({buffer: props.validity, usage: 'storage-read'});
    bindings['validityValues'] = props.validity;
  }
  const outputs: [string, GPUGraphDataView][] = [['encodedKeys', props.scratch.encodedKeys]];
  if (props.initialize) outputs.push(['sourceOrdinals', props.scratch.sourceOrdinals]);
  outputs.push(['sourceClasses', props.scratch.sourceClasses]);
  if (props.initialize) outputs.push(['sourceRows', props.scratch.sourceRows]);
  for (const [name, view] of outputs) {
    resources.push({buffer: view, usage: 'storage-write'});
    bindings[name] = view;
  }
  addGPUAnalyticsComputePass(graph, {id, source, resources, bindings, length: props.input.length});
}

/** Produces full-width monotonic unsigned keys without sacrificing signed zero or NaN semantics. */
function getGPUGlobalSortNumericKeyExpression(format: GPUAnalyticsScalarFormat): string {
  switch (format) {
    case 'uint32':
      return 'value';
    case 'sint32':
      return 'bitcast<u32>(value) ^ 0x80000000u';
    case 'float32':
      return 'select(bitcast<u32>(value), 0u, value == 0.0) ^ select(0x80000000u, 0xffffffffu, (bitcast<u32>(value) & 0x80000000u) != 0u && value != 0.0)';
  }
}

/** Gathers keys or classes by their current source ordinal permutation. */
function addGPUGlobalSortGatherPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  {
    ordinals,
    input,
    output
  }: {
    ordinals: GPUGraphDataView<'uint32'>;
    input: GPUGraphDataView<'uint32'>;
    output: GPUGraphDataView<'uint32'>;
  }
): void {
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${ordinals.length}u;
const ORDINAL_OFFSET: u32 = ${getViewElementOffset(ordinals)}u;
const INPUT_OFFSET: u32 = ${getViewElementOffset(input)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(output)}u;
@group(0) @binding(0) var<storage, read> sourceOrdinals: array<u32>;
@group(0) @binding(1) var<storage, read> sourceValues: array<u32>;
@group(0) @binding(2) var<storage, read_write> gatheredValues: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, ordinals.length)}
  if (index < ELEMENT_COUNT) {
    gatheredValues[OUTPUT_OFFSET + index] =
      sourceValues[INPUT_OFFSET + sourceOrdinals[ORDINAL_OFFSET + index]];
  }
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: ordinals, usage: 'storage-read'},
      {buffer: input, usage: 'storage-read'},
      {buffer: output, usage: 'storage-write'}
    ],
    bindings: {
      sourceOrdinals: ordinals,
      sourceValues: input,
      gatheredValues: output
    },
    length: ordinals.length
  });
}

/** Publishes globally stable source rows and stores inverse source ranks for bounded selection. */
function addGPUGlobalSortPublishPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  props: {
    scratch: GPUGlobalSortScratch;
    output: GPUGraphDataView<'uint32'>;
    count: GPUGraphDataView<'uint32'>;
    offset: number;
    limit: number;
  }
): void {
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.output.length}u;
const CLASS_OFFSET: u32 = ${getViewElementOffset(props.scratch.encodedKeys)}u;
const ORDINAL_OFFSET: u32 = ${getViewElementOffset(props.scratch.sourceOrdinals)}u;
const SOURCE_ROW_OFFSET: u32 = ${getViewElementOffset(props.scratch.sourceRows)}u;
const RANK_OFFSET: u32 = ${getViewElementOffset(props.scratch.sourceClasses)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.output)}u;
const COUNT_OFFSET: u32 = ${getViewElementOffset(props.count)}u;
const ROW_OFFSET: u32 = ${props.offset}u;
const ROW_LIMIT: u32 = ${props.limit}u;
@group(0) @binding(0) var<storage, read> sortedClasses: array<u32>;
@group(0) @binding(1) var<storage, read> sortedOrdinals: array<u32>;
@group(0) @binding(2) var<storage, read> sourceRows: array<u32>;
@group(0) @binding(3) var<storage, read_write> sourceRanks: array<u32>;
@group(0) @binding(4) var<storage, read_write> outputRows: array<u32>;
@group(0) @binding(5) var<storage, read_write> selectedCounts: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, props.output.length)}
  if (index >= ELEMENT_COUNT) { return; }
  let ordinal = sortedOrdinals[ORDINAL_OFFSET + index];
  let accepted = sortedClasses[CLASS_OFFSET + index] != 3u;
  sourceRanks[RANK_OFFSET + ordinal] = select(0xffffffffu, index, accepted);
  let skipped = min(ROW_OFFSET, ELEMENT_COUNT);
  if (index >= ELEMENT_COUNT - skipped) {
    outputRows[OUTPUT_OFFSET + index] = 0u;
  }
  if (index >= skipped) {
    let pageIndex = index - skipped;
    outputRows[OUTPUT_OFFSET + pageIndex] = select(
      0u,
      sourceRows[SOURCE_ROW_OFFSET + ordinal],
      accepted && pageIndex < ROW_LIMIT
    );
  }
  if (index == 0u) {
    let total = selectedCounts[COUNT_OFFSET];
    selectedCounts[COUNT_OFFSET] = min(total - min(total, ROW_OFFSET), ROW_LIMIT);
  }
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: props.scratch.encodedKeys, usage: 'storage-read'},
      {buffer: props.scratch.sourceOrdinals, usage: 'storage-read'},
      {buffer: props.scratch.sourceRows, usage: 'storage-read'},
      {buffer: props.scratch.sourceClasses, usage: 'storage-write'},
      {buffer: props.output, usage: 'storage-write'},
      {buffer: props.count, usage: 'storage-read-write'}
    ],
    bindings: {
      sortedClasses: props.scratch.encodedKeys,
      sortedOrdinals: props.scratch.sourceOrdinals,
      sourceRows: props.scratch.sourceRows,
      sourceRanks: props.scratch.sourceClasses,
      outputRows: props.output,
      selectedCounts: props.count
    },
    length: props.output.length
  });
}

/** Applies a global rank window back to one original source-aligned selection-mask chunk. */
function addGPUGlobalTopKSelectionPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  props: {
    ranks: GPUGraphDataView<'uint32'>;
    selection: GPUGraphDataView<'uint32'>;
    globalOffset: number;
    offset: number;
    limit: number;
    /** Intersect the rank window with the existing source mask. */
    preserveSelection?: boolean;
  }
): void {
  const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${props.selection.length}u;
const RANK_OFFSET: u32 = ${getViewElementOffset(props.ranks) + props.globalOffset}u;
const SELECTION_OFFSET: u32 = ${getViewElementOffset(props.selection)}u;
const ROW_OFFSET: u32 = ${props.offset}u;
const ROW_LIMIT: u32 = ${props.limit}u;
@group(0) @binding(0) var<storage, read> sourceRanks: array<u32>;
@group(0) @binding(1) var<storage, read_write> selectionMask: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, props.selection.length)}
  if (index < ELEMENT_COUNT) {
    let rank = sourceRanks[RANK_OFFSET + index];
    let accepted = ${props.preserveSelection ? 'selectionMask[SELECTION_OFFSET + index] != 0u' : 'true'};
    selectionMask[SELECTION_OFFSET + index] =
      select(0u, 1u, accepted && rank != 0xffffffffu && rank >= ROW_OFFSET && rank - ROW_OFFSET < ROW_LIMIT);
  }
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: props.ranks, usage: 'storage-read'},
      {
        buffer: props.selection,
        usage: props.preserveSelection ? 'storage-read-write' : 'storage-write'
      }
    ],
    bindings: {sourceRanks: props.ranks, selectionMask: props.selection},
    length: props.selection.length
  });
}
