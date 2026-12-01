// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import {assert, Buffer, type Device} from '@luma.gl/core/api';
import {getGPUVectorFormatInfo, GPUVector} from '@luma.gl/graph/gpu-data';

export function allocateOutput<Format extends 'uint32' | 'float32' | 'float32x2'>(
  device: Device,
  vectors: GPUVector[],
  name: string,
  format: Format,
  length: number
): GPUVector<Format> {
  // Algorithm indices and capacities use uint32 addressing.
  assert(Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff);
  const byteLength = Math.max(length, 1) * getGPUVectorFormatInfo(format).byteLength;
  // Each packed vector must fit one GPU allocation and storage binding.
  assert(
    byteLength <= device.limits.maxBufferSize &&
      byteLength <= device.limits.maxStorageBufferBindingSize
  );
  const buffer = device.createBuffer({
    id: name,
    byteLength,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const vector = new GPUVector({type: 'buffer', name, buffer, format, length, ownsBuffer: true});
  vectors.push(vector);
  return vector;
}
