// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type VertexFormat} from '@luma.gl/core/api';
import {
  getGPUVectorFormatInfo,
  isValueListGPUVectorFormat,
  isVertexListGPUVectorFormat,
  type GPUVectorFormat
} from '@luma.gl/graph/gpu-data';
import {GPUCommandGraph, GPUGraphVectorView, type GPUGraphDataView} from './gpu-command-graph';

const UINT32_BYTE_LENGTH = Uint32Array.BYTES_PER_ELEMENT;
const STORAGE_BINDING_ALIGNMENT = 256;

/** Aligned buffer range that can be bound for a logical graph data view. */
export type GPUGraphDataViewBinding = {
  /** Physical buffer serving the aligned shader binding range. */
  buffer: Buffer;
  /** Aligned byte offset of the binding in the buffer. */
  offset: number;
  /** Size of the shader-visible range in bytes. */
  size: number;
};

/** Aligned byte range occupied by a logical graph data view's storage binding. @internal */
export type GPUGraphDataViewBindingRange = {
  /** Aligned starting byte of the binding in the physical buffer. */
  offset: number;
  /** Extent in bytes of the aligned shader-visible range. */
  size: number;
};

/** Packed 32-bit scalar formats supported by graph-native analysis primitives. @internal */
export type GPUScalarFormat = 'uint32' | 'sint32' | 'float32';

/**
 * Validates that a view has one of the requested formats and a packed, uint32-aligned layout.
 *
 * Packed primitive shaders index storage buffers in 32-bit components, so they cannot consume
 * interleaved rows or arbitrary byte offsets.
 *
 * @internal
 */
export function validatePackedView<T extends GPUVectorFormat>(
  view: GPUGraphDataView,
  formats: readonly T[],
  name: string
): asserts view is GPUGraphDataView<T> {
  const formatInfo = getGPUVectorFormatInfo(view.format);
  if (
    !formats.includes(view.format as T) ||
    view.byteStride !== formatInfo.byteLength ||
    view.rowByteLength !== formatInfo.byteLength ||
    view.byteOffset % UINT32_BYTE_LENGTH !== 0
  ) {
    throw new Error(`${name} must be packed, uint32-aligned ${formats.join(' or ')} GPU data`);
  }
}

/** Validates a packed `uint32` view used for flags, counts, or indices. @internal */
export function validatePackedUint32View(view: GPUGraphDataView, name: string): void {
  validatePackedView(view, ['uint32'], name);
}

/**
 * Returns the aligned storage-buffer binding that contains a logical data view.
 *
 * WebGPU storage bindings begin at 256-byte-aligned offsets. Generated shaders add the component
 * offset from {@link getViewElementOffset} to reach the view's actual first row.
 */
export function getViewBinding(
  view: GPUGraphDataView,
  getBuffer: (view: GPUGraphDataView) => Buffer
): GPUGraphDataViewBinding {
  const range = getViewBindingRange(view);
  const binding = {
    buffer: getBuffer(view),
    ...range
  };
  if (binding.offset + binding.size > view.buffer.byteLength) {
    throw new Error('GPUGraphDataView storage binding exceeds its logical buffer');
  }
  return binding;
}

/** Returns the aligned byte range made available to a logical data view binding. @internal */
export function getViewBindingRange(
  view: Pick<GPUGraphDataView, 'byteOffset' | 'byteStride' | 'rowByteLength' | 'length'>
): GPUGraphDataViewBindingRange {
  const alignedByteOffset =
    Math.floor(view.byteOffset / STORAGE_BINDING_ALIGNMENT) * STORAGE_BINDING_ALIGNMENT;
  const prefixByteLength = view.byteOffset - alignedByteOffset;
  const viewByteLength =
    view.length === 0
      ? view.rowByteLength
      : (view.length - 1) * view.byteStride + view.rowByteLength;
  return {
    offset: alignedByteOffset,
    size: prefixByteLength + Math.max(viewByteLength, view.rowByteLength)
  };
}

/** Returns the view offset in 32-bit components from its aligned storage binding. */
export function getViewElementOffset(view: Pick<GPUGraphDataView, 'byteOffset'>): number {
  if (view.byteOffset % UINT32_BYTE_LENGTH !== 0) {
    throw new Error('GPUGraphDataView storage binding must be uint32-aligned');
  }
  return (view.byteOffset % STORAGE_BINDING_ALIGNMENT) / UINT32_BYTE_LENGTH;
}

