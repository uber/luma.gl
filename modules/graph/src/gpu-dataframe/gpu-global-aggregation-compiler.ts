// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import {GPUVector, type GPUField, type GPUTypeMap} from '@luma.gl/graph/gpu-data';
import {
  type GPUCommandGraph,
  type GPUGraphBufferUse,
  type GPUGraphDataView,
  type GPUGraphVectorView
} from '../gpu-core/gpu-command-graph';
import {GPUReduction} from '../gpu-core/gpu-reduction';
import {GPUVisibilityWorkflow} from '../gpu-core/gpu-visibility-workflow';
import {createTransientView, getViewElementOffset} from '../gpu-core/graph-data-view-utils';
import {
  LU_ANALYTICS_WORKGROUP_SIZE,
  addGPUAnalyticsComputePass,
  createGPUAnalyticsOutputVector,
  createGPUAnalyticsResultTable,
  createGPUAnalyticsTransientVector,
  getGPUAnalyticsSelectionMask,
  getGPUAnalyticsInvocationIndexSource,
  getGPUAnalyticsShaderType,
  getGPUAnalyticsVector,
  validateGPUAnalyticsSource,
  type GPUAnalyticsScalarFormat
} from './gpu-analytics-compiler-utils';
import {
  GPUDataFrame,
  type GPUDataFrameDictionaries,
  type GPUDataFrameValidity
} from './gpu-data-frame';
import type {GPUDataFrameDerivedColumn} from './gpu-data-frame-query';
import {GPUExpression} from './gpu-expression';
import type {GPUDataFrameAggregationDefinition} from './gpu-group-by-query';
import {
  CompiledGPUDataFrameQuery,
  addGPUDataFrameAggregateProjections,
  addGPUDataFrameResultPredicate,
  projectGPUDataFrameQueryResult,
  planGPUDataFrameExtendedQuery,
  type GPUDataFrameContributionSelection,
  type GPUDataFrameQueryExtensionContext,
  type GPUDataFrameQueryExtensionResult,
  type GPUDataFrameQueryParameters
} from './gpu-query-compiler';

type GPUGlobalMetricState = {
  values: GPUGraphVectorView<GPUAnalyticsScalarFormat>;
  acceptedRows: GPUGraphVectorView<'uint32'>;
  acceptedCount: GPUGraphDataView<'uint32'>;
  validity: GPUVector<'uint32'>;
  sanitized: Map<string, GPUGraphVectorView<GPUAnalyticsScalarFormat>>;
};

import {prepareGPUJoinAggregation, type GPUAggregateJoin} from './gpu-join-compiler';

/** One-row GPU-resident global aggregation with source-aligned selection and explicit validity. */
export class CompiledGPUDataFrameAggregation<
  T extends GPUTypeMap = GPUTypeMap
> extends CompiledGPUDataFrameQuery<T> {}

/** SQL clauses applied to the one-row aggregate result. @internal */
type GPUGlobalAggregationResultOptions = {
  /** Visible aggregate columns in SELECT order. */
  columns: readonly string[];
  /** Computed SELECT fields over the singleton reduction row. */
  expressions?: readonly GPUDataFrameDerivedColumn[];
  /** Predicate bound to the reduction outputs. */
  having?: GPUExpression<boolean, string>;
  /** Singleton page bounds applied after aggregation. */
  page?: {offset: number; limit: number};
};

/** Lowers global statistics into masked, chunk-preserving GPU reductions before graph compilation. */
export function planGPUDataFrameAggregation<
  Source extends GPUTypeMap,
  Selection extends GPUTypeMap,
  Result extends GPUTypeMap
>(
  source: GPUDataFrame<Source>,
  predicates: readonly GPUExpression<boolean, string>[],
  selectedColumns: readonly (keyof Selection & string)[],
  derivedColumns: readonly GPUDataFrameDerivedColumn[],
  definitions: readonly GPUDataFrameAggregationDefinition[],
  join?: GPUAggregateJoin,
  result?: GPUGlobalAggregationResultOptions
) {
  return planGPUDataFrameExtendedQuery<
    Source,
    Selection,
    Result,
    CompiledGPUDataFrameAggregation<Result>,
    {selection?: GPUDataFrameContributionSelection}
  >(
    source,
    predicates,
    selectedColumns,
    derivedColumns,
    {
      prepare: context => {
        const prepare = (input: typeof context) =>
          addGPUGlobalAggregationsToGraph<Selection, Result>(input, definitions, result);
        return join ? prepareGPUJoinAggregation(source, context, join, prepare) : prepare(context);
      }
    },
    (_views, selection) => ({selection}),
    () => {
      validateGPUAnalyticsSource(
        source,
        definitions.flatMap(definition =>
          definition.operation !== 'count' && definition.column ? [definition.column] : []
        )
      );
    }
  );
}

