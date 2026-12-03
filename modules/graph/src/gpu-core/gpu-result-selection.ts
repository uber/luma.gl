// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  compiledOperationContracts,
  type GPUGraphOperationContracts
} from './gpu-graph-declarations';
import {assert} from '@luma.gl/core/api';
import type {CPUVector, GPUVector} from '../gpu-data';
import {
  GPUGraphScalar,
  GPUGraphTexture,
  type GPUGraphVector,
  type FormatOnly,
  type GPUGraphTextureDescriptor,
  type GPUGraphScalarDescriptor,
  type GPUGraphVectorDescriptor,
  type GPUGraphVectorFormat
} from './gpu-graph-value';
import type {GPUGraphTextureBinding, GPUGraphOutputs} from './gpu-texture-plan';
import type {GPUGraphOperationLowering} from './gpu-graph-lowering';

/** Expected logical kind and storage format of each selected output. */
export type GPUGraphResultSelection = Readonly<
  Record<
    string,
    | GPUGraphScalarDescriptor
    | FormatOnly<GPUGraphVectorDescriptor>
    | FormatOnly<GPUGraphTextureDescriptor>
  >
>;
/** Requested residency of a materialized numeric output. */
type Location = 'cpu' | 'gpu';
/** A CPU or GPU vector with the expected row format. */
type NumericResult<Format extends GPUGraphVectorFormat, Residency> = Residency extends 'cpu'
  ? CPUVector<Format>
  : GPUVector<Format>;
/** Runtime handle for one logical value. */
type Result<Descriptor, Residency> = Descriptor extends {type: 'texture'}
  ? GPUGraphTextureBinding
  : Descriptor extends {format: infer Format extends GPUGraphVectorFormat}
    ? NumericResult<Format, Residency>
    : never;
/** Result handles inferred from checked outputs and their requested residency. */
export type GPUGraphSelectedResults<Selection extends GPUGraphResultSelection, Locations = {}> = {
  -readonly [Name in keyof Selection]: Result<
    Selection[Name],
    Name extends keyof Locations ? Locations[Name] : 'gpu'
  >;
};
/** Names, checked expectations, or implicit terminal outputs. */
export type OutputSelection = GPUGraphResultSelection | readonly string[] | undefined;
/** A tuple slot must designate one concrete key to promise that key in the result. */
type IsSingleOutputName<Name extends string, AllNames extends string = Name> = Name extends unknown
  ? [AllNames] extends [Name]
    ? {} extends Record<Name, unknown>
      ? false
      : true
    : false
  : never;

/** Dynamic arrays and tuples with a dynamic slot can select different keys on each call. */
type HasFixedOutputNames<Names extends readonly string[]> = number extends Names['length']
  ? false
  : {[Index in keyof Names]: IsSingleOutputName<Names[Index] & string>}[number] extends true
    ? true
    : false;

/** Infer descriptor handles or narrow an unchecked output map to the selected literal names. */
export type SelectedOutputs<
  Outputs extends GPUGraphOutputs,
  Selection,
  Locations
> = Selection extends GPUGraphResultSelection
  ? GPUGraphSelectedResults<Selection, Locations>
  : Selection extends readonly string[]
    ? HasFixedOutputNames<Selection> extends true
      ? Pick<Outputs, Selection[number]>
      : Outputs
    : Outputs;

/** Select escaping values, their residency, and optional operation lowerings. */
export type GPUGraphCompileOptions<
  Selection extends OutputSelection = OutputSelection,
  Locations extends Readonly<Record<string, Location>> = Readonly<Record<string, Location>>
> = {
  /** Resolved operation contracts carried between compiler phases. @internal */
  [compiledOperationContracts]?: GPUGraphOperationContracts;
  /** Additional backend lowerers registered for custom operation discriminators. */
  lowerings?: readonly GPUGraphOperationLowering[];
  /** Names or checked value descriptors selecting results exposed to callers. */
  outputs?: Selection;
  /** Requested CPU or GPU residency for selected results. Textures are GPU resident. */
  outputLocations?: Locations & {
    [Name in keyof Locations]: Selection extends GPUGraphResultSelection
      ? Name extends keyof Selection
        ? Selection[Name] extends {type: 'texture'}
          ? 'gpu'
          : Location
        : never
      : Location;
  };
};

/** Validate checked descriptors against the resolved program and return ordered output names. */
export function selectGraphOutputs(
  selection: readonly string[] | GPUGraphResultSelection | undefined,
  declarations: ReadonlyMap<string, GPUGraphScalar | GPUGraphVector | GPUGraphTexture>,
  locations: Readonly<Record<string, Location>> = {}
): readonly string[] | undefined {
  if (!selection || Array.isArray(selection)) return selection as readonly string[] | undefined;
  for (const name of Object.keys(locations)) {
    // Each requested residency must belong to a selected result.
    assert(Object.hasOwn(selection, name), name);
  }
  for (const [name, descriptor] of Object.entries(selection as GPUGraphResultSelection)) {
    const declaration = declarations.get(name);
    // Output expectations describe the kind and format of an existing declaration.
    assert(declaration, name);
    assert(
      Object.keys(descriptor).every(key => key === 'type' || key === 'format'),
      name
    );
    const kind =
      declaration instanceof GPUGraphTexture
        ? 'texture'
        : declaration instanceof GPUGraphScalar
          ? 'scalar'
          : 'vector';
    // Validate the caller's expected handle before compiling any backend resources.
    assert(descriptor.type === kind && descriptor.format === declaration.format, name);
    // CPU readback is supported only for numeric outputs.
    assert(kind !== 'texture' || locations[name] !== 'cpu', name);
  }
  return Object.keys(selection);
}
