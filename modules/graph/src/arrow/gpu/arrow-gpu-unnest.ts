// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core';
import {GPUData} from '@luma.gl/graph/gpu-data';
import type {GPUCommandGraph} from '@luma.gl/graph/gpu-core';
import {
  DataType,
  Precision,
  type Data,
  type Float32,
  type Int32,
  type Uint32,
  type Vector
} from 'apache-arrow';
import {
  compileGPUDataFrameUnnest,
  type CompiledGPUDataFrameUnnest,
  type GPUDataFrameUnnestOptions,
  type GPUUnnestBatch,
  type GPUUnnestChild,
  type GPUUnnestField
} from '../../gpu-dataframe/gpu-unnest';
import type {GPUAnalyticsScalarFormat} from '../../gpu-dataframe/gpu-analytics-compiler-utils';
import type {GPUDataFrameQueryParameters} from '../../gpu-dataframe/gpu-query-compiler';
import {getArrowDataBufferSource} from './arrow-gpu-data';

/**
 * Uploads a numeric Arrow List, FixedSizeList, or Map and compiles bounded CROSS or LEFT
 * expansion. Child values retain their original scalar formats and are expanded on the GPU.
 */
export function compileGPUUnnestFromArrow(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  collection: Vector,
  options: GPUDataFrameUnnestOptions
): CompiledGPUDataFrameUnnest {
  return compileArrowUnnestProjection(
    graph,
    collection,
    options,
    getArrowUnnestFields(collection.type),
    true
  );
}

/** Binds a result field to either a flattened child or a parent-aligned Arrow vector. @internal */
export type ArrowUnnestField = GPUUnnestField &
  Readonly<{
    /** Flattened child index when the SQL field originates in the collection. */
    childIndex?: number;
    /** Batch-aligned vector when the value originates in the parent table. */
    parent?: Vector;
  }>;

/** Validates the collection and describes its scalar children in Arrow schema order. @internal */
export function getArrowUnnestFields(type: DataType): readonly ArrowUnnestField[] {
  if (DataType.isMap(type)) {
    return type.children[0].type.children.map((field, childIndex) => ({
      name: childIndex === 0 ? 'key' : 'value',
      format: getUnnestFormat(field.type),
      childIndex
    }));
  }
  if (DataType.isFixedSizeList(type) || DataType.isList(type)) {
    return [{name: 'value', format: getUnnestFormat(type.children[0].type), childIndex: 0}];
  }
  throw new Error('Arrow GPU UNNEST requires List, FixedSizeList, or Map');
}

