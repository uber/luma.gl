// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Computation} from '@luma.gl/engine/api';
import {type GPUCommandGraph, type GPUGraphBufferHandle} from '@luma.gl/graph/gpu-graph';

/** Record a compute pass. WGSL group zero binds the reads in insertion order, followed by the writes. */
export function addSplatComputePass(
  graph: GPUCommandGraph,
  id: string,
  reads: Record<string, GPUGraphBufferHandle>,
  writes: Record<string, GPUGraphBufferHandle>,
  dispatch: [number, number],
  source: string
) {
  const bindings = Object.entries({...reads, ...writes});
  graph.addComputePass({
    id,
    resources: bindings.map(([name, buffer]) => ({
      buffer,
      usage: name in writes ? 'storage-write' : 'storage-read'
    })),
    compile: ({device}) => {
      const computation = new Computation(device, {
        id,
        source,
        shaderLayout: {
          bindings: bindings.map(([name], location) => ({
            name,
            location,
            group: 0,
            type: name in writes ? 'storage' : 'read-only-storage'
          }))
        }
      });
      return {
        encode: ({computePass, getBuffer}) => {
          computation.setBindings(
            Object.fromEntries(bindings.map(([name, buffer]) => [name, getBuffer(buffer)]))
          );
          computation.dispatch(computePass, ...dispatch);
        },
        destroy: () => computation.destroy()
      };
    }
  });
}
