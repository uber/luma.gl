// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import type {GPUCommandGraph, GPUGraphBufferHandle} from '../gpu-core/gpu-command-graph';

type TransactionBuffer = {buffer: Buffer; resource: GPUGraphBufferHandle};

/** Keep failed steps out of published poses and persistent solver state, entirely on the GPU. */
export function addRigidBodyCheckpoint<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  states: TransactionBuffer[],
  statistics: TransactionBuffer,
  allocate: (name: string, byteLength: number) => Buffer
) {
  const snapshots = states.map((state, index) => {
    const buffer = allocate(`checkpoint-${index}`, state.buffer.byteLength);
    return {
      ...state,
      snapshotResource: graph.importBuffer(
        {
          id: `${id}-checkpoint-${index}`,
          byteLength: buffer.byteLength,
          usage: Buffer.STORAGE | Buffer.COPY_DST
        },
        buffer
      )
    };
  });
  graph.addCopyPass({
    id: `${id}-checkpoint`,
    description: 'Save simulation state so an incomplete step can be rolled back.',
    resources: snapshots.flatMap(state => [
      {buffer: state.resource, usage: 'copy-source' as const},
      {buffer: state.snapshotResource, usage: 'copy-destination' as const}
    ]),
    compile: () => ({
      encode: ({commandEncoder, getBuffer}) => {
        for (const state of snapshots)
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(state.resource),
            destinationBuffer: getBuffer(state.snapshotResource),
            size: state.buffer.byteLength
          });
      }
    })
  });
  const restore = () => {
    for (const [index, state] of snapshots.entries()) {
      const workgroups = Math.ceil(state.buffer.byteLength / 256);
      const horizontal = Math.min(workgroups, graph.device.limits.maxComputeWorkgroupsPerDimension);
      graph.add({
        command: 'dispatch',
        id: `${id}-rollback-${index}`,
        description: 'Restore saved simulation state when diagnostics reject the step.',
        dependsOn: index > 0 ? [`${id}-rollback-${index - 1}`] : undefined,
        entryPoint: 'restore',
        source: /* wgsl */ `
@group(0) @binding(0) var<storage,read_write> state:array<u32>;
@group(0) @binding(1) var<storage,read> snapshot:array<u32>;
@group(0) @binding(2) var<storage,read> statistics:array<u32>;
@compute @workgroup_size(64) fn restore(@builtin(global_invocation_id) invocation:vec3u){
 if(statistics[1]==0u&&statistics[15]==0u){return;}
 let index=invocation.x+invocation.y*${horizontal * 64}u;
 if(index<arrayLength(&state)){state[index]=snapshot[index];}
}`,
        bindings: [
          {name: 'state', buffer: state.resource, usage: 'storage-read-write'},
          {name: 'snapshot', buffer: state.snapshotResource, usage: 'storage-read'},
          {name: 'statistics', buffer: statistics.resource, usage: 'storage-read'}
        ],
        workgroups: [horizontal, Math.ceil(workgroups / horizontal), 1]
      });
    }
  };
  const validity = allocate('state-validity', states[0].buffer.byteLength / 4);
  const validityResource = graph.importBuffer(
    {id: `${id}-state-validity`, byteLength: validity.byteLength, usage: Buffer.STORAGE},
    validity
  );
  const validate = () => {
    const source = /* wgsl */ `
@group(0) @binding(0) var<storage,read> positions:array<vec4f>;
@group(0) @binding(1) var<storage,read> orientations:array<vec4f>;
@group(0) @binding(2) var<storage,read> velocities:array<vec4f>;
@group(0) @binding(3) var<storage,read> angularVelocities:array<vec4f>;
@group(0) @binding(4) var<storage,read_write> validity:array<u32>;
fn finite(value:vec4f)->bool{return all(abs(value)<=vec4f(3.402823466e38));}
@compute @workgroup_size(64) fn validate(@builtin(global_invocation_id) invocation:vec3u){
 let body=invocation.x;if(body>=arrayLength(&positions)){return;}
 validity[body]=select(1u,0u,finite(positions[body])&&finite(orientations[body])&&finite(velocities[body])&&finite(angularVelocities[body]));
}`;
    const names = ['positions', 'orientations', 'velocities', 'angularVelocities'];
    graph.add({
      command: 'dispatch',
      id: `${id}-validate`,
      description: 'Validate body state before publishing the completed simulation step.',
      source,
      entryPoint: 'validate',
      bindings: [
        ...names.map((name, index) => ({
          name,
          buffer: states[index].resource,
          usage: 'storage-read' as const
        })),
        {name: 'validity', buffer: validityResource, usage: 'storage-read-write'}
      ],
      workgroups: [Math.ceil(states[0].buffer.byteLength / 1024), 1, 1]
    });
  };
  return {
    save: undefined,
    restore,
    validate,
    validity: {
      buffer: validity,
      resource: validityResource,
      count: states[0].buffer.byteLength / 16
    }
  };
}