/** Materializes independent one-row statistics while sharing per-column acceptance and validity. */
function addGPUGlobalAggregationsToGraph<Selection extends GPUTypeMap, Result extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  definitions: readonly GPUDataFrameAggregationDefinition[],
  result?: GPUGlobalAggregationResultOptions
): GPUDataFrameQueryExtensionResult<Result, CompiledGPUDataFrameAggregation<Result>> {
  const prefix = `${context.queryId}-global`;
  const ownedVectors: GPUVector[] = [];
  /** Borrowed projection that drops internal aggregate outputs. */
  let projection: GPUDataFrame<Result> | undefined;
  /** Retains each computed projection until the command graph is destroyed. */
  const computedTables: {destroy(): void}[] = [];
  let table: ReturnType<typeof createGPUAnalyticsResultTable<Selection, Result>> | undefined;

  try {
    const vectors = new Map<string, GPUVector<GPUAnalyticsScalarFormat>>();
    const fields: GPUField[] = [];
    const validity: Record<string, GPUVector<'uint32'>> = {};
    const metricStates = new Map<string, GPUGlobalMetricState>();

    for (const [definitionIndex, definition] of definitions.entries()) {
      const id = `${prefix}-metric-${definitionIndex}`;
      if (definition.operation === 'count') {
        const output = createGPUAnalyticsOutputVector(context.graph.device, id, 'uint32', 1);
        ownedVectors.push(output);
        vectors.set(definition.name, output);
        fields.push({
          name: definition.name,
          format: 'uint32',
          nullable: false,
          metadata: new Map()
        });
        context.graph.add(
          new GPUReduction({
            id,
            input: definition.column
              ? getGPUAnalyticsSelectionMask(context, definition.column, id)
              : context.selectionMask,
            output: context.graph.importGPUVector(`${id}-output`, output).data[0],
            operation: 'sum'
          })
        );
        continue;
      }

      const name = definition.column;
      if (!name) {
        throw new Error('GPUDataFrame global statistics require a numeric source column');
      }
      let state = metricStates.get(name);
      if (!state) {
        state = createGPUGlobalMetricState(
          context,
          name,
          `${prefix}-values-${metricStates.size}`,
          ownedVectors
        );
        metricStates.set(name, state);
      }

      const format = definition.operation === 'mean' ? 'float32' : state.values.format;
      const output = createGPUAnalyticsOutputVector(context.graph.device, id, format, 1);
      ownedVectors.push(output);
      vectors.set(definition.name, output);
      validity[definition.name] = state.validity;
      fields.push({name: definition.name, format, nullable: true, metadata: new Map()});

      const sanitized = getGPUSanitizedMetricValues(context, state, definition.operation, id);
      const outputView = context.graph.importGPUVector(`${id}-output`, output).data[0];
      context.graph.add(
        new GPUReduction({
          id: `${id}-reduce`,
          input: sanitized,
          output: outputView,
          operation: definition.operation === 'mean' ? 'sum' : definition.operation
        })
      );
      if (definition.operation !== 'sum') {
        addGPUFinalizeGlobalMetricPass(
          context.graph,
          `${id}-finalize`,
          outputView,
          state.acceptedCount,
          definition.operation
        );
      }
    }

    table = createGPUAnalyticsResultTable<Selection, Result>(context.table, fields, vectors);
    /** Sidecars of the aggregate output, including hidden columns used by HAVING. */
    const resultValidity = Object.freeze(validity) as Readonly<GPUDataFrameValidity<Result>>;
    /** Global reductions do not carry source dictionaries. */
    const dictionaries = Object.freeze({}) as Readonly<GPUDataFrameDictionaries<Result>>;
    /** Aggregate columns exposed to HAVING and the final projection. */
    const prepared = addGPUDataFrameAggregateProjections<Result>(
      context.graph,
      prefix + '-result-expressions',
      {table, validity: resultValidity, dictionaries},
      result?.expressions ?? [],
      ownedVectors,
      computedTables
    );
    /** Aggregate-row selection, independent of the query's source-row selection. */
    let selection:
      | {mask: GPUVector<'uint32'>; rows: GPUVector<'uint32'>; count: GPUVector<'uint32'>}
      | undefined;
    if (result?.having || result?.page) {
      /** Dedicated resources for the single potential result row. */
      const mask = createGPUAnalyticsOutputVector(
        context.graph.device,
        prefix + '-result-mask',
        'uint32',
        1
      );
      ownedVectors.push(mask);
      /** Batch-local row index of the retained aggregate. */
      const rows = createGPUAnalyticsOutputVector(
        context.graph.device,
        prefix + '-result-rows',
        'uint32',
        1
      );
      ownedVectors.push(rows);
      /** GPU-selected row count of zero or one. */
      const count = createGPUAnalyticsOutputVector(
        context.graph.device,
        prefix + '-result-count',
        'uint32',
        1
      );
      ownedVectors.push(count);
      selection = {mask, rows, count};
      /** A page can only contain row zero. */
      const withinPage = !result.page || (result.page.offset === 0 && result.page.limit !== 0);
      /** Bind the predicate before paging so its runtime parameters stay in the graph. */
      const predicate = new GPUExpression<boolean, string>(
        result.having && !withinPage
          ? {
              kind: 'binary',
              operator: 'and',
              left: result.having.node,
              right: {kind: 'literal', value: false}
            }
          : (result.having?.node ?? {kind: 'literal', value: withinPage})
      );
      /** Predicate output intersects the constant singleton page mask when required. */
      const maskView = context.graph.importGPUVector(prefix + '-result-mask-view', mask);
      /** The working aggregate table includes hidden reductions until HAVING is evaluated. */
      const aggregateFrame = new GPUDataFrame({
        ...prepared,
        ownership: 'borrowed'
      });
      try {
        addGPUDataFrameResultPredicate(
          context.graph,
          prefix + '-having',
          aggregateFrame,
          predicate,
          maskView
        );
      } finally {
        aggregateFrame.destroy();
      }
      context.graph.add(
        new GPUVisibilityWorkflow({
          id: prefix + '-select-result',
          predicates: [{kind: 'selection', mask: maskView.data[0]}],
          outputMask: maskView.data[0],
          output: context.graph.importGPUVector(prefix + '-result-row-view', rows).data[0],
          count: context.graph.importGPUVector(prefix + '-result-count-view', count).data[0]
        })
      );
    }
    if (result && (computedTables.length || result.columns.length !== fields.length)) {
      projection = projectGPUDataFrameQueryResult(
        prepared,
        result.columns as readonly (keyof Result & string)[]
      );
    }
    return {
      table: projection?.table ?? prepared.table,
      validity: projection?.validity ?? prepared.validity,
      dictionaries,
      ownedTables: [...(projection ? [projection] : []), ...computedTables, table],
      ownedVectors,
      resultSelection: selection && {
        selectionMask: selection.mask,
        rowIndices: selection.rows,
        selectedCounts: selection.count
      },
      createCompiled: props =>
        new CompiledGPUDataFrameAggregation(
          selection
            ? {
                ...props,
                rowIndices: selection.rows,
                selectedCounts: selection.count,
                selectionMask: selection.mask,
                ownedVectors: [
                  ...(props.ownedVectors ?? []).filter(
                    vector =>
                      vector !== selection.rows &&
                      vector !== selection.mask &&
                      vector !== selection.count
                  ),
                  props.rowIndices,
                  props.selectedCounts,
                  props.selectionMask
                ]
              }
            : props
        )
    };
  } catch (error) {
    projection?.destroy();
    for (const computed of computedTables) computed.destroy();
    table?.destroy();
    for (const vector of ownedVectors) {
      vector.destroy();
    }
    throw error;
  }
}

