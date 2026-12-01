// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import type {GPUCommandGraphComputeNode} from '../gpu-core/gpu-command-node';
import {
  getGraphAlgorithmComputeNode,
  getScalarBindingDeclarations,
  type GraphAlgorithmBinding
} from './gpu-graph-algorithm-dispatch';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {
  type GPUBoundedDispatchLayout,
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource
} from '../gpu-core/gpu-dispatch-utils';
import {getViewElementOffset, validatePackedUint32View} from '../gpu-core/graph-data-view-utils';
import type {
  GPUGraphAlgorithmsConnectedComponents,
  GPUGraphAlgorithmsConnectedComponentsViews
} from './gpu-graph-connected-components';

const CONNECTED_COMPONENTS_WORKGROUP_SIZE = 256;
const INVALID_COMPONENT = 0xffffffff;

type ImportedConnectedComponents = {
  id: string;
  vertexCount: number;
  offsets: GPUGraphDataView<'uint32'>;
  neighbors: GPUGraphDataView<'uint32'>;
  overflow?: GPUGraphDataView<'uint32'>;
  vertexMask?: GPUGraphDataView<'uint32'>;
  adjacencyMask?: GPUGraphDataView<'uint32'>;
  output: GPUGraphDataView<'uint32'>;
  converged?: GPUGraphDataView<'uint32'>;
  maxComputeWorkgroupsPerDimension: number;
};

type ConnectedComponentsBinding = GraphAlgorithmBinding<GPUGraphDataView<'uint32'>> & {
  atomic?: boolean;
};

/** Adds bounded GPU weak-component hooking using an explicit dispatch limit. @internal */
export function addGPUGraphAlgorithmsConnectedComponentsToGraphWithDispatchLimit<Parameters>(
  components: GPUGraphAlgorithmsConnectedComponents,
  commandGraph: GPUCommandGraph<Parameters>,
  maxComputeWorkgroupsPerDimension: number
): void {
  if (components.topology.graph.vertexCount === 0 && !components.converged) {
    return;
  }

  const state: ImportedConnectedComponents = {
    id: components.id,
    vertexCount: components.topology.graph.vertexCount,
    offsets: commandGraph.importGPUVector(
      `${components.id}-offsets`,
      components.topology.forward.offsets
    ).data[0],
    neighbors: commandGraph.importGPUVector(
      `${components.id}-neighbors`,
      components.topology.forward.neighbors
    ).data[0],
    overflow: commandGraph.importGPUVector(
      `${components.id}-overflow`,
      components.topology.forward.overflow
    ).data[0],
    output: commandGraph.importGPUVector(`${components.id}-output`, components.output).data[0],
    ...(components.converged
      ? {
          converged: commandGraph.importGPUVector(
            `${components.id}-converged`,
            components.converged
          ).data[0]
        }
      : {}),
    maxComputeWorkgroupsPerDimension
  };

  commandGraph.add(getConnectedComponentNodes<Parameters>(state, components.iterations));
}

/** Validates and lowers borrowed logical CSR views. @internal */
export function getConnectedComponentViewNodes<Parameters>(
  {
    id = 'gpu-graph-connected-components',
    offsets,
    neighbors,
    output,
    converged,
    vertexMask,
    adjacencyMask
  }: GPUGraphAlgorithmsConnectedComponentsViews,
  iterations: number,
  maxComputeWorkgroupsPerDimension: number
): GPUCommandGraphComputeNode<Parameters>[] {
  for (const [name, view, length] of [
    ['offsets', offsets, output.length + 1],
    ['neighbors', neighbors, neighbors.length],
    ['output', output, output.length],
    ['converged', converged, 1],
    ['vertexMask', vertexMask, output.length],
    ['adjacencyMask', adjacencyMask, neighbors.length]
  ] as const) {
    if (view) {
      validatePackedUint32View(view, name);
      if (view.length !== length) throw new Error(`${name} must contain ${length} rows`);
    }
  }
  return getConnectedComponentNodes<Parameters>(
    {
      id,
      vertexCount: output.length,
      offsets,
      neighbors,
      output,
      converged,
      vertexMask,
      adjacencyMask,
      maxComputeWorkgroupsPerDimension
    },
    iterations
  );
}

function getConnectedComponentNodes<Parameters>(
  state: ImportedConnectedComponents,
  iterations: number
): GPUCommandGraphComputeNode<Parameters>[] {
  if (state.vertexCount === 0 && !state.converged) return [];
  const nodes = [getInitializationPass<Parameters>(state)];
  if (state.vertexCount && state.neighbors.length) {
    for (let iteration = 0; iteration < iterations; iteration++) {
      if (state.converged) nodes.push(getConvergenceResetPass<Parameters>({state, iteration}));
      nodes.push(
        getHookingPass<Parameters>({state, iteration}),
        getPointerJumpPass<Parameters>({state, iteration})
      );
    }
  }
  return nodes;
}

