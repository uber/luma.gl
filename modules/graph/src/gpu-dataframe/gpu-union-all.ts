// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import type {CommandEncoder} from '@luma.gl/core';
import {GPUVector, type GPUData} from '@luma.gl/graph/gpu-data';
import {GPUCommandGraph, GPUVisibilityWorkflow} from '@luma.gl/graph/gpu-core';
import {GPURecordBatch, GPUTable, type GPUField, type GPUTypeMap} from '@luma.gl/graph/gpu-tables';
import {
  GPUDataFrame,
  createBorrowedDataFrameData,
  type GPUDataFrameDictionaries,
  type GPUDataFrameValidity
} from './gpu-data-frame';
import {assertCompatibleGPUDataFrameJoinDictionaries} from './gpu-join-query';
import {
  addGPUDataFrameSourcePage,
  addGPUGlobalOrdering,
  validateGPUGlobalSortCapacity,
  type GPUGlobalSortKey
} from './gpu-global-sort-compiler';
import {
  addGPUAnalyticsComputePass,
  createGPUAnalyticsOutputVector,
  getGPUAnalyticsInvocationIndexSource,
  LU_ANALYTICS_WORKGROUP_SIZE
} from './gpu-analytics-compiler-utils';
import {
  CompiledGPUDataFrameQuery,
  compileGPUDataFrameQuery,
  type CompiledGPUDataFrameQueryProps,
  type GPUDataFrameQueryParameters
} from './gpu-query-compiler';

/** Batches assembled from multiple GPU queries, with optional compound ordering. */
export class CompiledGPUDataFrameUnionAll extends CompiledGPUDataFrameQuery {
  /** Dense source IDs in compound sort order, when ORDER BY is present. */
  readonly globalRowIndices?: GPUVector<'uint32'>;
  /** Number of entries to read from the global ordering. */
  readonly globalSelectedCount?: GPUVector<'uint32'>;
  /** Independent branch graphs execute before the terminal graph in the same encoder. */
  private readonly branches: readonly CompiledGPUDataFrameQuery[];

  /** @internal */
  constructor(
    props: CompiledGPUDataFrameQueryProps<GPUTypeMap>,
    branches: readonly CompiledGPUDataFrameQuery[],
    ordering?: ReturnType<typeof addGPUGlobalOrdering>
  ) {
    super(props);
    this.branches = branches;
    this.globalRowIndices = ordering?.globalRowIndices;
    this.globalSelectedCount = ordering?.globalSelectedCount;
  }

  /** Encodes each input then applies the compound selection, ordering, and pagination. */
  override encode(encoder: CommandEncoder, parameters: GPUDataFrameQueryParameters = {}) {
    for (const branch of this.branches) branch.encode(encoder, parameters);
    return super.encode(encoder, parameters);
  }

  /** Releases compound outputs before dropping the retained input queries. */
  override destroy(): void {
    super.destroy();
    for (const branch of this.branches) branch.destroy();
  }
}

/** A compiled branch exposes source-aligned table batches and a selection mask. */
type UnionInput = (
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>
) => CompiledGPUDataFrameQuery;

