// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer} from '@luma.gl/core/api';
import {GPUData} from '../../gpu-data/gpu-data';
import type {GPUCommandGraph} from '../../gpu-core/gpu-command-graph';
import type {GPUGraphDataView} from '../../gpu-core/gpu-command-graph-types';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../../gpu-core/gpu-command-node';
import {
  GPURecordBatch,
  type GPURecordBatchSourceInfo
} from '../../gpu-tables/table/gpu-record-batch';
import {GPUTable} from '../../gpu-tables/table/gpu-table';
import {GPUParquetPlainBooleanDecoder} from './gpu-parquet-plain-boolean-decoder';

/** Resident PLAIN payloads for a required Parquet BOOLEAN column, in source order. */
export type GPUDecodeParquetPlainBooleanProps<Name extends string = string> = {
  id: string;
  /** Name of the resulting uint32 column. */
  column: Name;
  pages: readonly {
    /** Borrowed LSB-first packed payload, padded to a whole word. */
    input: GPUGraphDataView<'uint32'>;
    valueCount: number;
    sourceInfo?: GPURecordBatchSourceInfo;
  }[];
};

/** Borrowed table with one output batch per supplied page. */
export type GPUDecodeParquetPlainBooleanResult<Name extends string = string> = {
  readonly table: GPUTable<Record<Name, 'uint32'>>;
};

/** Decode a resident Parquet BOOLEAN column for consumers in the same command graph. */
export const gpuDecodeParquetPlainBoolean = {
  [gpuCommandGraphContribution]<Parameters, Name extends string>(
    graph: GPUCommandGraph<Parameters>,
    {id, column, pages}: GPUDecodeParquetPlainBooleanProps<Name>
  ): GPUCommandGraphContribution<GPUDecodeParquetPlainBooleanResult<Name>> {
    const fields = [{name: column, format: 'uint32' as const}];
    const chunks: GPUData<'uint32'>[] = [];
    try {
      const batches = pages.map(({input, valueCount, sourceInfo}, pageIndex) => {
        // Reject invalid counts before allocating an output buffer.
        assert(Number.isSafeInteger(valueCount) && valueCount >= 0 && valueCount <= 0xffffffff);
        const pageId = `${id}-page-${pageIndex}`;
        const buffer = graph.device.createBuffer({
          id: pageId,
          byteLength: Math.max(1, valueCount) * Uint32Array.BYTES_PER_ELEMENT,
          usage: Buffer.STORAGE | Buffer.COPY_SRC
        });
        const chunk = new GPUData({buffer, format: 'uint32', length: valueCount, ownsBuffer: true});
        chunks.push(chunk);
        const output = graph.importGPUData(pageId, chunk);
        new GPUParquetPlainBooleanDecoder({
          id: `${pageId}-decode`,
          input,
          output,
          valueCount
        }).addToGraph(graph);
        return new GPURecordBatch<Record<Name, 'uint32'>>({
          fields,
          gpuData: {[column]: chunk},
          numRows: valueCount,
          sourceInfo
        });
      });
      const table = new GPUTable<Record<Name, 'uint32'>>(
        batches.length ? {batches} : {schema: {fields, metadata: new Map()}}
      );
      return {result: {table}, destroy: () => table.destroy()};
    } catch (error) {
      for (const chunk of chunks) chunk.destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUDecodeParquetPlainBooleanProps>;
