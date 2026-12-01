// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer, type Device, type BufferProps} from '@luma.gl/core/api';
import {CPUData} from './cpu-data';
import {CPUVector} from './cpu-vector';
import {GPUData} from './gpu-data';
import {getGPUDataBufferProps, PORTABLE_GPU_DATA_USAGE} from './gpu-data-buffer-props';
import {GPUVector} from './gpu-vector';
import {getGPUVectorFormatInfo, type GPUVectorFormat} from './gpu-vector-format';

/** Explicit upload preserving chunk-local list offsets and validity metadata. */
export function makeGPUVectorFromCPUVector<T extends GPUVectorFormat>(
  device: Device,
  vector: CPUVector<T>,
  options: Pick<BufferProps, 'usage' | 'indexType'> = {}
): GPUVector<T> {
  const data: GPUData<T>[] = [];
  try {
    for (const chunk of vector.data) {
      const info = getGPUVectorFormatInfo(vector.format);
      const inferredIndexType =
        info.elementFormat === 'uint32'
          ? 'uint32'
          : info.elementFormat === 'uint16'
            ? 'uint16'
            : undefined;
      // Index usage must match stored elements; raw bytes must never trigger device conversion.
      if ((options.usage ?? 0) & Buffer.INDEX)
        assert(
          inferredIndexType && (!options.indexType || options.indexType === inferredIndexType)
        );
      const defaults =
        options.usage === undefined
          ? getGPUDataBufferProps(device, inferredIndexType)
          : {
              usage: PORTABLE_GPU_DATA_USAGE,
              indexType: undefined
            };
      const count = info.vertexList || info.valueList ? chunk.valueLength : chunk.length;
      const bytes = new Uint8Array(count * info.byteLength);
      for (let index = 0; index < count; index++)
        bytes.set(
          new Uint8Array(
            chunk.buffer,
            chunk.byteOffset + index * chunk.byteStride,
            info.byteLength
          ),
          index * info.byteLength
        );
      data.push(
        new GPUData({
          buffer: device.createBuffer({
            data: bytes.length ? bytes : new Uint8Array(4),
            usage: (defaults.usage ?? 0) | (options.usage ?? 0),
            indexType:
              options.indexType ??
              ((options.usage ?? 0) & Buffer.INDEX ? inferredIndexType : defaults.indexType)
          }),
          format: vector.format,
          length: chunk.length,
          valueLength: chunk.valueLength,
          valueOffsets: chunk.valueOffsets?.slice(),
          nullBitmap: chunk.nullBitmap?.slice(),
          ownsBuffer: true
        })
      );
    }
    return new GPUVector({
      type: 'data',
      name: vector.name,
      format: vector.format,
      data,
      ownsData: true
    });
  } catch (error) {
    for (const chunk of data) chunk.destroy();
    throw error;
  }
}

/** Explicit asynchronous readback preserving physical formats, chunks, lists and parent validity. */
export async function makeCPUVectorFromGPUVector<T extends GPUVectorFormat>(
  vector: GPUVector<T>
): Promise<CPUVector<T>> {
  const data: CPUData<T>[] = [];
  for (const chunk of vector.data) {
    const info = getGPUVectorFormatInfo(vector.format!);
    const count = info.vertexList || info.valueList ? chunk.valueLength : chunk.length;
    const bytes = count
      ? await chunk.buffer.readAsync(
          chunk.byteOffset,
          (count - 1) * chunk.byteStride + info.byteLength
        )
      : new Uint8Array(0);
    data.push(
      new CPUData({
        buffer: bytes,
        format: vector.format!,
        length: chunk.length,
        valueLength: chunk.valueLength,
        byteStride: chunk.byteStride,
        valueOffsets: chunk.valueOffsets?.slice(),
        nullBitmap: chunk.nullBitmap?.slice()
      })
    );
  }
  return new CPUVector({name: vector.name, format: vector.format!, data});
}
