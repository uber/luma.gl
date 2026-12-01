// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import {
  lowerDispatchCommand,
  type GPUGraphDispatchNode,
  type GPUGraphDispatchBufferBinding
} from '../gpu-core/gpu-declarative-command';
import type {GPUGraphDataView} from '../gpu-core/gpu-command-graph-types';
import type {GPUBoundedDispatchLayout} from '../gpu-core/gpu-dispatch-utils';
import type {GPUCommandGraphComputeNode} from '../gpu-core/gpu-command-node';

export type GraphAlgorithmBinding<View extends GPUGraphDataView = GPUGraphDataView> = {
  view: View;
  usage: GPUGraphDispatchBufferBinding['usage'];
};

type ScalarStorageBinding = GraphAlgorithmBinding<GPUGraphDataView<'float32' | 'uint32'>> & {
  atomic?: boolean;
};

/** Generate scalar storage declarations in the same order used to bind the dispatch. */
export function getScalarBindingDeclarations(
  bindings: Record<string, ScalarStorageBinding>
): string {
  return Object.entries(bindings)
    .map(([name, binding], location) => {
      const access = binding.usage === 'storage-read' ? 'read' : 'read_write';
      const element = binding.atomic
        ? 'atomic<u32>'
        : binding.view.format === 'float32'
          ? 'f32'
          : 'u32';
      return `@group(0) @binding(${location}) var<storage, ${access}> ${name}: array<${element}>;`;
    })
    .join('\n');
}

type GraphAlgorithmPass = {
  id: string;
  source: string;
  dispatchLayout: GPUBoundedDispatchLayout;
  bindings: Record<string, GraphAlgorithmBinding>;
};

/** Keep group-zero binding order consistent with the generated WGSL declarations. */
export function getGraphAlgorithmDispatch<Parameters>(
  props: GraphAlgorithmPass
): GPUGraphDispatchNode<Parameters> {
  const {x, y, z} = props.dispatchLayout;
  return {
    type: 'compute',
    id: props.id,
    command: {
      op: 'dispatch',
      source: props.source,
      workgroups: [x, y, z],
      bindings: Object.entries(props.bindings).map(([name, {view, usage}]) => ({
        name,
        buffer: view,
        usage
      }))
    }
  };
}

/** Operation producers return executable nodes to their lowering scope. */
export function getGraphAlgorithmComputeNode<Parameters>(
  props: GraphAlgorithmPass
): GPUCommandGraphComputeNode<Parameters> {
  return lowerDispatchCommand(getGraphAlgorithmDispatch<Parameters>(props));
}
