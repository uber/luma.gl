// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {TextureFormat} from '@luma.gl/core';
import type {FixedSizeList} from '@luma.gl/graph/gpu-data';
import type {
  GPUGraphTextureAllocationDescriptor,
  GPUGraphTextureDimension,
  GPUGraphTextureViewProps
} from './gpu-command-graph';

/** Scalar/vector formats portable across current Jarnevon execution backends. */
export type GPUGraphScalarFormat = 'float32' | 'uint32' | 'sint32';
export type GPUGraphVectorFormat =
  | GPUGraphScalarFormat
  | `${GPUGraphScalarFormat}x${2 | 3 | 4}`
  | FixedSizeList<'float32'>;

export type GPUGraphValueRole = 'input' | 'state' | 'value';
export type GPUGraphScalarDescriptor<T extends GPUGraphScalarFormat = GPUGraphScalarFormat> =
  Readonly<{
    type: 'scalar';
    format: T;
  }>;
export type GPUGraphVectorDescriptor<T extends GPUGraphVectorFormat = GPUGraphVectorFormat> =
  Readonly<{
    type: 'vector';
    format: T;
    length?: number;
    chunkLengths?: readonly number[];
  }>;
export type GPUGraphTextureExtent =
  | Readonly<{width: number; height: number; depth?: number}>
  | Readonly<{like: string; scale?: readonly [number, number]}>;
export type GPUGraphTextureDescriptor<Format extends TextureFormat = TextureFormat> = Readonly<{
  type: 'texture';
  format: Format;
  dimension?: GPUGraphTextureDimension;
  extent?: GPUGraphTextureExtent;
  mipLevels?: number;
  samples?: number;
}>;
export type GPUGraphValueDescriptor =
  | GPUGraphScalarDescriptor
  | GPUGraphVectorDescriptor
  | GPUGraphTextureDescriptor;

/** Kind and format alone are used to check selected results. @internal */
export type FormatOnly<Descriptor extends GPUGraphValueDescriptor> = Pick<
  Descriptor,
  'type' | 'format'
> & {readonly [Key in Exclude<keyof Descriptor, 'type' | 'format'>]?: never};

function texture<Format extends TextureFormat>(
  props: Omit<FormatOnly<GPUGraphTextureDescriptor<Format>>, 'type'>
): FormatOnly<GPUGraphTextureDescriptor<Format>>;
function texture<Format extends TextureFormat>(
  props: Omit<GPUGraphTextureDescriptor<Format>, 'type'>
): GPUGraphTextureDescriptor<Format>;
function texture<Format extends TextureFormat>(
  props: Omit<GPUGraphTextureDescriptor<Format>, 'type'>
): GPUGraphTextureDescriptor<Format> {
  return Object.freeze({
    ...props,
    type: 'texture',
    ...(props.extent
      ? {
          extent: Object.freeze({
            ...props.extent,
            ...('scale' in props.extent && props.extent.scale
              ? {scale: Object.freeze([...props.extent.scale]) as readonly [number, number]}
              : {})
          })
        }
      : {})
  });
}

function vector<T extends GPUGraphVectorFormat>(format: T): FormatOnly<GPUGraphVectorDescriptor<T>>;
function vector<T extends GPUGraphVectorFormat>(
  format: T,
  shape: Pick<GPUGraphVectorDescriptor<T>, 'length' | 'chunkLengths'> | undefined
): GPUGraphVectorDescriptor<T>;
function vector<T extends GPUGraphVectorFormat>(
  format: T,
  shape: {length?: number; chunkLengths?: readonly number[]} = {}
): GPUGraphVectorDescriptor<T> {
  return Object.freeze({
    type: 'vector',
    format,
    ...shape,
    ...(shape.chunkLengths ? {chunkLengths: Object.freeze([...shape.chunkLengths])} : {})
  });
}

/** Immutable descriptors used inside operation contracts and declaration snapshots. @internal */
export const valueDescriptors = {
  texture,
  scalar<T extends GPUGraphScalarFormat>(format: T): GPUGraphScalarDescriptor<T> {
    return Object.freeze({type: 'scalar', format});
  },
  vector
};

