// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {TextureFormat} from '@luma.gl/core/api';
import type {FixedSizeList} from '@luma.gl/graph/gpu-data';
import type {
  GPUGraphTextureAllocationDescriptor,
  GPUGraphTextureDimension,
  GPUGraphTextureViewProps
} from './gpu-command-graph';

/** Scalar/vector formats portable across current Jarnevon execution backends. */
export type GPUGraphScalarFormat = 'float32' | 'uint32' | 'sint32';
/**
 * Physical formats supported by semantic graph vectors, including packed and fixed-size list
 * rows.
 */
export type GPUGraphVectorFormat =
  | GPUGraphScalarFormat
  | `${GPUGraphScalarFormat}x${2 | 3 | 4}`
  | FixedSizeList<'float32'>;

/** Classifies a logical value as an invocation input, persistent state, or graph-produced value. */
export type GPUGraphValueRole = 'input' | 'state' | 'value';
/** Kind and format constraint for one logical scalar declaration or result. */
export type GPUGraphScalarDescriptor<T extends GPUGraphScalarFormat = GPUGraphScalarFormat> =
  Readonly<{
    /** Discriminator for one logical scalar value. */
    type: 'scalar';
    /** Scalar storage and shader value format. */
    format: T;
  }>;
/** Logical vector format and optional row count and chunk layout constraints. */
export type GPUGraphVectorDescriptor<T extends GPUGraphVectorFormat = GPUGraphVectorFormat> =
  Readonly<{
    /** Discriminator for a logical vector, possibly spread across several GPU chunks. */
    type: 'vector';
    /** Physical format of each vector row. */
    format: T;
    /** Required row count when known. Omit it when the execution binding supplies the shape. */
    length?: number;
    /** Optional ordered row counts for the vector's chunks. They partition the logical length. */
    chunkLengths?: readonly number[];
  }>;
/** Explicit texture dimensions or dimensions derived from another logical texture. */
export type GPUGraphTextureExtent =
  | Readonly<{
      /** Number of texels along the base mip's X axis. */
      width: number;
      /** Number of texels along the base mip's Y axis. */
      height: number;
      /** Number of depth slices or array layers, as determined by the texture dimension. */
      depth?: number;
    }>
  | Readonly<{
      /** Logical texture ID whose resolved extent supplies the dimensions. */
      like: string;
      /** Optional X and Y scale factors applied to the reference texture's dimensions. */
      scale?: readonly [number, number];
    }>;
/** Logical texture format and optional dimension, extent, mip, and sample constraints. */
export type GPUGraphTextureDescriptor<Format extends TextureFormat = TextureFormat> = Readonly<{
  /** Discriminator for a logical texture value. */
  type: 'texture';
  /** Texture texel format required by its consumers. */
  format: Format;
  /** Logical view dimension such as `2d` or `2d-array`, when constrained. */
  dimension?: GPUGraphTextureDimension;
  /** Explicit dimensions or a size relative to another texture. */
  extent?: GPUGraphTextureExtent;
  /** Required number of mip levels when constrained. */
  mipLevels?: number;
  /** Required samples per texel when constrained. */
  samples?: number;
}>;
/** Discriminated descriptor for a logical scalar, vector, or texture. */
export type GPUGraphValueDescriptor =
  | GPUGraphScalarDescriptor
  | GPUGraphVectorDescriptor
  | GPUGraphTextureDescriptor;

/** Kind and format alone are used to check selected results. @internal */
export type FormatOnly<Descriptor extends GPUGraphValueDescriptor> = Pick<
  Descriptor,
  'type' | 'format'
> & {readonly [Key in Exclude<keyof Descriptor, 'type' | 'format'>]?: never};

/** Captures a texture format and optional extent constraints in an immutable descriptor. */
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

/** Captures a vector format and optional row count and chunk topology. */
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
  /** Creates a texture descriptor for logical output declarations and constraints. */
  texture,
  /** Creates a scalar descriptor for the requested numeric format. */
  scalar<T extends GPUGraphScalarFormat>(format: T): GPUGraphScalarDescriptor<T> {
    return Object.freeze({type: 'scalar', format});
  },
  /** Creates a vector descriptor for logical output declarations and constraints. */
  vector
};

