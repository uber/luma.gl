// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUGraphOperation} from '../gpu-core/gpu-operation-definition';
import {alignGraphVectorViews} from '../gpu-core/graph-vector-view-utils';
import {getViewElementOffset, validatePackedView} from '../gpu-core/graph-data-view-utils';
import {createChunkNode, validateChunkViews} from '../gpu-core/gpu-chunk-utils';
import {
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource
} from '../gpu-core/gpu-dispatch-utils';

/** Advance moving sphere centers at constant velocity. The fourth lanes hold radius and inverse mass. */
export const gpuAdvanceSpheres = {
  type: 'advance-spheres',
  inputs: {
    positions: {type: 'vector', format: 'float32x4', access: 'read-write'},
    velocities: {type: 'vector', format: 'float32x4'},
    timeStep: {type: 'scalar', format: 'float32'}
  },
  outputs: {},
  lower(
    {graph, resolveVector, resolveScalar},
    {positions: centerName, velocities: velocityName, timeStep: timeName},
    id
  ) {
    const positions = resolveVector<'float32x4'>(centerName);
    const velocities = resolveVector<'float32x4'>(velocityName);
    const timeStep = resolveScalar<'float32'>(timeName).view;
    validateChunkViews(graph, [velocities, timeStep], [positions]);
    for (const [chunkIndex, [position, velocity]] of alignGraphVectorViews(graph, [
      positions,
      velocities
    ]).entries()) {
      validatePackedView(position, ['float32x4'], 'positions');
      validatePackedView(velocity, ['float32x4'], 'velocities');
      const dispatch = getBoundedDispatchLayout(
        id,
        position.length,
        64,
        graph.device.limits.maxComputeWorkgroupsPerDimension
      );
      graph.add(
        createChunkNode(graph, {
          id: id + '-' + chunkIndex,
          dispatch,
          workgroupSize: 64,
          inputs: {velocities: velocity, timeStep},
          outputs: {positions: position},
          source: `@group(0) @binding(0) var<storage, read> velocities: array<f32>;
@group(0) @binding(1) var<storage, read> timeStep: array<f32>;
@group(0) @binding(2) var<storage, read_write> positions: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) workgroupId: vec3<u32>, @builtin(local_invocation_index) localInvocationIndex: u32) {
  ${getBoundedInvocationIndexSource(dispatch, 64)}
  if (index >= ${position.length}u) { return; }
  let v = ${getViewElementOffset(velocity)}u + index * 4u;
  if (velocities[v + 3u] == 0.0) { return; }
  let p = ${getViewElementOffset(position)}u + index * 4u;
  if (positions[p + 3u] <= 0.0) { return; }
  for (var axis = 0u; axis < 3u; axis++) {
    positions[p + axis] += velocities[v + axis] * timeStep[${getViewElementOffset(timeStep)}u];
  }
}`
        })
      );
    }
  }
} as const satisfies GPUGraphOperation;