/** Backend-independent scalar state owned by a GPUGraph. */
export class GPUGraphScalar<T extends GPUGraphScalarFormat = GPUGraphScalarFormat> {
  readonly id: string;
  readonly format: T;
  constructor(
    id: string,
    format: T,
    readonly role?: GPUGraphValueRole
  ) {
    if (!id) throw new Error('GPUGraphScalar id is required');
    this.id = id;
    this.format = format;
  }
}

/**
 * Backend-independent dense one-dimensional value array.
 *
 * A vector describes logical shape/type only. It is not a WebGPU Buffer or GPUGraphDataView. Backend
 * compilers decide allocation, packing and binding. `external` vectors represent program I/O whose
 * concrete storage is supplied to the legacy compiler; transient vectors are compiler-owned scratch/state.
 * Reusable programs bind storage at execution. An omitted length is resolved from those bindings.
 */
export class GPUGraphVector<T extends GPUGraphVectorFormat = GPUGraphVectorFormat> {
  readonly id: string;
  readonly format: T;
  /** Optional fixed-length constraint; undefined means execution-sized. */
  readonly length?: number;
  readonly external: boolean;
  readonly role?: GPUGraphValueRole;
  /** Optional physical partition lengths; omitted external topology is supplied by its binding. */
  readonly chunkLengths?: readonly number[];
  constructor(props: {
    id: string;
    format: T;
    length?: number;
    external?: boolean;
    chunkLengths?: readonly number[];
    role?: GPUGraphValueRole;
  }) {
    if (!props.id) throw new Error('GPUGraphVector id is required');
    if (props.length !== undefined && (!Number.isSafeInteger(props.length) || props.length < 0)) {
      throw new Error(`${props.id} vector length must be a non-negative safe integer`);
    }
    this.id = props.id;
    this.format = props.format;
    this.length = props.length;
    this.external = props.external ?? false;
    this.role = props.role;
    if (props.chunkLengths) {
      if (
        props.chunkLengths.some(length => !Number.isSafeInteger(length) || length < 0) ||
        (props.length !== undefined &&
          props.chunkLengths.reduce((sum, length) => sum + length, 0) !== props.length)
      ) {
        throw new Error(`${props.id} chunk lengths must partition its logical length`);
      }
      this.chunkLengths = Object.freeze([...props.chunkLengths]);
    }
  }
}

/** Logical texture storage. Allocation and device validation belong to the graph compiler. */
export class GPUGraphTexture<Format extends TextureFormat = TextureFormat> {
  readonly id: string;
  readonly format: Format;
  readonly width?: number;
  readonly height?: number;
  readonly role?: GPUGraphValueRole;
  readonly descriptor?: GPUGraphTextureDescriptor<Format>;
  readonly usage: number;
  readonly dimension?: GPUGraphTextureDimension;
  readonly depth?: number;
  readonly mipLevels?: number;
  readonly samples?: number;
  /** Caller-owned storage, optionally bound at compilation or supplied when encoding. */
  readonly external: boolean;

  constructor(
    props: Omit<GPUGraphTextureProps<Format>, 'width' | 'height'> & {
      id: string;
      width?: number;
      height?: number;
      role?: GPUGraphValueRole;
      descriptor?: GPUGraphTextureDescriptor<Format>;
    }
  ) {
    this.role = props.role;
    this.descriptor = props.descriptor ? valueDescriptors.texture(props.descriptor) : undefined;
    this.id = props.id;
    this.format = props.format;
    this.width = props.width;
    this.height = props.height;
    this.usage = props.usage;
    this.dimension = props.dimension;
    this.depth = props.depth;
    this.mipLevels = props.mipLevels;
    this.samples = props.samples;
    this.external = props.external ?? false;
  }
}

/** Uses the same descriptor vocabulary as GPUCommandGraph; defaults are applied during lowering. */
export type GPUGraphTextureProps<Format extends TextureFormat = TextureFormat> = Omit<
  GPUGraphTextureAllocationDescriptor<Format>,
  'id'
> & {external?: boolean};

/** A subresource selection, never an allocation or an independently owned texture. */
export class GPUGraphTextureViewRef<Format extends TextureFormat = TextureFormat> {
  readonly texture: GPUGraphTexture<Format>;
  readonly props: Readonly<GPUGraphTextureViewProps>;

  constructor(texture: GPUGraphTexture<Format>, props: GPUGraphTextureViewProps = {}) {
    this.texture = texture;
    this.props = Object.freeze({...props});
  }
}