/** Returns whether two logical views touch any of the same bytes. @internal */
export function doGraphDataViewsOverlap(
  first: GPUGraphDataView,
  second: GPUGraphDataView
): boolean {
  if (first.buffer !== second.buffer || first.length === 0 || second.length === 0) {
    return false;
  }
  const firstEnd = first.byteOffset + (first.length - 1) * first.byteStride + first.rowByteLength;
  const secondEnd =
    second.byteOffset + (second.length - 1) * second.byteStride + second.rowByteLength;
  return first.byteOffset < secondEnd && second.byteOffset < firstEnd;
}

/** Creates a packed, fixed-width graph-owned transient buffer and a typed view spanning it. */
export function createTransientView<T extends GPUVectorFormat, Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  format: T,
  length: number,
  usage: number = Buffer.STORAGE
): GPUGraphDataView<T> {
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new Error('Transient GPUGraphDataView length must be a non-negative safe integer');
  }
  if ((usage & Buffer.STORAGE) === 0) {
    throw new Error('Transient GPUGraphDataView usage must include Buffer.STORAGE');
  }
  if (isVertexListGPUVectorFormat(format) || isValueListGPUVectorFormat(format)) {
    throw new Error('Transient GPUGraphDataView requires a fixed-width GPUVector format');
  }
  const formatInfo = getGPUVectorFormatInfo(format);
  const buffer = graph.createTransientBuffer({
    id,
    byteLength: Math.max(length, 1) * formatInfo.byteLength,
    usage
  });
  return graph.createDataView(buffer, {format, length});
}

/** Creates graph-owned scratch storage with the same chunk topology as a vector. @internal */
export function createTransientVectorView<T extends VertexFormat, Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  template: GPUGraphVectorView<T>
): GPUGraphVectorView<T> {
  let emptyChunk: GPUGraphDataView<T> | undefined;
  const data = template.data.map((chunk, chunkIndex) => {
    if (chunk.length === 0) {
      emptyChunk ??= createTransientView(graph, `${id}-empty`, template.format, 0);
      return emptyChunk;
    }
    return createTransientView(graph, `${id}-chunk-${chunkIndex}`, template.format, chunk.length);
  });
  return new GPUGraphVectorView({
    id,
    name: id,
    format: template.format,
    length: template.length,
    valueLength: template.valueLength,
    stride: template.stride,
    byteStride: template.byteStride,
    rowByteLength: template.rowByteLength,
    data
  });
}

/** Borrows a fixed-width row prefix without allocating or combining chunks. @internal */
export function getGraphDataPrefix<
  Parameters,
  T extends Exclude<GPUVectorFormat, `vertex-list<${string}>` | `value-list<${string}>`>
>(
  graph: GPUCommandGraph<Parameters>,
  input: GPUGraphDataView<T> | GPUGraphVectorView<T>,
  length: number
): GPUGraphDataView<T> | GPUGraphVectorView<T> {
  if (!Number.isSafeInteger(length) || length < 0 || length > input.length) {
    throw new Error('Graph prefix must fit within the input');
  }
  if (length === input.length) return input;
  const chunks = input instanceof GPUGraphVectorView ? input.data : [input];
  let remaining = length;
  const data: GPUGraphDataView<T>[] = [];
  for (const chunk of chunks) {
    const chunkLength = Math.min(remaining, chunk.length);
    data.push(
      chunkLength === chunk.length
        ? chunk
        : graph.createDataView(chunk.buffer, {
            format: chunk.format,
            length: chunkLength,
            byteOffset: chunk.byteOffset,
            byteStride: chunk.byteStride,
            rowByteLength: chunk.rowByteLength
          })
    );
    remaining -= chunkLength;
    if (remaining === 0) break;
  }
  return input instanceof GPUGraphVectorView
    ? new GPUGraphVectorView({
        ...input,
        length,
        valueLength: length * (getGPUVectorFormatInfo(input.format).listSize ?? 1),
        data
      })
    : data[0];
}

/** Validates that two vectors have identical ordered chunk lengths. @internal */
export function validateMatchingVectorTopology(
  first: GPUGraphVectorView,
  second: GPUGraphVectorView,
  name: string
): void {
  if (
    first.length !== second.length ||
    first.data.length !== second.data.length ||
    first.data.some((chunk, chunkIndex) => chunk.length !== second.data[chunkIndex].length)
  ) {
    throw new Error(`${name} must preserve the same chunk topology`);
  }
}

/** One packed uint32 flag per source row, in source order and with matching chunk boundaries. */
export type GPURowSelectionMask = GPUGraphDataView<'uint32'> | GPUGraphVectorView<'uint32'>;