/** Compiles GPU UNION ALL from independently compiled, source-aligned branches. @internal */
export function compileGPUDataFrameUnionAll(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  inputs: readonly UnionInput[],
  ordering?: readonly GPUGlobalSortKey[],
  page?: {offset: number; limit: number}
): CompiledGPUDataFrameUnionAll {
  /** Keeps sources and branch-derived values alive through compound execution. */
  const branches: CompiledGPUDataFrameQuery[] = [];
  /** Tracks fallback validity vectors and compound ordering output. */
  const ownedVectors: GPUVector[] = [];
  /** Union table with rebased row IDs and non-owning buffer wrappers. */
  let source: GPUDataFrame | undefined;
  try {
    for (const [index, compile] of inputs.entries()) {
      branches.push(compile(new GPUCommandGraph(graph.device, {id: 'union-branch-' + index})));
    }
    source = makeUnionSource(graph, branches, ownedVectors);
    if (ordering) validateGPUGlobalSortCapacity(source, graph);
    /** Non-owning view of branch masks in concatenation order. */
    const branchSelection = new GPUVector({
      type: 'data',
      name: 'union-branch-selection',
      format: 'uint32',
      data: branches.flatMap(branch => branch.selectionMask.data),
      ownsData: false
    });
    ownedVectors.push(branchSelection);
    return compileGPUDataFrameQuery<
      GPUTypeMap,
      GPUTypeMap,
      GPUTypeMap,
      CompiledGPUDataFrameUnionAll
    >(source, [], source.columnNames, graph, [], {
      prepare: context => {
        /** Original WHERE or JOIN selections in the order of the combined batches. */
        const masks = graph.importGPUVector('union-branch-selection-view', branchSelection);
        /** Rebased source ID of the next preserved batch. */
        let sourceOffset = 0;
        for (const [batchIndex, batch] of context.table.batches.entries()) {
          /** Original selection for this compound batch. */
          const mask = masks.data[batchIndex];
          if (batch.numRows && mask?.length !== batch.numRows)
            throw new Error('GPU SQL UNION ALL requires source-aligned branch results');
          if (batch.numRows) {
            graph.add(
              new GPUVisibilityWorkflow({
                id: 'union-select-' + batchIndex,
                predicates: [{kind: 'selection', mask}],
                outputMask: context.selectionMask.data[batchIndex],
                output: context.rowIndices.data[batchIndex],
                count: context.selectedCounts.data[batchIndex],
                firstSourceIndex: sourceOffset
              })
            );
          }
          sourceOffset += batch.numRows;
        }
        /** Sorted pages are applied inside the global ordering pass. */
        const sorted = ordering
          ? addGPUGlobalOrdering(context, ordering, ownedVectors, 'union-sort')
          : undefined;
        if (!ordering && page) addGPUDataFrameSourcePage(context, page.offset, page.limit);
        return {
          table: context.table,
          validity: context.validity,
          dictionaries: context.dictionaries,
          ownedVectors,
          createCompiled: props => new CompiledGPUDataFrameUnionAll(props, branches, sorted)
        };
      }
    });
  } catch (error) {
    for (const vector of ownedVectors) vector.destroy();
    for (const branch of branches) branch.destroy();
    throw error;
  } finally {
    source?.destroy();
  }
}

