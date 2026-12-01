// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuGraph.

import {
  getGraphAlgorithmDispatch,
  getScalarBindingDeclarations,
  type GraphAlgorithmBinding
} from './gpu-graph-algorithm-dispatch';
import type {
  GPUCommandGraph,
  GPUGraphDataView,
  GPUGraphVectorView
} from '../gpu-core/gpu-command-graph';
import {
  type GPUBoundedDispatchLayout,
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource
} from '../gpu-core/gpu-dispatch-utils';
import {getViewElementOffset} from '../gpu-core/graph-data-view-utils';
import type {GPUGraphAlgorithmsBreadthFirstSearch} from './gpu-graph-breadth-first-search';
import type {GPUGraphAlgorithmsAdjacency} from './gpu-graph-topology';

const BREADTH_FIRST_SEARCH_WORKGROUP_SIZE = 256;
const UNREACHABLE_VERTEX = 0xffffffff;

type ImportedSearchAdjacency = {
  offsets: GPUGraphDataView<'uint32'>;
  neighbors: GPUGraphDataView<'uint32'>;
  overflow: GPUGraphDataView<'uint32'>;
};

type ImportedBreadthFirstSearch = {
  id: string;
  vertexCount: number;
  seeds: GPUGraphVectorView<'uint32'>;
  distances: GPUGraphDataView<'uint32'>;
  predecessors: GPUGraphDataView<'uint32'>;
  mask?: GPUGraphDataView<'uint32'>;
  seedCount?: GPUGraphDataView<'uint32'>;
  activeDepth?: GPUGraphDataView<'uint32'>;
  primaryAdjacency: ImportedSearchAdjacency;
  secondaryAdjacency?: ImportedSearchAdjacency;
  maxComputeWorkgroupsPerDimension: number;
};

type BreadthFirstSearchBinding = GraphAlgorithmBinding<GPUGraphDataView<'uint32'>> & {
  atomic?: boolean;
};

/** Adds deterministic GPU shortest-hop traversal with an explicit dispatch limit. @internal */
export function addGPUGraphAlgorithmsBreadthFirstSearchToGraphWithDispatchLimit<Parameters>(
  search: GPUGraphAlgorithmsBreadthFirstSearch,
  commandGraph: GPUCommandGraph<Parameters>,
  maxComputeWorkgroupsPerDimension: number
): void {
  if (search.topology.graph.vertexCount === 0) {
    return;
  }

  const useIncoming = search.topology.graph.directed && search.direction === 'incoming';
  const primaryAdjacency = importSearchAdjacency(
    commandGraph,
    `${search.id}-${useIncoming ? 'incoming' : 'outgoing'}`,
    useIncoming ? search.topology.reverse! : search.topology.forward
  );
  const state: ImportedBreadthFirstSearch = {
    id: search.id,
    vertexCount: search.topology.graph.vertexCount,
    seeds: commandGraph.importGPUVector(`${search.id}-seeds`, search.seeds),
    distances: commandGraph.importGPUVector(`${search.id}-distances`, search.distances).data[0],
    predecessors: commandGraph.importGPUVector(`${search.id}-predecessors`, search.predecessors)
      .data[0],
    ...(search.mask
      ? {mask: commandGraph.importGPUVector(`${search.id}-mask`, search.mask).data[0]}
      : {}),
    ...(search.seedCount
      ? {
          seedCount: commandGraph.importGPUVector(`${search.id}-seed-count`, search.seedCount)
            .data[0]
        }
      : {}),
    ...(search.activeDepth
      ? {
          activeDepth: commandGraph.importGPUVector(`${search.id}-active-depth`, search.activeDepth)
            .data[0]
        }
      : {}),
    primaryAdjacency,
    ...(search.topology.graph.directed && search.direction === 'both'
      ? {
          secondaryAdjacency: importSearchAdjacency(
            commandGraph,
            `${search.id}-incoming`,
            search.topology.reverse!
          )
        }
      : {}),
    maxComputeWorkgroupsPerDimension
  };

  addInitializationPass(commandGraph, state);

  let seedBase = 0;
  for (const [chunkIndex, seeds] of state.seeds.data.entries()) {
    if (seeds.length > 0) {
      addSeedPass(commandGraph, {state, seeds, seedBase, chunkIndex});
    }
    seedBase += seeds.length;
  }

  for (let depth = 0; depth < search.maxDepth; depth++) {
    addExpansionPass(commandGraph, {
      state,
      adjacency: state.primaryAdjacency,
      depth,
      direction: useIncoming ? 'incoming' : 'outgoing'
    });
    if (state.secondaryAdjacency) {
      addExpansionPass(commandGraph, {
        state,
        adjacency: state.secondaryAdjacency,
        depth,
        direction: 'incoming'
      });
    }
  }
}