/** Builds one source-aligned null/finite mask, one accepted-row reduction, and one validity flag. */
function createGPUGlobalMetricState<Selection extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  name: string,
  id: string,
  ownedVectors: GPUVector[]
): GPUGlobalMetricState {
  const vector = getGPUAnalyticsVector(context, name);
  const values = context.graph.importGPUVector(`${id}-input`, vector);
  const selectedRows = getGPUAnalyticsSelectionMask(context, name, id);
  const acceptedRows =
    values.format === 'float32'
      ? createGPUGlobalFiniteMask(
          context.graph,
          `${id}-finite`,
          values as GPUGraphVectorView<'float32'>,
          selectedRows
        )
      : selectedRows;
  const acceptedCount = createTransientView(context.graph, `${id}-accepted-count`, 'uint32', 1);
  context.graph.add(
    new GPUReduction({
      id: `${id}-count-valid`,
      input: acceptedRows,
      output: acceptedCount,
      operation: 'sum'
    })
  );

  const validity = createGPUAnalyticsOutputVector(
    context.graph.device,
    `${id}-output-validity`,
    'uint32',
    1
  );
  ownedVectors.push(validity);
  addGPUGlobalValidityPass(
    context.graph,
    `${id}-normalize-validity`,
    acceptedCount,
    context.graph.importGPUVector(`${id}-validity-vector`, validity).data[0]
  );
  return {values, acceptedRows, acceptedCount, validity, sanitized: new Map()};
}