/** Uploads only bound scalar inputs for the bounded expansion stage. @internal */
export function compileArrowUnnestProjection(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  collection: Vector,
  options: GPUDataFrameUnnestOptions,
  fields: readonly ArrowUnnestField[],
  includeIdentityColumns = false
): CompiledGPUDataFrameUnnest {
  /** Maps emit fields from their entry struct. */
  const isMap = DataType.isMap(collection.type);
  /** Fixed-size lists derive offsets from their declared width. */
  const width = DataType.isFixedSizeList(collection.type) ? collection.type.listSize : undefined;
  /** Every GPU buffer is released if the adapter fails before transferring ownership. */
  const uploaded: GPUData<GPUAnalyticsScalarFormat>[] = [];
  /** Collection batches prepared in their original Arrow order. */
  let batches: GPUUnnestBatch[];
  try {
    batches = collection.data.map((data, batchIndex) => {
      /** Child offsets rebased to the beginning of this slice. */
      const offsets = getUnnestOffsets(data, width);
      /** Number of child entries referenced by this batch. */
      const length = offsets[offsets.length - 1];
      /** Offset into the variable-width child vector before rebasing. */
      const first = width === undefined ? (data.valueOffsets?.[0] ?? 0) : 0;
      /** Logical child slice covered by the parent collection. */
      const entries = data.children[0]?.slice(first, length);
      if (!entries || entries.length !== length)
        throw new Error('Arrow GPU UNNEST collection offsets exceed its child data');
      /** One scalar child for lists or one field per map entry component. */
      const children = isMap ? entries.children : [entries];
      /** Null map entries invalidate both key and value. */
      const entryValidity = isMap ? makeUnnestValidity(entries) : undefined;
      return {
        offsets,
        validity: makeUnnestValidity(data),
        children: fields.map((field, fieldIndex): GPUUnnestChild | undefined => {
          if (field.source === 'ordinality' || field.source === 'selection') return undefined;
          /** Parent inputs align with a parent row rather than a flattened list element. */
          const parent = field.source === 'parent';
          /** Arrow storage for the bound parent or flattened child field. */
          const child = parent ? field.parent?.data[batchIndex] : children[field.childIndex!];
          /** Number of input values before expansion. */
          const valueCount = parent ? data.length : length;
          if (!child || child.length !== valueCount)
            throw new Error('Arrow GPU UNNEST input batch length mismatch');
          /** Entry validity applies only to fields read from the map, never to parent columns. */
          const entryMask = parent ? undefined : entryValidity;
          /** Original packed scalar bytes or one dummy word for empty storage. */
          const values = valueCount
            ? getArrowDataBufferSource(child as Data<Float32 | Int32 | Uint32>)
            : new Uint32Array(1);
          /** Owned GPU storage for one flattened child field. */
          const buffer = graph.device.createBuffer({
            id: `arrow-unnest-${batchIndex}-input-${fieldIndex}`,
            usage: Buffer.STORAGE,
            data: values
          });
          /** GPU wrapper that transfers ownership of the uploaded child buffer. */
          let gpuData: GPUData<GPUAnalyticsScalarFormat>;
          try {
            gpuData = new GPUData({
              buffer,
              format: field.format,
              length: valueCount,
              ownsBuffer: true
            });
          } catch (error) {
            buffer.destroy();
            throw error;
          }
          uploaded.push(gpuData);
          /** Optional child mask aligned with the uploaded values. */
          const validity = makeUnnestValidity(child);
          if (validity && entryMask) {
            for (let row = 0; row < valueCount; row++) validity[row] &= entryMask[row];
          }
          return {data: gpuData, validity: validity ?? entryMask};
        })
      };
    });
  } catch (error) {
    for (const data of uploaded) data.destroy();
    throw error;
  }
  return compileGPUDataFrameUnnest(graph, fields, batches, options, includeIdentityColumns);
}

/** Restricts the first expansion path to exact, packed 32-bit Arrow scalar layouts. */
export function getUnnestFormat(type: DataType): GPUAnalyticsScalarFormat {
  if (DataType.isInt(type) && type.bitWidth === 32) return type.isSigned ? 'sint32' : 'uint32';
  if (DataType.isFloat(type) && type.precision === Precision.SINGLE) return 'float32';
  throw new Error('Arrow GPU UNNEST requires Int32, Uint32, or Float32 scalar fields');
}

/** Normalizes a sliced Arrow list's offsets without expanding parent rows on the CPU. */
function getUnnestOffsets(data: Data, width: number | undefined): Uint32Array {
  /** Child offsets rebased to the beginning of this slice. */
  const offsets = new Uint32Array(data.length + 1);
  if (width !== undefined) {
    if (data.length * width > 0xffffffff)
      throw new Error('Arrow GPU UNNEST offsets must fit uint32');
    for (let row = 1; row <= data.length; row++) offsets[row] = row * width;
    return offsets;
  }
  /** Chunk-local Arrow offsets, which may start above zero after slicing. */
  const original = data.valueOffsets;
  if (!data.length) return offsets;
  if (!original || original.length < offsets.length || original[0] < 0) {
    throw new Error('Arrow GPU UNNEST requires valid collection offsets');
  }
  for (let row = 1; row <= data.length; row++) {
    if (original[row] < original[row - 1])
      throw new Error('Arrow GPU UNNEST requires monotone offsets');
    offsets[row] = original[row] - original[0];
  }
  return offsets;
}

/** Expands only validity metadata, preserving Arrow's sliced logical row order. */
function makeUnnestValidity(data: Data): Uint32Array | undefined {
  if (!data.nullCount) return undefined;
  return Uint32Array.from({length: data.length}, (_, index) => Number(data.getValid(index)));
}