/** Aligns by position and rebases every source batch without copying its value buffers. */
function makeUnionSource(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  branches: readonly CompiledGPUDataFrameQuery[],
  ownedVectors: GPUVector[]
): GPUDataFrame {
  /** The first branch establishes output names and physical formats. */
  const firstFields = branches[0].table.schema.fields;
  /** Output metadata remains tied to the first branch's names. */
  const dictionaries: GPUDataFrameDictionaries<GPUTypeMap> = {};
  for (const branch of branches) {
    /** Physical schema of the current result. */
    const fields = branch.table.schema.fields;
    if (fields.length !== firstFields.length)
      throw new Error('GPU SQL UNION ALL requires the same number of columns in every branch');
    for (const [index, field] of fields.entries()) {
      if (field.format !== firstFields[index].format || branch.table.gpuConstants[field.name]) {
        throw new Error('GPU SQL UNION ALL requires matching nonconstant column formats');
      }
      assertCompatibleGPUDataFrameJoinDictionaries(
        branches[0].dictionaries[firstFields[index].name],
        branch.dictionaries[field.name]
      );
    }
  }
  /** A compound field is nullable if any branch marks it as nullable. */
  const fields: GPUField[] = firstFields.map((field, index) => ({
    ...field,
    nullable: branches.some(branch => branch.table.schema.fields[index].nullable)
  }));
  /** Compound masks in branch and batch order. */
  const validity: GPUDataFrameValidity<GPUTypeMap> = {};
  /** Borrowed batch wrappers with independently rebased source IDs. */
  const batches: GPURecordBatch[] = [];
  /** Rebased source ID of the next preserved batch. */
  let sourceOffset = 0;
  try {
    for (const branch of branches) {
      for (const batch of branch.table.batches) {
        if (sourceOffset + batch.numRows > 0xffffffff)
          throw new Error('GPU SQL UNION ALL source row count must fit uint32');
        /** GPU value wrappers keyed by the first branch’s output names. */
        const data: Record<string, GPUData> = {};
        for (const [index, field] of fields.entries()) {
          data[field.name] = createBorrowedDataFrameData(
            batch.gpuData[branch.table.schema.fields[index].name]
          );
        }
        batches.push(
          new GPURecordBatch({
            gpuData: data,
            fields,
            numRows: batch.numRows,
            sourceInfo: {
              sourceBatchIndex: batches.length,
              sourceRowCount: batch.numRows,
              sourceRowIndexOffset: sourceOffset
            }
          })
        );
        sourceOffset += batch.numRows;
      }
    }
    for (const [index, field] of fields.entries()) {
      /** The shared codebook for the compound column. */
      const dictionary = branches[0].dictionaries[field.name];
      if (dictionary) dictionaries[field.name] = dictionary;
      if (!field.nullable || !batches.length) continue;
      /** Preserved validity chunks, supplemented by all-valid masks. */
      const chunks = branches.flatMap((branch, branchIndex) => {
        /** Original output name in this branch. */
        const name = branch.table.schema.fields[index].name;
        /** Original selection for this compound batch. */
        const mask = branch.validity[name];
        return mask
          ? mask.data
          : branch.table.batches.map((batch, batchIndex) =>
              makeUnionValidChunk(
                graph,
                'union-valid-' + index + '-' + branchIndex + '-' + batchIndex,
                batch.numRows,
                ownedVectors
              )
            );
      });
      validity[field.name] = new GPUVector({
        type: 'data',
        name: field.name,
        format: 'uint32',
        data: chunks,
        ownsData: false
      });
      ownedVectors.push(validity[field.name]!);
    }
    /** Combined table whose values still live in their original buffers. */
    /** A schema-only table retains names and types when every branch is empty. */
    const schema = {fields, metadata: new Map(branches[0].table.schema.metadata)};
    const table = batches.length ? new GPUTable({batches, schema}) : new GPUTable({schema});
    return new GPUDataFrame({table, validity, dictionaries, ownership: 'owned'});
  } catch (error) {
    for (const batch of batches) batch.destroy();
    throw error;
  }
}

/** Supplies an all-valid mask where a nonnullable branch meets a nullable output column. */
function makeUnionValidChunk(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  length: number,
  ownedVectors: GPUVector[]
): GPUData<'uint32'> {
  /** Owned storage for one fallback validity batch. */
  const vector = createGPUAnalyticsOutputVector(graph.device, id, 'uint32', length);
  ownedVectors.push(vector);
  if (length) {
    /** Binding initialized before any compound consumer reads it. */
    const output = graph.importGPUVector(id + '-view', vector).data[0];
    addGPUAnalyticsComputePass(graph, {
      id,
      length,
      resources: [{buffer: output, usage: 'storage-write'}],
      bindings: {output},
      source: `
@group(0) @binding(0) var<storage, read_write> output: array<u32>;
@compute @workgroup_size(${LU_ANALYTICS_WORKGROUP_SIZE})
fn main(@builtin(local_invocation_index) localInvocationIndex: u32,
        @builtin(workgroup_id) workgroupId: vec3<u32>) {
  ${getGPUAnalyticsInvocationIndexSource(graph, length)}
  if (index < ${length}u) { output[index] = 1u; }
}`
    });
  }
  return vector.data[0];
}