/** CSR views can detect truncated adjacency directly from the final offset. */
function getOverflowExpression(state: ImportedConnectedComponents): string {
  if (state.overflow) {
    return `overflow[${getViewElementOffset(state.overflow)}u] != 0u`;
  }
  const sentinel = getViewElementOffset(state.offsets) + state.vertexCount;
  return `overflow[${sentinel}u] > ${state.neighbors.length}u`;
}

/** Initializes identity labels, fails closed on overflow, and marks empty graphs converged. */
function getInitializationPass<Parameters>(
  state: ImportedConnectedComponents
): GPUCommandGraphComputeNode<Parameters> {
  const bindings: Record<string, ConnectedComponentsBinding> = {
    ...(state.vertexCount
      ? {output: {view: state.output, usage: 'storage-write', atomic: true}}
      : {}),
    ...(state.vertexMask && state.vertexCount
      ? {vertexMask: {view: state.vertexMask, usage: 'storage-read'}}
      : {}),
    overflow: {view: state.overflow ?? state.offsets, usage: 'storage-read'},
    ...(state.converged
      ? {converged: {view: state.converged, usage: 'storage-write', atomic: true}}
      : {})
  };
  const convergenceOffset = state.converged
    ? `const CONVERGED_OFFSET: u32 = ${getViewElementOffset(state.converged)}u;`
    : '';
  const enabled = state.vertexMask
    ? `vertexMask[${getViewElementOffset(state.vertexMask)}u + index] != 0u`
    : 'true';
  const initializeOutput = state.vertexCount
    ? `if (index < VERTEX_COUNT) {
    let component = select(${INVALID_COMPONENT}u, index, !hasOverflow && (${enabled}));
    atomicStore(&output[OUTPUT_OFFSET + index], component);
  }`
    : '';
  const convergenceInitialization = state.converged
    ? `if (index == 0u) {
    let emptyAndValid = (VERTEX_COUNT == 0u || ${state.neighbors.length}u == 0u) && !hasOverflow;
    atomicStore(&converged[CONVERGED_OFFSET], select(0u, 1u, emptyAndValid));
  }`
    : '';
  const dispatchLayout = getGPUGraphAlgorithmsConnectedComponentsDispatchLayout(
    Math.max(state.vertexCount, 1),
    state.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
const VERTEX_COUNT: u32 = ${state.vertexCount}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(state.output)}u;
${convergenceOffset}
${getScalarBindingDeclarations(bindings)}

@compute @workgroup_size(${CONNECTED_COMPONENTS_WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, CONNECTED_COMPONENTS_WORKGROUP_SIZE)}
  let hasOverflow = ${getOverflowExpression(state)};
  ${initializeOutput}
  ${convergenceInitialization}
}`;

  return getGraphAlgorithmComputeNode<Parameters>({
    id: `${state.id}-initialize`,
    source,
    bindings,
    dispatchLayout
  });
}

/** Resets the caller-owned convergence scalar in a dedicated globally synchronized pass. */
function getConvergenceResetPass<Parameters>(props: {
  state: ImportedConnectedComponents;
  iteration: number;
}): GPUCommandGraphComputeNode<Parameters> {
  const {state} = props;
  const converged = state.converged!;
  const bindings: Record<string, ConnectedComponentsBinding> = {
    overflow: {view: state.overflow ?? state.offsets, usage: 'storage-read'},
    converged: {view: converged, usage: 'storage-write', atomic: true}
  };
  const dispatchLayout = getGPUGraphAlgorithmsConnectedComponentsDispatchLayout(
    1,
    state.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
const CONVERGED_OFFSET: u32 = ${getViewElementOffset(converged)}u;
${getScalarBindingDeclarations(bindings)}

@compute @workgroup_size(${CONNECTED_COMPONENTS_WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, CONNECTED_COMPONENTS_WORKGROUP_SIZE)}
  if (index != 0u) { return; }
  atomicStore(&converged[CONVERGED_OFFSET], select(1u, 0u, (${getOverflowExpression(state)})));
}`;

  return getGraphAlgorithmComputeNode<Parameters>({
    id: `${state.id}-iteration-${props.iteration}-reset`,
    source,
    bindings,
    dispatchLayout
  });
}

