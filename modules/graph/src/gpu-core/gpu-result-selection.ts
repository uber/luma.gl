// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {CPUVector, GPUVector} from '../gpu-data';
import {
  GPUGraphScalar,
  GPUGraphTexture,
  type GPUGraphVector,
  type GPUGraphValueDescriptor,
  type GPUGraphVectorFormat
} from './gpu-graph-value';
import type {GPUGraphTextureBinding} from './gpu-texture-plan';
import type {GPUOperationLowering} from './gpu-graph-lowering';

/** Expected logical kind and storage format of each selected output. */
export type GPUGraphResultSelection = Readonly<Record<string, GPUGraphValueDescriptor>>;
type Location = 'cpu' | 'gpu';
type NumericResult<Format extends GPUGraphVectorFormat, Residency> = Residency extends 'cpu'
  ? CPUVector<Format>
  : GPUVector<Format>;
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
export type OutputSelection = GPUGraphResultSelection | readonly string[] | undefined;
export type SelectedOutputs<Legacy, Selection, Locations> =
  Selection extends GPUGraphResultSelection
    ? GPUGraphSelectedResults<Selection, Locations>
    : Legacy;

/** Select escaping values, their residency, and optional operation lowerings. */
export type GPUGraphCompileOptions<
  Selection extends OutputSelection = OutputSelection,
  Locations extends Readonly<Record<string, Location>> = Readonly<Record<string, Location>>
> = {
  lowerings?: readonly GPUOperationLowering[];
  outputs?: Selection;
  outputLocations?: Locations & {
    [Name in keyof Locations]: Selection extends GPUGraphResultSelection
      ? Name extends keyof Selection
        ? Location
        : never
      : Location;
  };
};

export function selectGraphOutputs(
  selection: readonly string[] | GPUGraphResultSelection | undefined,
  declarations: ReadonlyMap<string, GPUGraphScalar | GPUGraphVector | GPUGraphTexture>,
  locations: Readonly<Record<string, Location>> = {}
): readonly string[] | undefined {
  if (!selection || Array.isArray(selection)) return selection as readonly string[] | undefined;
  for (const name of Object.keys(locations)) {
    if (!Object.hasOwn(selection, name)) throw new Error(`Unselected output location: ${name}`);
  }
  for (const [name, descriptor] of Object.entries(selection as GPUGraphResultSelection)) {
    const declaration = declarations.get(name);
    if (!declaration) throw new Error(`Undeclared output ${name}`);
    if (Object.keys(descriptor).some(key => key !== 'type' && key !== 'format'))
      throw new Error(`Output ${name}: expectations support only type and format`);
    const kind =
      declaration instanceof GPUGraphTexture
        ? 'texture'
        : declaration instanceof GPUGraphScalar
          ? 'scalar'
          : 'vector';
    if (descriptor.type !== kind || descriptor.format !== declaration.format)
      throw new Error(
        `Output ${name}: expected ${descriptor.type} ${descriptor.format}, produced ${kind} ${declaration.format}`
      );
    if (kind === 'texture' && locations[name] === 'cpu')
      throw new Error(`CPU texture output unsupported: ${name}`);
  }
  return Object.keys(selection);
}
