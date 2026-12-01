// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer, type Device} from '@luma.gl/core/api';
import type {GPUCommandGraph} from '../../gpu-core/gpu-command-graph';
import type {GPUGraphDataView} from '../../gpu-core/gpu-command-graph-types';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../../gpu-core/gpu-command-node';
import {validatePackedUint32View} from '../../gpu-core/graph-data-view-utils';
import {GPUData} from '../../gpu-data/gpu-data';
import {GPUVector} from '../../gpu-data/gpu-vector';
import {
  GPURecordBatch,
  type GPURecordBatchSourceInfo
} from '../../gpu-tables/table/gpu-record-batch';
import {GPUTable} from '../../gpu-tables/table/gpu-table';
import {getSpatialOperationNodes} from '../../utils/gpu-spatial-operation';
import {
  GPUParquetByteStreamSplitDecoder,
  makeGPUParquetByteStreamSplitStats
} from './gpu-parquet-byte-stream-split-decoder';

/** Table formats backed by one 32-bit Parquet physical value. */
export type GPUParquetByteStreamSplitColumnFormat = 'float32' | 'sint32' | 'uint32';

/** Resident BYTE_STREAM_SPLIT payloads for a scalar Parquet column, in source order. */
export type GPUDecodeParquetByteStreamSplitProps<
  Name extends string = string,
  Format extends GPUParquetByteStreamSplitColumnFormat = GPUParquetByteStreamSplitColumnFormat
> = {
  id: string;
  column: Name;
  format: Format;
  pages: readonly {
    /** Borrowed byte planes over the present values, with one word per physical value. */
    input: GPUGraphDataView<'uint32'>;
    /** Physical value count, excluding null rows. */
    valueCount: number;
    /** Optional per-row layout, such as the scalar outputs of GPUParquetLevelLayout. */
    layout?: {
      /** One for a present row, zero for a null row. */
      validity: GPUGraphDataView<'uint32'>;
      /** Exclusive count of present values within this page, with one entry per row. */
      valueOffsets: GPUGraphDataView<'uint32'>;
    };
    sourceInfo?: GPURecordBatchSourceInfo;
  }[];
};

/** Graph-owned table and optional row-validity sidecar, each retaining the page boundaries. */
export type GPUDecodeParquetByteStreamSplitResult<
  Name extends string = string,
  Format extends GPUParquetByteStreamSplitColumnFormat = GPUParquetByteStreamSplitColumnFormat
> = {
  readonly table: GPUTable<Record<Name, Format>>;
  readonly validity: Partial<Record<Name, GPUVector<'uint32'>>>;
};

/** Decode a resident 32-bit Parquet column for consumers in the same command graph. */
export const gpuDecodeParquetByteStreamSplit = {
  [gpuCommandGraphContribution]<
    Parameters,
    Name extends string,
    Format extends GPUParquetByteStreamSplitColumnFormat
  >(
    graph: GPUCommandGraph<Parameters>,
    {id, column, format, pages}: GPUDecodeParquetByteStreamSplitProps<Name, Format>
  ): GPUCommandGraphContribution<GPUDecodeParquetByteStreamSplitResult<Name, Format>> {
    const nullable = pages.some(page => page.layout !== undefined);
    for (const {input, valueCount, layout} of pages) {
      const {wordCount} = makeGPUParquetByteStreamSplitStats(valueCount, 4);
      const views = layout ? [input, layout.validity, layout.valueOffsets] : [input];
      for (const view of views) {
        validatePackedUint32View(view, id);
        // Payload and row-layout views must belong to the enclosing graph.
        assert(view.buffer.graph === graph);
      }
      // Nullable layouts have matching lengths and at least as many rows as physical values.
      assert(input.length >= wordCount);
      assert(
        !layout ||
          (layout.validity.length === layout.valueOffsets.length &&
            layout.validity.length >= valueCount &&
            layout.validity.length <= 0x3fffffff)
      );
    }

    const fields = [{name: column, format, nullable}];
    const values: GPUData<Format>[] = [];
    const masks: GPUData<'uint32'>[] = [];
    try {
      const batches = pages.map(({input, valueCount, layout, sourceInfo}, pageIndex) => {
        const pageId = `${id}-page-${pageIndex}`;
        const length = layout?.validity.length ?? valueCount;
        const output = allocateChunk(graph.device, pageId, format, length);
        values.push(output);
        const outputView = graph.importGPUData(pageId, output);
        const words = graph.createDataView(outputView.buffer, {format: 'uint32', length});

        if (!layout) addDecode(graph, pageId, input, words, valueCount);
        if (nullable) {
          const mask = allocateChunk(graph.device, `${pageId}-validity`, 'uint32', length);
          masks.push(mask);
          const validity = graph.importGPUData(`${pageId}-validity`, mask);
          if (layout && valueCount > 0) {
            const scratch = graph.createTransientBuffer({
              id: graph.getUniqueResourceId(`${pageId}-dense`),
              byteLength: valueCount * 4,
              usage: Buffer.STORAGE
            });
            const dense = graph.createDataView(scratch, {format: 'uint32', length: valueCount});
            addDecode(graph, pageId, input, dense, valueCount);
            graph.add(
              getSpatialOperationNodes(graph, {
                id: `${pageId}-align-rows`,
                length,
                inputs: {dense, flags: layout.validity, offsets: layout.valueOffsets},
                outputs: {values: words, validity},
                body: `
                  let offset = readOffsets(index);
                  if (readFlags(index) != 0u && offset < ${valueCount}u) {
                    writeValues(index, readDense(offset));
                    writeValidity(index, 1u);
                  } else {
                    writeValues(index, 0u);
                    writeValidity(index, 0u);
                  }`
              })
            );
          } else {
            graph.add(
              getSpatialOperationNodes(graph, {
                id: `${pageId}-fill`,
                length,
                inputs: {},
                outputs: layout ? {values: words, validity} : {validity},
                body: layout
                  ? 'writeValues(index, 0u); writeValidity(index, 0u);'
                  : 'writeValidity(index, 1u);'
              })
            );
          }
        }

        return new GPURecordBatch<Record<Name, Format>>({
          fields,
          gpuData: {[column]: output},
          numRows: length,
          sourceInfo
        });
      });
      const table = new GPUTable<Record<Name, Format>>(
        batches.length ? {batches} : {schema: {fields, metadata: new Map()}}
      );
      const mask = nullable
        ? new GPUVector({type: 'data', name: column, data: masks, ownsData: true})
        : undefined;
      const validity: Partial<Record<Name, GPUVector<'uint32'>>> = {};
      if (mask) validity[column] = mask;
      return {
        result: {table, validity},
        destroy: () => {
          table.destroy();
          mask?.destroy();
        }
      };
    } catch (error) {
      for (const chunk of values) chunk.destroy();
      for (const chunk of masks) chunk.destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUDecodeParquetByteStreamSplitProps>;

function allocateChunk<Format extends GPUParquetByteStreamSplitColumnFormat>(
  device: Device,
  id: string,
  format: Format,
  length: number
): GPUData<Format> {
  const buffer = device.createBuffer({
    id,
    byteLength: Math.max(1, length) * 4,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  return new GPUData({buffer, format, length, ownsBuffer: true});
}

function addDecode<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  input: GPUGraphDataView<'uint32'>,
  output: GPUGraphDataView<'uint32'>,
  valueCount: number
): void {
  new GPUParquetByteStreamSplitDecoder({
    id: `${id}-decode`,
    input,
    output,
    valueCount,
    byteWidth: 4
  }).addToGraph(graph);
}
