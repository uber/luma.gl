// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {DeviceFeature} from '@luma.gl/core/api';
import type {GPUGraphTextureUsage} from './gpu-command-graph';
import {GPUGraphScalar, GPUGraphVector, GPUGraphTexture} from './gpu-graph-value';
import type {GPUGraphValueDescriptor} from './gpu-graph-value';
import type {GPUGraph} from './gpu-graph';

/** A logical declaration or its name; never a bound buffer or command-graph view. */
export type GPUGraphOperationValueReference =
  | string
  | GPUGraphScalar
  | GPUGraphVector
  | GPUGraphTexture;

/** Output topology is fixed, inherited, or sized from the row count of an input vector. */
export type GPUGraphOperationVectorShape =
  | ({
      /** Source vector reference or ID supplying the base shape and chunk layout. */
      like: string | GPUGraphVector;
    } & (
      | {
          /** Derives a packed, single-chunk output length from the source row count. */
          getLength?: (sourceLength: number) => number;
          /** Only present in the other form of this descriptor. */
          getChunkLength?: never;
        }
      | {
          /** Only present in the other form of this descriptor. */
          getLength?: never;
          /** Derives one output chunk per source chunk. */
          getChunkLength: (sourceChunkLength: number) => number;
        }
    ))
  | {
      /** Fixed output row count. */
      length: number;
      /** Optional fixed row counts per output chunk. Their sum must equal `length`. */
      chunkLengths?: readonly number[];
    };

/** Resolve a derived size once the source length is known. @internal */
function getDerivedGraphVectorLength(
  getLength: (sourceLength: number) => number,
  sourceLength: number
): number {
  const length = getLength(sourceLength);
  if (!Number.isSafeInteger(length) || length < 0)
    throw new Error('Invalid derived operation output length');
  return length;
}

/** Resolve inherited and derived vector chunk lengths for declarations and execution. @internal */
export function getOperationVectorChunkLengths(
  shape: Extract<GPUGraphOperationVectorShape, {like: unknown}>,
  source: {length?: number; chunkLengths?: readonly number[]}
): readonly number[] | undefined {
  if (shape.getLength && source.length !== undefined) {
    return [getDerivedGraphVectorLength(shape.getLength, source.length)];
  }
  const getChunkLength = shape.getChunkLength;
  return getChunkLength
    ? source.chunkLengths?.map(length => getDerivedGraphVectorLength(getChunkLength, length))
    : source.chunkLengths;
}

/** One logical resource access and any texture usage or vector shape needed by that access. */
export type GPUGraphOperationValueUse = {
  /** Logical value reference or ID used in this operation. */
  value: GPUGraphOperationValueReference;
  /**
   * How the operation accesses the value. Read and write accesses drive ordering and
   * validation.
   */
  access: 'read' | 'write' | 'read-write';
  /** Required texture access; drives allocation usage and binding validation. */
  textureUsage?: GPUGraphTextureUsage;
  /** Vector outputs only. Omitted shapes use the output declaration or supplied storage. */
  shape?: GPUGraphOperationVectorShape;
};

/** Logical output descriptors keyed by the value IDs an operation declares. */
export type GPUGraphOperationOutputDeclarations = Readonly<Record<string, GPUGraphValueDescriptor>>;
/** Lookup for earlier declarations when an operation derives output formats or shapes. */
export type GPUGraphOperationContractContext = {
  /** Resolves the declaration of a named logical value while constructing output descriptors. */
  getValue(name: string): GPUGraphValueDescriptor;
};

/** Compiler-facing dependencies and outputs, separate from diagnostic metadata. */
export type GPUGraphOperationContract = {
  /** Logical value reads and writes used by validation, sizing, and dependency planning. */
  values: readonly GPUGraphOperationValueUse[];
  /** Logical results owned by this operation. Types may depend on earlier logical values. */
  outputs?:
    | GPUGraphOperationOutputDeclarations
    | ((context: GPUGraphOperationContractContext) => GPUGraphOperationOutputDeclarations);
  /** Device features the backend must expose before executing this operation. */
  requiredFeatures?: readonly DeviceFeature[];
};

/** @internal */
export function getGPUOperationValueName(value: GPUGraphOperationValueReference): string {
  return typeof value === 'string' ? value : value.id;
}

/** Resolve names and typed references through the same declaration namespace. @internal */
export function resolveGPUOperationValue(
  program: GPUGraph,
  reference: GPUGraphOperationValueReference
): GPUGraphScalar | GPUGraphVector | GPUGraphTexture {
  const name = getGPUOperationValueName(reference);
  const declaration = [...program.scalars, ...program.vectors, ...program.textures].find(
    value => value.id === name
  );
  if (!declaration) throw new Error(`Undeclared operation value ${name}`);
  if (
    typeof reference !== 'string' &&
    (reference.constructor !== declaration.constructor || reference.format !== declaration.format)
  )
    throw new Error(`Incompatible operation reference ${name}`);
  return declaration;
}

/** Compile-time structural checks; bindings and physical hazards remain separate. @internal */
export function validateGPUOperationContract(
  program: GPUGraph,
  contract: GPUGraphOperationContract
): void {
  for (const use of contract.values) {
    const declaration = resolveGPUOperationValue(program, use.value);
    if (declaration instanceof GPUGraphTexture && use.shape && 'like' in use.shape) {
      if (
        use.shape.getLength ||
        use.shape.getChunkLength ||
        !(resolveGPUOperationValue(program, use.shape.like) instanceof GPUGraphTexture)
      )
        throw new Error('Texture shape requires a texture source');
      continue;
    }
    if (!use.shape) continue;
    if (!(declaration instanceof GPUGraphVector) || use.access === 'read')
      throw new Error('Operation shapes require writable vectors');
    if ('like' in use.shape) {
      if (!(resolveGPUOperationValue(program, use.shape.like) instanceof GPUGraphVector))
        throw new Error('Operation shape source must be a vector');
      const sourceName = getGPUOperationValueName(use.shape.like);
      if (
        !contract.values.some(
          input => input.access !== 'write' && getGPUOperationValueName(input.value) === sourceName
        )
      )
        throw new Error('Operation shape source must be a declared read');
    } else {
      const {length, chunkLengths} = use.shape;
      if (
        !Number.isSafeInteger(length) ||
        length < 0 ||
        (chunkLengths &&
          (chunkLengths.some(count => !Number.isSafeInteger(count) || count < 0) ||
            chunkLengths.reduce((total, count) => total + count, 0) !== length))
      )
        throw new Error('Invalid operation output shape');
    }
  }
}