/** Backend-independent scalar state owned by a GPUGraph. */
export class GPUGraphScalar<T extends GPUGraphScalarFormat = GPUGraphScalarFormat> {
  /** Logical scalar ID used by operation bindings and result selection. */
  readonly id: string;
  /** Numeric format the compiler uses for the scalar's storage and shader access. */
  readonly format: T;
  /** Declares a scalar with a logical ID, numeric format, and optional value role. */
  constructor(
    id: string,
    format: T,
    /** Optional input, mutable state, or intermediate value role. */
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
  /** Logical vector ID used by operation bindings and result selection. */
  readonly id: string;
  /** Memory layout of one vector row. */
  readonly format: T;
  /** Optional fixed-length constraint; undefined means execution-sized. */
  readonly length?: number;
  /**
   * Whether concrete storage belongs to the caller. Defaults to false for graph-managed
   * storage.
   */
  readonly external: boolean;
  /** Optional input, mutable state, or intermediate value role in a reusable program. */
  readonly role?: GPUGraphValueRole;
  /** Optional physical partition lengths; omitted external topology is supplied by its binding. */
  readonly chunkLengths?: readonly number[];
  /** Declares a vector's logical ID, row format, and any fixed length or chunk constraints. */
  constructor(props: {
    /** Logical vector ID used by bindings and result selection. */
    id: string;
    /** Physical format of one vector row. */
    format: T;
    /** Optional non-negative row count. Omit it when the execution binding supplies the length. */
    length?: number;
    /** Whether the caller supplies concrete storage. Defaults to false. */
    external?: boolean;
    /** Optional ordered per-chunk row counts. They partition the total length when specified. */
    chunkLengths?: readonly number[];
    /** Optional input, mutable state, or intermediate value role. */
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
  /** Logical texture ID used by bindings, texture shapes, and result selection. */
  readonly id: string;
  /** Texel storage format of the texture. */
  readonly format: Format;
  /** Fixed base-mip width in texels, when declared directly. */
  readonly width?: number;
  /** Fixed base-mip height in texels, when declared directly. */
  readonly height?: number;
  /** Optional input, mutable state, or intermediate value role in a reusable program. */
  readonly role?: GPUGraphValueRole;
  /** Optional immutable descriptor that can express a derived extent. */
  readonly descriptor?: GPUGraphTextureDescriptor<Format>;
  /** Texture usage flags requested for the resource. */
  readonly usage: number;
  /** Texture dimension constraint used during allocation and binding validation. */
  readonly dimension?: GPUGraphTextureDimension;
  /** Fixed depth or array-layer count, when declared directly. */
  readonly depth?: number;
  /** Number of mip levels requested for the texture. */
  readonly mipLevels?: number;
  /** Samples per texel requested for the texture. */
  readonly samples?: number;
  /** Caller-owned storage, optionally bound at compilation or supplied when encoding. */
  readonly external: boolean;

  /** Declares a logical texture. The graph compiler resolves and validates its physical storage. */
  constructor(
    props: Omit<GPUGraphTextureProps<Format>, 'width' | 'height'> & {
      /** Logical texture ID in the enclosing graph. */
      id: string;
      /** Optional fixed base-mip width in texels. */
      width?: number;
      /** Optional fixed base-mip height in texels. */
      height?: number;
      /** Optional input, mutable state, or intermediate value role. */
      role?: GPUGraphValueRole;
      /**
       * Optional logical descriptor such as a texture with a size relative to another graph
       * texture.
       */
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
> & {
  /**
   * Whether the application supplies the texture storage. Defaults to graph-managed
   * allocation.
   */
  external?: boolean;
};

/** A subresource selection, never an allocation or an independently owned texture. */
export class GPUGraphTextureViewRef<Format extends TextureFormat = TextureFormat> {
  /** Logical texture selected by this reference. The view shares its storage. */
  readonly texture: GPUGraphTexture<Format>;
  /** Immutable subresource selection applied when resolving the logical view. */
  readonly props: Readonly<GPUGraphTextureViewProps>;

  /** Selects an immutable range of subresources from a logical texture. */
  constructor(texture: GPUGraphTexture<Format>, props: GPUGraphTextureViewProps = {}) {
    this.texture = texture;
    this.props = Object.freeze({...props});
  }
}