/** Imports only the packed CSR allocations and overflow state consumed by one direction. */
function importSearchAdjacency<Parameters>(
  commandGraph: GPUCommandGraph<Parameters>,
  id: string,
  adjacency: GPUGraphAlgorithmsAdjacency
): ImportedSearchAdjacency {
  return {
    offsets: commandGraph.importGPUVector(`${id}-offsets`, adjacency.offsets).data[0],
    neighbors: commandGraph.importGPUVector(`${id}-neighbors`, adjacency.neighbors).data[0],
    overflow: commandGraph.importGPUVector(`${id}-overflow`, adjacency.overflow).data[0]
  };
}

/** Resets published outputs before every encoding without allocating frontier scratch. */
function addInitializationPass<Parameters>(
  commandGraph: GPUCommandGraph<Parameters>,
  state: ImportedBreadthFirstSearch
): void {
  const bindings: Record<string, BreadthFirstSearchBinding> = {
    distances: {view: state.distances, usage: 'storage-write', atomic: true},
    predecessors: {view: state.predecessors, usage: 'storage-write', atomic: true},
    ...(state.mask ? {mask: {view: state.mask, usage: 'storage-write', atomic: true}} : {})
  };
  const maskOffset = state.mask
    ? `const MASK_OFFSET: u32 = ${getViewElementOffset(state.mask)}u;`
    : '';
  const clearMask = state.mask ? 'atomicStore(&mask[MASK_OFFSET + index], 0u);' : '';
  const dispatchLayout = getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(
    state.vertexCount,
    state.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
const VERTEX_COUNT: u32 = ${state.vertexCount}u;
const DISTANCES_OFFSET: u32 = ${getViewElementOffset(state.distances)}u;
const PREDECESSORS_OFFSET: u32 = ${getViewElementOffset(state.predecessors)}u;
${maskOffset}
${getScalarBindingDeclarations(bindings)}

@compute @workgroup_size(${BREADTH_FIRST_SEARCH_WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, BREADTH_FIRST_SEARCH_WORKGROUP_SIZE)}
  if (index >= VERTEX_COUNT) { return; }
  atomicStore(&distances[DISTANCES_OFFSET + index], ${UNREACHABLE_VERTEX}u);
  atomicStore(&predecessors[PREDECESSORS_OFFSET + index], ${UNREACHABLE_VERTEX}u);
  ${clearMask}
}`;

  commandGraph.add(
    getGraphAlgorithmDispatch({
      id: `${state.id}-initialize`,
      source,
      bindings,
      dispatchLayout
    })
  );
}

/** Publishes valid roots from one original seed chunk unless selected adjacency overflowed. */
function addSeedPass<Parameters>(
  commandGraph: GPUCommandGraph<Parameters>,
  props: {
    state: ImportedBreadthFirstSearch;
    seeds: GPUGraphDataView<'uint32'>;
    seedBase: number;
    chunkIndex: number;
  }
): void {
  const {state} = props;
  const bindings: Record<string, BreadthFirstSearchBinding> = {
    seeds: {view: props.seeds, usage: 'storage-read'},
    distances: {view: state.distances, usage: 'storage-read-write', atomic: true},
    overflow: {view: state.primaryAdjacency.overflow, usage: 'storage-read'},
    ...(state.secondaryAdjacency
      ? {secondaryOverflow: {view: state.secondaryAdjacency.overflow, usage: 'storage-read'}}
      : {}),
    ...(state.mask ? {mask: {view: state.mask, usage: 'storage-read-write', atomic: true}} : {}),
    ...(state.seedCount ? {activeSeedCount: {view: state.seedCount, usage: 'storage-read'}} : {})
  };
  const dynamicOffsets = [
    state.secondaryAdjacency
      ? `const SECONDARY_OVERFLOW_OFFSET: u32 = ${getViewElementOffset(state.secondaryAdjacency.overflow)}u;`
      : '',
    state.mask ? `const MASK_OFFSET: u32 = ${getViewElementOffset(state.mask)}u;` : '',
    state.seedCount
      ? `const ACTIVE_SEED_COUNT_OFFSET: u32 = ${getViewElementOffset(state.seedCount)}u;`
      : ''
  ].join('\n');
  const secondaryOverflowGuard = state.secondaryAdjacency
    ? ' || secondaryOverflow[SECONDARY_OVERFLOW_OFFSET] != 0u'
    : '';
  const seedCountGuard = state.seedCount
    ? `if (${props.seedBase}u + index >= activeSeedCount[ACTIVE_SEED_COUNT_OFFSET]) { return; }`
    : '';
  const publishMask = state.mask ? 'atomicStore(&mask[MASK_OFFSET + vertex], 1u);' : '';
  const dispatchLayout = getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(
    props.seeds.length,
    state.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
const SEED_COUNT: u32 = ${props.seeds.length}u;
const VERTEX_COUNT: u32 = ${state.vertexCount}u;
const SEEDS_OFFSET: u32 = ${getViewElementOffset(props.seeds)}u;
const DISTANCES_OFFSET: u32 = ${getViewElementOffset(state.distances)}u;
const OVERFLOW_OFFSET: u32 = ${getViewElementOffset(state.primaryAdjacency.overflow)}u;
${dynamicOffsets}
${getScalarBindingDeclarations(bindings)}

@compute @workgroup_size(${BREADTH_FIRST_SEARCH_WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, BREADTH_FIRST_SEARCH_WORKGROUP_SIZE)}
  if (index >= SEED_COUNT) { return; }
  if (overflow[OVERFLOW_OFFSET] != 0u${secondaryOverflowGuard}) { return; }
  ${seedCountGuard}
  let vertex = seeds[SEEDS_OFFSET + index];
  if (vertex >= VERTEX_COUNT) { return; }
  atomicStore(&distances[DISTANCES_OFFSET + vertex], 0u);
  ${publishMask}
}`;

  commandGraph.add(
    getGraphAlgorithmDispatch({
      id: `${state.id}-seed-${props.chunkIndex}`,
      source,
      bindings,
      dispatchLayout
    })
  );
}