/** Hooks both endpoints of every forward edge into one order-independent weak component. */
function getHookingPass<Parameters>(props: {
  state: ImportedConnectedComponents;
  iteration: number;
}): GPUCommandGraphComputeNode<Parameters> {
  const {state} = props;
  const bindings: Record<string, ConnectedComponentsBinding> = {
    offsets: {view: state.offsets, usage: 'storage-read'},
    neighbors: {view: state.neighbors, usage: 'storage-read'},
    ...(state.adjacencyMask
      ? {adjacencyMask: {view: state.adjacencyMask, usage: 'storage-read'}}
      : {}),
    output: {view: state.output, usage: 'storage-read-write', atomic: true},
    overflow: {view: state.overflow ?? state.offsets, usage: 'storage-read'},
    ...(state.converged
      ? {converged: {view: state.converged, usage: 'storage-read-write', atomic: true}}
      : {})
  };
  const convergenceOffset = state.converged
    ? `const CONVERGED_OFFSET: u32 = ${getViewElementOffset(state.converged)}u;`
    : '';
  const markChanged = state.converged
    ? `if (previous > lower) { atomicStore(&converged[CONVERGED_OFFSET], 0u); }`
    : '';
  const dispatchLayout = getGPUGraphAlgorithmsConnectedComponentsDispatchLayout(
    state.vertexCount,
    state.maxComputeWorkgroupsPerDimension
  );
  const slotFilter = state.adjacencyMask
    ? `if (adjacencyMask[${getViewElementOffset(state.adjacencyMask)}u + slot] == 0u) { continue; }`
    : '';
  const source = /* wgsl */ `
const VERTEX_COUNT: u32 = ${state.vertexCount}u;
const CAPACITY: u32 = ${state.neighbors.length}u;
const OFFSETS_OFFSET: u32 = ${getViewElementOffset(state.offsets)}u;
const NEIGHBORS_OFFSET: u32 = ${getViewElementOffset(state.neighbors)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(state.output)}u;
${convergenceOffset}
${getScalarBindingDeclarations(bindings)}

@compute @workgroup_size(${CONNECTED_COMPONENTS_WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, CONNECTED_COMPONENTS_WORKGROUP_SIZE)}
  if (index >= VERTEX_COUNT || (${getOverflowExpression(state)})) { return; }
  let first = min(offsets[OFFSETS_OFFSET + index], CAPACITY);
  let last = min(offsets[OFFSETS_OFFSET + index + 1u], CAPACITY);
  for (var slot = first; slot < last; slot++) {
    ${slotFilter}
    let neighbor = neighbors[NEIGHBORS_OFFSET + slot];
    if (neighbor >= VERTEX_COUNT) { continue; }
    let sourceComponent = atomicLoad(&output[OUTPUT_OFFSET + index]);
    let neighborComponent = atomicLoad(&output[OUTPUT_OFFSET + neighbor]);
    if (sourceComponent >= VERTEX_COUNT || neighborComponent >= VERTEX_COUNT) { continue; }
    let lower = min(sourceComponent, neighborComponent);
    let higher = max(sourceComponent, neighborComponent);
    if (higher == lower) { continue; }
    let previous = atomicMin(&output[OUTPUT_OFFSET + higher], lower);
    ${markChanged}
  }
}`;

  return getGraphAlgorithmComputeNode<Parameters>({
    id: `${state.id}-iteration-${props.iteration}-hook`,
    source,
    bindings,
    dispatchLayout
  });
}

/** Shortcuts the monotone parent forest in a pass synchronized after all edge hooks. */
function getPointerJumpPass<Parameters>(props: {
  state: ImportedConnectedComponents;
  iteration: number;
}): GPUCommandGraphComputeNode<Parameters> {
  const {state} = props;
  const bindings: Record<string, ConnectedComponentsBinding> = {
    output: {view: state.output, usage: 'storage-read-write', atomic: true},
    overflow: {view: state.overflow ?? state.offsets, usage: 'storage-read'},
    ...(state.converged
      ? {converged: {view: state.converged, usage: 'storage-read-write', atomic: true}}
      : {})
  };
  const convergenceOffset = state.converged
    ? `const CONVERGED_OFFSET: u32 = ${getViewElementOffset(state.converged)}u;`
    : '';
  const markChanged = state.converged
    ? `if (previous > parentComponent) {
    atomicStore(&converged[CONVERGED_OFFSET], 0u);
  }`
    : '';
  const dispatchLayout = getGPUGraphAlgorithmsConnectedComponentsDispatchLayout(
    state.vertexCount,
    state.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
const VERTEX_COUNT: u32 = ${state.vertexCount}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(state.output)}u;
${convergenceOffset}
${getScalarBindingDeclarations(bindings)}

@compute @workgroup_size(${CONNECTED_COMPONENTS_WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, CONNECTED_COMPONENTS_WORKGROUP_SIZE)}
  if (index >= VERTEX_COUNT || (${getOverflowExpression(state)})) { return; }
  let component = atomicLoad(&output[OUTPUT_OFFSET + index]);
  if (component >= VERTEX_COUNT) { return; }
  let parentComponent = atomicLoad(&output[OUTPUT_OFFSET + component]);
  if (parentComponent >= component) { return; }
  let previous = atomicMin(&output[OUTPUT_OFFSET + index], parentComponent);
  ${markChanged}
}`;

  return getGraphAlgorithmComputeNode<Parameters>({
    id: `${state.id}-iteration-${props.iteration}-jump`,
    source,
    bindings,
    dispatchLayout
  });
}

/** Plans a bounded three-dimensional weak-component vertex or status dispatch. @internal */
export function getGPUGraphAlgorithmsConnectedComponentsDispatchLayout(
  elementCount: number,
  maxComputeWorkgroupsPerDimension: number
): GPUBoundedDispatchLayout {
  return getBoundedDispatchLayout(
    'GPUGraphAlgorithmsConnectedComponents',
    elementCount,
    CONNECTED_COMPONENTS_WORKGROUP_SIZE,
    maxComputeWorkgroupsPerDimension
  );
}
