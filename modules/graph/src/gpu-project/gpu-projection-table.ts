// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuProj.

import {graphDispose} from '../utils/graph-dispose';
import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUData, type GPUVector} from '@luma.gl/graph/gpu-data';
import type {GPUCommandGraph, GPUGraphVectorView} from '../gpu-core/gpu-command-graph';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {GPURecordBatch} from '../gpu-tables/table/gpu-record-batch';
import type {GPUField} from '../gpu-tables/table/gpu-schema';
import {GPUTable} from '../gpu-tables/table/gpu-table';
import {GPUProjectionProgram} from './gpu-projection-program';
import type {CompiledProjection} from './projection-program';

export type GPUProjectionTableProps = {
  id: string;
  projection: CompiledProjection;
  /** Resident source rows. Accepts typed tables without erasing their column types. */
  table: {
    readonly schema: {fields: readonly GPUField[]; metadata: ReadonlyMap<string, string>};
    readonly batches: readonly GPURecordBatch[];
  };
  /** Packed uint32x4 containing two little-endian IEEE binary64 coordinates per row. */
  positions: string;
  /** Optional packed uint32 mask, with zero meaning invalid and nonzero meaning valid. */
  inputValidity?: string;
  /** Give projected position and validity buffers vertex usage for direct drawing. */
  renderable?: boolean;
};

export type ProjectedGPUTableColumns = {
  positions: 'float32x2' | 'float32x4';
  validity: 'uint32';
};

/**
 * Derived position/validity table. Borrows source chunks; owns output and parameter buffers.
 * Snapshots batch topology at construction. Never uploads, packs, submits or reads back rows.
 */
export class GPUProjectionTable {
  readonly table: GPUTable<ProjectedGPUTableColumns>;
  readonly projection: CompiledProjection;
  private readonly sources: {positions: GPUData<'uint32x4'>; validity?: GPUData<'uint32'>}[];
  private readonly contributors: GPUProjectionProgram[] = [];
  private readonly outputs: {
    positions: GPUData<'float32x2' | 'float32x4'>;
    validity: GPUData<'uint32'>;
  }[] = [];
  private readonly registeredBatches = new Set<number>();
  private registeredAll = false;
  private destroyed = false;

  constructor(
    private readonly device: Device,
    private readonly props: GPUProjectionTableProps
  ) {
    this.projection = props.projection;
    if (props.projection.inputFormat !== 'uint32x4') {
      throw new Error('projection tables require binary64 input');
    }
    for (const [name, format] of [
      [props.positions, 'uint32x4'],
      ...(props.inputValidity ? [[props.inputValidity, 'uint32']] : [])
    ]) {
      if (props.table.schema.fields.find(field => field.name === name)?.format !== format) {
        throw new Error(`projection table column ${name} requires ${format}`);
      }
    }
    // Validate all batches before allocating any output or changing a graph.
    this.sources = props.table.batches.map(batch => {
      if (batch.gpuData['indices'] || (batch.nullCount && !props.inputValidity)) {
        throw new Error('projection tables require dense rows and explicit validity');
      }
      return {
        positions: getPackedColumn(device, batch, props.positions, 'uint32x4', 16),
        validity: props.inputValidity
          ? getPackedColumn(device, batch, props.inputValidity, 'uint32', 4)
          : undefined
      };
    });
    const format = props.projection.precision === 'double-single' ? 'float32x4' : 'float32x2';
    const owned: GPUData[] = [];
    const makeData = <Format extends 'float32x2' | 'float32x4' | 'uint32'>(
      name: string,
      format: Format,
      length: number,
      width: number
    ): GPUData<Format> => {
      const data = new GPUData({
        buffer: device.createBuffer({
          id: `${props.id}-${name}`,
          byteLength: Math.max(1, length) * width,
          usage: Buffer.STORAGE | Buffer.COPY_SRC | (props.renderable ? Buffer.VERTEX : 0)
        }),
        format,
        length,
        ownsBuffer: true
      });
      owned.push(data);
      return data;
    };
    try {
      const batches = props.table.batches.map((batch, index) => {
        const gpuData = {
          positions: makeData(
            `positions-${index}`,
            format,
            batch.numRows,
            format === 'float32x4' ? 16 : 8
          ),
          validity: makeData(`validity-${index}`, 'uint32', batch.numRows, 4)
        };
        this.outputs.push(gpuData);
        return new GPURecordBatch<ProjectedGPUTableColumns>({
          gpuData,
          sourceInfo: batch.sourceInfo,
          // Preserve opaque batch provenance. CRS/output encoding lives on the transform, not in
          // copied source-field metadata. GPU row validity is not a CPU-known null count.
          metadata: new Map(batch.schema.metadata)
        });
      });
      this.table = batches.length
        ? new GPUTable({batches})
        : new GPUTable({
            schema: {
              fields: [
                {name: 'positions', format, nullable: false, metadata: new Map()},
                {name: 'validity', format: 'uint32', nullable: false, metadata: new Map()}
              ],
              metadata: new Map(props.table.schema.metadata)
            }
          });
    } catch (error) {
      for (const data of owned) data.destroy();
      throw error;
    }
  }

