import {expect, it} from 'vitest';
// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUReduction, type GPUReductionMask} from '../../src/gpu-core/gpu-reduction';
import {
  GPUGraphBufferHandle,
  GPUGraphDataView,
  GPUGraphVectorView
} from '../../src/gpu-core/gpu-command-graph';

type ScalarFormat = 'float32' | 'sint32' | 'uint32';

it('GPUReduction accepts packed, source-aligned optional selection masks', () => {
  const input = createView('input', 'float32', 4);
  const output = createView('output', 'float32', 2);
  const mask: GPUReductionMask = createView('mask', 'uint32', 4, {byteOffset: 4});
  const reduction = new GPUReduction({input, output, mask, operation: 'extent'});

  expect(reduction.mask, 'retains the caller-owned public selection mask').toBe(mask);
  expect(mask.byteOffset, 'accepts packed uint32-aligned nonzero view offsets').toBe(4);
});

it('GPUReduction rejects invalid selection mask formats, layouts, lengths, and aliases', () => {
  const input = createView('input', 'uint32', 4);
  const output = createView('output', 'uint32', 1);
  const shortMask = createView('short-mask', 'uint32', 3);
  const floatMask = createView('float-mask', 'float32', 4);
  const stridedMask = createView('strided-mask', 'uint32', 4, {byteStride: 8});
  const unalignedMask = createView('unaligned-mask', 'uint32', 4, {byteOffset: 2});

  expect(
    () => new GPUReduction({input, output, mask: shortMask, operation: 'sum'}),
    'scalar masks require one selection row per input value'
  ).toThrow(/input and mask lengths must match/);
  expect(
    () => new GPUReduction({input, output, mask: floatMask as never, operation: 'sum'}),
    'floating-point views cannot be consumed as selection flags'
  ).toThrow(/packed, uint32-aligned uint32/);
  expect(
    () => new GPUReduction({input, output, mask: stridedMask, operation: 'sum'}),
    'interleaved selections cannot be consumed by packed shaders'
  ).toThrow(/packed, uint32-aligned uint32/);
  expect(
    () => new GPUReduction({input, output, mask: unalignedMask, operation: 'sum'}),
    'selection views must begin at a uint32-aligned byte offset'
  ).toThrow(/packed, uint32-aligned uint32/);
  expect(
    () => new GPUReduction({input, output, mask: output, operation: 'sum'}),
    'selection flags cannot alias the caller-owned output'
  ).toThrow(/mask and output must use separate buffers/);
});

it('GPUReduction accepts equal logical lengths across different mask partitions', () => {
  const input = createVector('input', 'float32', [2, 0, 3]);
  const output = createView('output', 'float32', 1);
  for (const mask of [
    createVector('mask', 'uint32', [1, 0, 4]),
    createVector('mask', 'uint32', [2, 3]),
    createView('mask', 'uint32', 5)
  ]) {
    expect(new GPUReduction({input, output, mask, operation: 'min'}).mask).toBe(mask);
  }
});

function createView<T extends ScalarFormat>(
  id: string,
  format: T,
  length: number,
  props: {byteOffset?: number; byteStride?: number} = {}
): GPUGraphDataView<T> {
  const byteOffset = props.byteOffset ?? 0;
  const byteStride = props.byteStride ?? Uint32Array.BYTES_PER_ELEMENT;
  const buffer = new GPUGraphBufferHandle(
    {id: 'reduction-mask-validation'},
    {
      id,
      byteLength: Math.max(byteOffset + Math.max(length, 1) * byteStride, 4),
      usage: 0
    },
    false
  );
  return new GPUGraphDataView(buffer, {
    format,
    length,
    byteOffset,
    byteStride,
    rowByteLength: Uint32Array.BYTES_PER_ELEMENT
  });
}

function createVector<T extends ScalarFormat>(
  id: string,
  format: T,
  chunkLengths: readonly number[]
): GPUGraphVectorView<T> {
  const data = chunkLengths.map((length, index) => createView(`${id}-${index}`, format, length));
  const length = chunkLengths.reduce((total, chunkLength) => total + chunkLength, 0);
  return new GPUGraphVectorView({
    id,
    name: id,
    format,
    length,
    valueLength: length,
    stride: 1,
    byteStride: Uint32Array.BYTES_PER_ELEMENT,
    rowByteLength: Uint32Array.BYTES_PER_ELEMENT,
    data
  });
}
