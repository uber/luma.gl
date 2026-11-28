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
  type GPUUnnestChild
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
  const {type} = collection;
  const isMap = DataType.isMap(type);
  const fixed = DataType.isFixedSizeList(type);
  if (!isMap && !fixed && !DataType.isList(type)) {
    throw new Error('Arrow GPU UNNEST requires List, FixedSizeList, or Map');
  }
  const fields = isMap
    ? type.children[0].type.children.map((field, index) => ({
        name: index === 0 ? 'key' : 'value',
        format: getUnnestFormat(field.type)
      }))
    : [{name: 'value', format: getUnnestFormat(type.children[0].type)}];
  /** Every GPU buffer is released if the adapter fails before transferring ownership. */
  const uploaded: GPUData<GPUAnalyticsScalarFormat>[] = [];
  let batches: GPUUnnestBatch[];
  try {
    batches = collection.data.map((data, batchIndex) => {
      const offsets = getUnnestOffsets(data, fixed ? type.listSize : undefined);
      const length = offsets[offsets.length - 1];
      const first = fixed ? 0 : (data.valueOffsets?.[0] ?? 0);
      const entries = data.children[0]?.slice(first, length);
      if (!entries || entries.length !== length)
        throw new Error('Arrow GPU UNNEST collection offsets exceed its child data');
      const children = isMap ? entries.children : [entries];
      const entryValidity = isMap ? makeUnnestValidity(entries) : undefined;
      if (children.length !== fields.length)
        throw new Error('Arrow GPU UNNEST child schema mismatch');
      return {
        offsets,
        validity: makeUnnestValidity(data),
        children: children.map((child, childIndex): GPUUnnestChild => {
          if (child.length !== length) throw new Error('Arrow GPU UNNEST child length mismatch');
          const values = length
            ? getArrowDataBufferSource(child as Data<Float32 | Int32 | Uint32>)
            : new Uint32Array(1);
          const buffer = graph.device.createBuffer({
            id: `arrow-unnest-${batchIndex}-child-${childIndex}`,
            usage: Buffer.STORAGE,
            data: values
          });
          let gpuData: GPUData<GPUAnalyticsScalarFormat>;
          try {
            gpuData = new GPUData({
              buffer,
              format: fields[childIndex].format,
              length,
              ownsBuffer: true
            });
          } catch (error) {
            buffer.destroy();
            throw error;
          }
          uploaded.push(gpuData);
          const validity = makeUnnestValidity(child);
          if (validity && entryValidity) {
            for (let row = 0; row < length; row++) validity[row] &= entryValidity[row];
          }
          return {data: gpuData, validity: validity ?? entryValidity};
        })
      };
    });
  } catch (error) {
    for (const data of uploaded) data.destroy();
    throw error;
  }
  return compileGPUDataFrameUnnest(graph, fields, batches, options);
}

/** Restricts the first expansion path to exact, packed 32-bit Arrow scalar layouts. */
function getUnnestFormat(type: DataType): GPUAnalyticsScalarFormat {
  if (DataType.isInt(type) && type.bitWidth === 32) return type.isSigned ? 'sint32' : 'uint32';
  if (DataType.isFloat(type) && type.precision === Precision.SINGLE) return 'float32';
  throw new Error('Arrow GPU UNNEST requires Int32, Uint32, or Float32 child fields');
}

/** Normalizes a sliced Arrow list's offsets without expanding parent rows on the CPU. */
function getUnnestOffsets(data: Data, width: number | undefined): Uint32Array {
  const offsets = new Uint32Array(data.length + 1);
  if (width !== undefined) {
    if (data.length * width > 0xffffffff)
      throw new Error('Arrow GPU UNNEST offsets must fit uint32');
    for (let row = 1; row <= data.length; row++) offsets[row] = row * width;
    return offsets;
  }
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