  /** Register all batches, or a disjoint subset, on a caller-owned graph. */
  addToGraph<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    batchIndices?: readonly number[]
  ): void {
    if (this.destroyed || this.registeredAll || graph.device !== this.device) {
      throw new Error('projection table requires a live, unregistered contributor on its device');
    }
    const indices = batchIndices ?? this.sources.map((_, index) => index);
    if (
      new Set(indices).size !== indices.length ||
      indices.some(
        index =>
          !Number.isSafeInteger(index) ||
          index < 0 ||
          index >= this.sources.length ||
          this.registeredBatches.has(index)
      )
    ) {
      throw new Error('projection table requires distinct unregistered batch indices');
    }
    // A graph is not transactional. If registration fails, discard the contributor.
    this.registeredAll = batchIndices === undefined;
    for (const index of indices) this.registeredBatches.add(index);
    for (const index of indices) {
      const source = this.sources[index];
      if (!source.positions.length) continue;
      const id = `${this.props.id}-batch-${index}`;
      const output = this.outputs[index];
      const contributor = new GPUProjectionProgram({
        id,
        projection: this.projection,
        positions: graph.importGPUData(`${id}-input`, source.positions),
        inputValidity: source.validity
          ? graph.importGPUData(`${id}-mask`, source.validity)
          : undefined,
        output: graph.importGPUData(`${id}-output`, output.positions),
        validity: graph.importGPUData(`${id}-validity`, output.validity)
      });
      this.contributors.push(contributor);
      contributor.addToGraph(graph);
    }
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Call after submitted work completes. Never destroys input data or the caller's graph. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const contributor of this.contributors) contributor.destroy();
    this.table.destroy();
  }
}

/** Borrowed projection results, with views in the same order as the input table's batches. */
export type GPUProjectTableResult = {
  /** Derived table preserves batch metadata, row identities, and empty batches. */
  readonly table: GPUTable<ProjectedGPUTableColumns>;
  /** Local float32 pairs or packed double-single coordinates, as selected by the projection. */
  readonly positions: GPUGraphVectorView<ProjectedGPUTableColumns['positions']>;
  /** One uint32 flag per row. Consumers must use this flag to distinguish invalid positions. */
  readonly validity: GPUGraphVectorView<'uint32'>;
};

/** Project a resident table into an enclosing graph that owns the derived output and parameters. */
export const gpuProjectTable = {
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUProjectionTableProps
  ): GPUCommandGraphContribution<GPUProjectTableResult> {
    const projected = new GPUProjectionTable(graph.device, props);
    try {
      projected.addToGraph(graph);
      const {table} = projected;
      const format = props.projection.precision === 'double-single' ? 'float32x4' : 'float32x2';
      return {
        result: {
          table,
          positions: importProjectedColumn(graph, props.id, table, 'positions', format),
          validity: importProjectedColumn(graph, props.id, table, 'validity', 'uint32')
        },
        destroy: () => projected.destroy()
      };
    } catch (error) {
      projected.destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUProjectionTableProps>;

function importProjectedColumn<
  Column extends keyof ProjectedGPUTableColumns,
  Format extends ProjectedGPUTableColumns[Column],
  Parameters
>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  table: GPUTable<ProjectedGPUTableColumns>,
  column: Column,
  format: Format
): GPUGraphVectorView<Format> {
  // Only GPUProjectionTable creates this table. Its vectors have the formats selected above.
  const vector = table.gpuVectors[column] as GPUVector<Format> | undefined;
  return graph.importGPUVector(id + '-' + column, vector ?? {format, data: [], length: 0});
}

function getPackedColumn<Format extends 'uint32x4' | 'uint32'>(
  device: Device,
  batch: GPURecordBatch,
  name: string,
  format: Format,
  width: number
): GPUData<Format> {
  const data = batch.gpuData[name];
  if (
    !data ||
    data.format !== format ||
    !Number.isSafeInteger(data.length) ||
    data.length < 0 ||
    !Number.isSafeInteger(data.byteOffset) ||
    data.byteOffset < 0 ||
    data.length !== batch.numRows ||
    data.byteStride !== width ||
    data.rowByteLength !== width ||
    data.byteOffset % width !== 0 ||
    data.nullBitmap ||
    data.buffer.destroyed ||
    data.buffer.device !== device ||
    !(data.buffer.usage & Buffer.STORAGE) ||
    data.byteOffset + data.length * width > data.buffer.byteLength
  ) {
    throw new Error(
      `projection table column ${name} requires packed ${format} storage without a null bitmap`
    );
  }
  // The table's runtime field selection has been checked at this adapter boundary.
  return data as GPUData<Format>;
}
