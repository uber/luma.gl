// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Computation} from '@luma.gl/engine';
import {
  getViewBinding,
  getViewElementOffset,
  type GPUCommandGraph,
  type GraphDataView
} from '@luma.gl/graph/gpu-graph';
import {type DrawCommandBufferView} from '@luma.gl/graph/execution';
import {
  GPU_POINT_CLOUD_OCTREE_NODE_STRIDE,
  type GPUPointCloudOctreeResult
} from '@luma.gl/graph/gpu-pointcloud';

/** Publishes one pair of indirect draws and one frontier count per selectable detail level. */
export function addOctreeDrawLevels(
  graph: GPUCommandGraph,
  {nodes, status}: GPUPointCloudOctreeResult,
  commands: DrawCommandBufferView,
  frontier: GraphDataView<'uint32'>
): void {
  const bindings = {nodes, status, commands: commands.words, frontier};
  const source = /* wgsl */ `
@group(0) @binding(0) var<storage, read> nodes: array<u32>;
@group(0) @binding(1) var<storage, read> status: array<u32>;
@group(0) @binding(2) var<storage, read_write> commands: array<u32>;
@group(0) @binding(3) var<storage, read_write> frontier: array<u32>;
const STRIDE = ${GPU_POINT_CLOUD_OCTREE_NODE_STRIDE}u;
const NODE_OFFSET = ${getViewElementOffset(nodes)}u;
const STATUS_OFFSET = ${getViewElementOffset(status)}u;
const COMMAND_OFFSET = ${getViewElementOffset(commands.words)}u;
const FRONTIER_OFFSET = ${getViewElementOffset(frontier)}u;
var<workgroup> frontierCounts: array<u32, 64>;

@compute @workgroup_size(64) fn main(
  @builtin(workgroup_id) workgroup: vec3u,
  @builtin(local_invocation_index) lane: u32
) {
  let detail = workgroup.x;
  let requiredNodes = status[STATUS_OFFSET];
  let nodeCount = select(requiredNodes, 0u,
    status[STATUS_OFFSET + 3u] != 0u || requiredNodes > ${nodes.length / GPU_POINT_CLOUD_OCTREE_NODE_STRIDE}u);

  // Breadth-first ranges form a prefix at every detail level.
  var minimum = 0u;
  var maximum = nodeCount;
  while (minimum < maximum) {
    let middle = minimum + (maximum - minimum) / 2u;
    if (nodes[NODE_OFFSET + middle * STRIDE + 1u] <= detail) {
      minimum = middle + 1u;
    } else {
      maximum = middle;
    }
  }
  let tileCount = minimum;
  var localCount = 0u;
  for (var tile = lane; tile < tileCount; tile += 64u) {
    let base = NODE_OFFSET + tile * STRIDE;
    if (nodes[base + 1u] == detail || nodes[base + 4u] == 0u) {
      localCount += 1u;
    }
  }
  frontierCounts[lane] = localCount;
  workgroupBarrier();
  for (var size = 32u; size > 0u; size /= 2u) {
    if (lane < size) { frontierCounts[lane] += frontierCounts[lane + size]; }
    workgroupBarrier();
  }
  if (lane == 0u) {
    var pointCount = 0u;
    if (tileCount > 0u) {
      let last = NODE_OFFSET + (tileCount - 1u) * STRIDE;
      pointCount = nodes[last + 5u] + nodes[last + 6u];
    }
    let command = COMMAND_OFFSET + detail * 8u;
    commands[command + 1u] = pointCount;
    commands[command + 5u] = tileCount;
    frontier[FRONTIER_OFFSET + detail] = frontierCounts[0];
  }
}`;
  graph.addComputePass({
    id: 'octree-draw-levels',
    resources: [
      {buffer: nodes, usage: 'storage-read'},
      {buffer: status, usage: 'storage-read'},
      {buffer: commands.words, usage: 'storage-write'},
      {buffer: frontier, usage: 'storage-write'}
    ],
    compile: ({device}) => {
      const computation = new Computation(device, {
        id: 'octree-draw-levels',
        source,
        shaderLayout: {
          bindings: Object.keys(bindings).map((name, location) => ({
            name,
            location,
            group: 0,
            type: 'storage'
          }))
        }
      });
      return {
        encode: ({computePass, getBuffer}) => {
          computation.setBindings(
            Object.fromEntries(
              Object.entries(bindings).map(([name, view]) => [
                name,
                getViewBinding(view, getBuffer)
              ])
            )
          );
          computation.dispatch(computePass, frontier.length);
        },
        destroy: () => computation.destroy()
      };
    }
  });
}