/** Removes NaN and infinity after query selection and nullable source validity are applied. */
function createGPUGlobalFiniteMask(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  values: GPUGraphVectorView<'float32'>,
  selectedRows: GPUGraphVectorView<'uint32'>
): GPUGraphVectorView<'uint32'> {
  const output = createGPUAnalyticsTransientVector(graph, id, selectedRows, 'uint32');
  for (const [chunkIndex, mask] of output.data.entries()) {
    if (mask.length === 0) {
      continue;
    }
    const input = values.data[chunkIndex];
    const selection = selectedRows.data[chunkIndex];
    const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${mask.length}u;
const INPUT_OFFSET: u32 = ${getViewElementOffset(input)}u;
const SELECTION_OFFSET: u32 = ${getViewElementOffset(selection)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(mask)}u;
@group(0) @binding(0) var<storage, read> inputValues: array<f32>;
@group(0) @binding(1) var<storage, read> selectionMask: array<u32>;
@group(0) @binding(2) var<storage, read_write> outputMask: array<u32>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(graph, mask.length)}
  if (index < ELEMENT_COUNT) {
    let value = inputValues[INPUT_OFFSET + index];
    let finite = value == value && abs(value) <= 3.402823466e+38;
    outputMask[OUTPUT_OFFSET + index] = select(
      0u,
      1u,
      selectionMask[SELECTION_OFFSET + index] != 0u && finite
    );
  }
}`;
    addGPUAnalyticsComputePass(graph, {
      id: `${id}-chunk-${chunkIndex}`,
      source,
      resources: [
        {buffer: input, usage: 'storage-read'},
        {buffer: selection, usage: 'storage-read'},
        {buffer: mask, usage: 'storage-write'}
      ],
      bindings: {inputValues: input, selectionMask: selection, outputMask: mask},
      length: mask.length
    });
  }
  return output;
}

/** Creates cached source-aligned values with operation-specific identity rows for invalid inputs. */
function getGPUSanitizedMetricValues<Selection extends GPUTypeMap>(
  context: GPUDataFrameQueryExtensionContext<Selection>,
  state: GPUGlobalMetricState,
  operation: Exclude<GPUDataFrameAggregationDefinition['operation'], 'count'>,
  id: string
): GPUGraphVectorView<GPUAnalyticsScalarFormat> {
  const outputFormat = operation === 'mean' ? 'float32' : state.values.format;
  const cacheKey = `${outputFormat}-${operation === 'mean' ? 'sum' : operation}`;
  const cached = state.sanitized.get(cacheKey);
  if (cached) {
    return cached;
  }
  const output = createGPUAnalyticsTransientVector(
    context.graph,
    `${id}-sanitized`,
    state.values,
    outputFormat
  );
  const inputType = getGPUAnalyticsShaderType(state.values.format);
  const outputType = getGPUAnalyticsShaderType(outputFormat);
  const identity = getGPUGlobalIdentity(outputFormat, operation);

  for (const [chunkIndex, destination] of output.data.entries()) {
    if (destination.length === 0) {
      continue;
    }
    const input = state.values.data[chunkIndex];
    const mask = state.acceptedRows.data[chunkIndex];
    const source = /* wgsl */ `
const ELEMENT_COUNT: u32 = ${destination.length}u;
const INPUT_OFFSET: u32 = ${getViewElementOffset(input)}u;
const MASK_OFFSET: u32 = ${getViewElementOffset(mask)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(destination)}u;
@group(0) @binding(0) var<storage, read> inputValues: array<${inputType}>;
@group(0) @binding(1) var<storage, read> inputMask: array<u32>;
@group(0) @binding(2) var<storage, read_write> outputValues: array<${outputType}>;

