// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import type {GPUGraphDispatchNode} from '../gpu-core/gpu-declarative-command';
import {assertRasterStorageBindingFits} from './raster-utils';

export type RasterDispatchBinding = GPUGraphDispatchNode['command']['bindings'][number];

export type RasterStorageBinding = {
  name: string;
  view: GPUGraphDataView;
  usage: 'storage-read' | 'storage-write' | 'storage-read-write';
};

/** Build WGSL and its dispatch descriptor from the same ordered storage views. */
export function addRasterDispatch<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  inputs: readonly RasterStorageBinding[],
  makeShader: (locations: ReadonlyMap<string, number>) => string,
  dispatch: readonly [number, number] | GPUGraphDataView<'uint32'>
): void {
  if (inputs.length > graph.device.limits.maxStorageBuffersPerShaderStage) {
    throw new Error(`${id} exceeds the device storage binding count`);
  }
  const locations = new Map<string, number>();
  const bindings = inputs.map(({name, view, usage}, location) => {
    if (view.buffer.graph !== graph) {
      throw new Error(`${id} resources must belong to the target graph`);
    }
    assertRasterStorageBindingFits(graph.device, view, `${id} ${view.buffer.id}`);
    locations.set(name, location);
    return {name, buffer: view, usage};
  });
  const source = makeShader(locations);
  const command: GPUGraphDispatchNode<Parameters>['command'] =
    'buffer' in dispatch
      ? {
          op: 'dispatchIndirect',
          bindings,
          source,
          buffer: dispatch.buffer,
          byteOffset: dispatch.byteOffset
        }
      : {op: 'dispatch', bindings, source, workgroups: [dispatch[0], dispatch[1], 1]};
  graph.add({id, type: 'compute', command});
}
