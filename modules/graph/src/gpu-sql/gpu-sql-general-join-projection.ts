// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {type GPUVector, type GPUVectorWGSLFormat} from '@luma.gl/graph/gpu-data';
import {getViewElementOffset} from '../gpu-core/graph-data-view-utils';
import {type GPUCommandGraph, type GraphDataView} from '../gpu-core/gpu-command-graph';
import type {GPUField} from '@luma.gl/graph/gpu-tables';
import {
  addGPUAnalyticsWordPass,
  createGPUAnalyticsResultTable,
  validateGPUAnalyticsOutputLength,
  validateGPUAnalyticsSource
} from '../gpu-dataframe/gpu-analytics-compiler-utils';
import {
  GPUDataFrame,
  type GPUDataFrameDictionaries,
  type GPUDataFrameValidity
} from '../gpu-dataframe/gpu-data-frame';
import {addGPUJoinProjectionPass} from '../gpu-dataframe/gpu-join-projection';
import {
  getGPUJoinPairRowCounts,
  type GPUDataFrameJoinPairsContribution,
  type CompiledGPUDataFrameJoinPairs
} from '../gpu-dataframe/gpu-join-pairs';
import {
  createGPUQueryOutputVector,
  type GPUDataFrameQueryParameters
} from '../gpu-dataframe/gpu-query-compiler';
import {getGPUVectorWGSLLayout} from '@luma.gl/graph/gpu-data';

/** One referenced source column and its name in the capacity-backed pair relation. */
export type GPUSQLGeneralJoinField = {
  /** Existing GPU dataframe owning the referenced vector. */
  source: GPUDataFrame;
  /** Left or right row IDs determine the gather address. */
  side: 'left' | 'right';
  /** Exact source field name. */
  column: string;
  /** Distinct physical name after binding the SQL namespaces. */
  name: string;
};

/** Compiles payload gathering as a standalone stage. */
export function compileGPUSQLJoinProjection(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  pairs: CompiledGPUDataFrameJoinPairs,
  fields: readonly GPUSQLGeneralJoinField[],
  selection: string
) {
  const projection = addGPUSQLJoinProjection(graph, pairs, fields, selection, 'general-join');
  try {
    return {...projection, graph: graph.compile()};
  } catch (error) {
    projection.destroy();
    throw error;
  }
}