@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(
  @builtin(local_invocation_index) localInvocationIndex: u32,
  @builtin(workgroup_id) workgroupId: vec3<u32>
) {
  ${getGPUAnalyticsInvocationIndexSource(context.graph, destination.length)}
  if (index < ELEMENT_COUNT) {
    let value = ${outputType}(inputValues[INPUT_OFFSET + index]);
    outputValues[OUTPUT_OFFSET + index] = select(
      ${identity},
      value,
      inputMask[MASK_OFFSET + index] != 0u
    );
  }
}`;
    addGPUAnalyticsComputePass(context.graph, {
      id: `${id}-sanitize-chunk-${chunkIndex}`,
      source,
      resources: [
        {buffer: input, usage: 'storage-read'},
        {buffer: mask, usage: 'storage-read'},
        {buffer: destination, usage: 'storage-write'}
      ],
      bindings: {inputValues: input, inputMask: mask, outputValues: destination},
      length: destination.length
    });
  }

  state.sanitized.set(cacheKey, output);
  return output;
}

/** Returns the operation identity used by masked scalar reductions. */
function getGPUGlobalIdentity(
  format: GPUAnalyticsScalarFormat,
  operation: Exclude<GPUDataFrameAggregationDefinition['operation'], 'count'>
): string {
  if (operation === 'sum' || operation === 'mean') {
    return format === 'float32' ? '0.0' : format === 'uint32' ? '0u' : '0i';
  }
  if (format === 'float32') {
    return operation === 'min' ? '3.402823466e+38' : '-3.402823466e+38';
  }
  if (operation === 'min') {
    return format === 'uint32' ? '0xffffffffu' : '2147483647i';
  }
  return format === 'uint32' ? '0u' : 'bitcast<i32>(0x80000000u)';
}

/** Publishes one canonical 0/1 validity value without destroying the accepted-row count. */
function addGPUGlobalValidityPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  acceptedCount: GPUGraphDataView<'uint32'>,
  validity: GPUGraphDataView<'uint32'>
): void {
  const source = /* wgsl */ `
const COUNT_OFFSET: u32 = ${getViewElementOffset(acceptedCount)}u;
const VALIDITY_OFFSET: u32 = ${getViewElementOffset(validity)}u;
@group(0) @binding(0) var<storage, read> acceptedCounts: array<u32>;
@group(0) @binding(1) var<storage, read_write> outputValidity: array<u32>;

@compute @workgroup_size(1)
fn main() {
  outputValidity[VALIDITY_OFFSET] = select(0u, 1u, acceptedCounts[COUNT_OFFSET] != 0u);
}`;
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources: [
      {buffer: acceptedCount, usage: 'storage-read'},
      {buffer: validity, usage: 'storage-write'}
    ],
    bindings: {acceptedCounts: acceptedCount, outputValidity: validity},
    length: 1
  });
}

/** Applies empty-input semantics and computes floating-point means from valid contribution counts. */
function addGPUFinalizeGlobalMetricPass(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  output: GPUGraphDataView<GPUAnalyticsScalarFormat>,
  acceptedCount: GPUGraphDataView<'uint32'>,
  operation: 'min' | 'max' | 'mean'
): void {
  const outputType = getGPUAnalyticsShaderType(output.format);
  const empty = output.format === 'float32' ? 'bitcast<f32>(count | 0x7fc00000u)' : '0';
  const populated =
    operation === 'mean'
      ? 'outputValues[OUTPUT_OFFSET] / f32(count)'
      : 'outputValues[OUTPUT_OFFSET]';
  const source = /* wgsl */ `
const COUNT_OFFSET: u32 = ${getViewElementOffset(acceptedCount)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(output)}u;
@group(0) @binding(0) var<storage, read> acceptedCounts: array<u32>;
@group(0) @binding(1) var<storage, read_write> outputValues: array<${outputType}>;

@compute @workgroup_size(1)
fn main() {
  let count = acceptedCounts[COUNT_OFFSET];
  if (count == 0u) {
    outputValues[OUTPUT_OFFSET] = ${empty};
  } else {
    outputValues[OUTPUT_OFFSET] = ${populated};
  }
}`;
  const resources: GPUGraphBufferUse[] = [
    {buffer: acceptedCount, usage: 'storage-read'},
    {buffer: output, usage: 'storage-read-write'}
  ];
  addGPUAnalyticsComputePass(graph, {
    id,
    source,
    resources,
    bindings: {acceptedCounts: acceptedCount, outputValues: output},
    length: 1
  });
}