/** Computes the next shortest-hop layer and the deterministic lowest-ID predecessor. */
function addExpansionPass<Parameters>(
  commandGraph: GPUCommandGraph<Parameters>,
  props: {
    state: ImportedBreadthFirstSearch;
    adjacency: ImportedSearchAdjacency;
    depth: number;
    direction: 'outgoing' | 'incoming';
  }
): void {
  const {state, adjacency} = props;
  const bindings: Record<string, BreadthFirstSearchBinding> = {
    offsets: {view: adjacency.offsets, usage: 'storage-read'},
    neighbors: {view: adjacency.neighbors, usage: 'storage-read'},
    distances: {view: state.distances, usage: 'storage-read-write', atomic: true},
    predecessors: {view: state.predecessors, usage: 'storage-read-write', atomic: true},
    overflow: {view: state.primaryAdjacency.overflow, usage: 'storage-read'},
    ...(state.secondaryAdjacency
      ? {secondaryOverflow: {view: state.secondaryAdjacency.overflow, usage: 'storage-read'}}
      : {}),
    ...(state.mask ? {mask: {view: state.mask, usage: 'storage-read-write', atomic: true}} : {}),
    ...(state.activeDepth ? {activeDepth: {view: state.activeDepth, usage: 'storage-read'}} : {})
  };
  const dynamicOffsets = [
    state.secondaryAdjacency
      ? `const SECONDARY_OVERFLOW_OFFSET: u32 = ${getViewElementOffset(state.secondaryAdjacency.overflow)}u;`
      : '',
    state.mask ? `const MASK_OFFSET: u32 = ${getViewElementOffset(state.mask)}u;` : '',
    state.activeDepth
      ? `const ACTIVE_DEPTH_OFFSET: u32 = ${getViewElementOffset(state.activeDepth)}u;`
      : ''
  ].join('\n');
  const secondaryOverflowGuard = state.secondaryAdjacency
    ? ' || secondaryOverflow[SECONDARY_OVERFLOW_OFFSET] != 0u'
    : '';
  const activeDepthGuard = state.activeDepth
    ? `if (${props.depth}u >= activeDepth[ACTIVE_DEPTH_OFFSET]) { return; }`
    : '';
  const publishMask = state.mask ? 'atomicStore(&mask[MASK_OFFSET + neighbor], 1u);' : '';
  const dispatchLayout = getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(
    state.vertexCount,
    state.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
const VERTEX_COUNT: u32 = ${state.vertexCount}u;
const CAPACITY: u32 = ${adjacency.neighbors.length}u;
const OFFSETS_OFFSET: u32 = ${getViewElementOffset(adjacency.offsets)}u;
const NEIGHBORS_OFFSET: u32 = ${getViewElementOffset(adjacency.neighbors)}u;
const DISTANCES_OFFSET: u32 = ${getViewElementOffset(state.distances)}u;
const PREDECESSORS_OFFSET: u32 = ${getViewElementOffset(state.predecessors)}u;
const OVERFLOW_OFFSET: u32 = ${getViewElementOffset(state.primaryAdjacency.overflow)}u;
${dynamicOffsets}
${getScalarBindingDeclarations(bindings)}

@compute @workgroup_size(${BREADTH_FIRST_SEARCH_WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, BREADTH_FIRST_SEARCH_WORKGROUP_SIZE)}
  if (index >= VERTEX_COUNT) { return; }
  if (overflow[OVERFLOW_OFFSET] != 0u${secondaryOverflowGuard}) { return; }
  ${activeDepthGuard}
  if (atomicLoad(&distances[DISTANCES_OFFSET + index]) != ${props.depth}u) { return; }
  let first = min(offsets[OFFSETS_OFFSET + index], CAPACITY);
  let last = min(offsets[OFFSETS_OFFSET + index + 1u], CAPACITY);
  for (var slot = first; slot < last; slot++) {
    let neighbor = neighbors[NEIGHBORS_OFFSET + slot];
    if (neighbor >= VERTEX_COUNT) { continue; }
    let previousDistance = atomicMin(&distances[DISTANCES_OFFSET + neighbor], ${props.depth + 1}u);
    if (previousDistance >= ${props.depth + 1}u) {
      atomicMin(&predecessors[PREDECESSORS_OFFSET + neighbor], index);
      ${publishMask}
    }
  }
}`;

  commandGraph.add(
    getGraphAlgorithmDispatch({
      id: `${state.id}-depth-${props.depth}-${props.direction}`,
      source,
      bindings,
      dispatchLayout
    })
  );
}

/** Plans one bounded three-dimensional breadth-first seed or vertex dispatch. @internal */
export function getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(
  elementCount: number,
  maxComputeWorkgroupsPerDimension: number
): GPUBoundedDispatchLayout {
  return getBoundedDispatchLayout(
    'GPUGraphAlgorithmsBreadthFirstSearch',
    elementCount,
    BREADTH_FIRST_SEARCH_WORKGROUP_SIZE,
    maxComputeWorkgroupsPerDimension
  );
}