/** Gathers payloads from row pairs into a bounded GPU relation in the enclosing graph. */
export function addGPUSQLJoinProjection(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  pairs: GPUDataFrameJoinPairsContribution | CompiledGPUDataFrameJoinPairs,
  fields: readonly GPUSQLGeneralJoinField[],
  selection: string,
  prefix: string
) {
  /** The same capacity backs each output column and the live-row mask. */
  const capacity = pairs.leftRowIndices.length;
  /** Owns allocated buffers until a complete projection plan can take responsibility. */
  const resources: GPUVector[] = [];
  const sources = new Map<GPUDataFrame, GPUDataFrame>();
  /** Arrow-free relation metadata and vector sidecars are populated together. */
  const schema: GPUField[] = [];
  /** Capacity-backed GPU vectors indexed by bound SQL names. */
  const columns = new Map<string, GPUVector>();
  /** Explicit null sidecars consumed by the terminal planner. */
  const validity: GPUDataFrameValidity = Object.create(null);
  /** Source text codebooks retained for identity gathers. */
  const dictionaries: GPUDataFrameDictionaries = Object.create(null);

  /** Allocates storage and imports its single capacity-backed output chunk. */
  const allocate = <Format extends GPUVectorWGSLFormat>(name: string, format: Format) => {
    /** Output buffers are readable by existing sort, grouping, and Arrow adapters. */
    const vector = createGPUQueryOutputVector(
      graph.device,
      name,
      [[capacity]],
      format,
      false,
      true
    );
    resources.push(vector);
    return {vector, view: graph.importGPUVector(name, vector).data[0]};
  };

  try {
    const columnsBySource = new Map<GPUDataFrame, Set<string>>();
    for (const {source, column} of fields) {
      let sourceColumns = columnsBySource.get(source);
      if (!sourceColumns) {
        sourceColumns = new Set();
        columnsBySource.set(source, sourceColumns);
      }
      sourceColumns.add(column);
    }
    for (const [source, sourceColumns] of columnsBySource) {
      sources.set(source, source.select([...sourceColumns]));
    }
    /** Tracks the number of published pairs independently of row-index values or nullness. */
    const live = allocate(prefix + '-live', 'uint32');
    columns.set(selection, live.vector);
    schema.push({name: selection, format: 'uint32', nullable: false});
    if (capacity) {
      /** Pair identities, match flags, and publication diagnostics belong to the first graph. */
      const {published: count} =
        'rowCounts' in pairs
          ? pairs.rowCounts
          : getGPUJoinPairRowCounts(
              graph,
              graph.importGPUData(prefix + '-pair-counts', pairs.counts.data[0]),
              capacity
            );
      /** Match validity distinguishes LEFT placeholders from valid right row zero. */
      const rightValidity = graph.importGPUVector(
        prefix + '-pair-right-validity',
        pairs.rightValidity
      ).data[0];
      /** Original left source identities from the pair graph. */
      const leftRows = graph.importGPUVector(prefix + '-pair-left-ids', pairs.leftRowIndices)
        .data[0];
      /** Original right source identities from the pair graph. */
      const rightRows = graph.importGPUVector(prefix + '-pair-right-ids', pairs.rightRowIndices)
        .data[0];
      /** Padded slots are excluded even when another query previously filled their buffers. */
      const matched = allocate(prefix + '-matched', 'uint32');
      addGPUAnalyticsWordPass(
        graph,
        prefix + '-mark-slots',
        capacity,
        {
          count: {view: count, access: 'read'},
          rightValidity: {view: rightValidity, access: 'read'},
          live: {view: live.view, access: 'write'},
          matched: {view: matched.view, access: 'write'}
        },
        `
let published = index < count[${getViewElementOffset(count)}u];
live[index] = select(0u, 1u, published);
matched[index] = select(0u, rightValidity[${getViewElementOffset(rightValidity)}u + index], published);
`
      );
      for (const [index, field] of fields.entries()) {
        addField(
          field,
          index,
          field.side === 'left' ? leftRows : rightRows,
          field.side === 'left' ? live.view : matched.view
        );
      }
    } else {
      for (const [index, field] of fields.entries()) addField(field, index);
    }

    /** Retain the projected chunks as borrowed views owned by this projection. */
    const table = createGPUAnalyticsResultTable({schema: {metadata: new Map()}}, schema, columns);
    try {
      const frame = new GPUDataFrame({table, validity, dictionaries});
      return {
        frame,
        destroy() {
          frame.destroy();
          table.destroy();
          for (const vector of resources.splice(0)) vector.destroy();
          for (const source of sources.values()) source.destroy();
          sources.clear();
        }
      };
    } catch (error) {
      table.destroy();
      throw error;
    }
  } catch (error) {
    for (const vector of resources) vector.destroy();
    for (const source of sources.values()) source.destroy();
    throw error;
  }

  /** Gathers one packed column using the row identities and validity for its side. */
  function addField(
    {source: originalSource, column, name}: GPUSQLGeneralJoinField,
    index: number,
    rows?: GraphDataView<'uint32'>,
    matches?: GraphDataView<'uint32'>
  ): void {
    const source = sources.get(originalSource)!;
    /** Payload format and metadata are determined by the original source schema. */
    const field = source.schema.fields.find(candidate => candidate.name === column)!;
    /** Packed storage layout used by the existing gather kernel. */
    const format = field.format as GPUVectorWGSLFormat;
    if (!/^(float32|sint32|uint32)(x[234])?$/.test(format))
      throw new Error('General GPU SQL join requires a packed 32-bit payload for "' + column + '"');
    /** Vector payloads can reach a storage binding limit before scalar row IDs do. */
    const vectorLayout = getGPUVectorWGSLLayout(format);
    validateGPUAnalyticsOutputLength(graph, capacity * vectorLayout.components);
    validateGPUAnalyticsSource(source, [column], () => vectorLayout.packedByteStride);
    /** Output and null sidecar are initialized independently of the source batch count. */
    const id = prefix + '-field-' + index;
    /** Destination with precisely one row for each potential published pair. */
    const output = allocate(id, format);
    /** Marks nullable source values and missing right payloads. */
    const mask = allocate(id + '-validity', 'uint32');
    columns.set(name, output.vector);
    validity[name] = mask.vector;
    schema.push({...field, name, nullable: true});
    if (source.dictionaries[column]) dictionaries[name] = source.dictionaries[column];
    if (!rows || !matches || !source.numRows) return;

    /** Source IDs need not start at zero, but their nonempty ranges cannot overlap. */
    let offset = 0;
    /** Map original global identities to their borrowed GPU chunks. */
    const ranges = source.batches
      .flatMap((batch, batchIndex) => {
        /** Same provenance convention as the native pair compiler. */
        const first = batch.sourceInfo?.sourceRowIndexOffset ?? offset;
        offset += batch.numRows;
        return batch.numRows ? [{batchIndex, first, length: batch.numRows}] : [];
      })
      .sort((left, right) => left.first - right.first);
    if (
      ranges.some(
        ({first}, range) => range > 0 && first < ranges[range - 1].first + ranges[range - 1].length
      )
    )
      throw new Error('General GPU SQL join requires nonoverlapping source row identities');

    /** Borrow packed values and Arrow-free null masks from the original source. */
    const input = graph.importGPUVector(
      id + '-source',
      source.table.gpuVectors[column] as GPUVector<GPUVectorWGSLFormat>
    );
    /** Original source validity sidecar for this payload. */
    const inputValidity = source.validity[column];
    /** Graph view of the source null-mask rows. */
    const valid = inputValidity && graph.importGPUVector(id + '-source-validity', inputValidity);
    if (field.nullable && !valid)
      throw new Error('General GPU SQL join requires source column validity');
    for (const [range, {batchIndex, first}] of ranges.entries()) {
      addGPUJoinProjectionPass(graph, id + '-gather-' + range, {
        rows,
        matches,
        first,
        input: input.data[batchIndex],
        inputValidity: valid?.data[batchIndex],
        output: output.view,
        outputValidity: mask.view,
        initialize: range === 0
      });
    }
  }
}
