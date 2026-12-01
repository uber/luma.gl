// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  type BoundKernel,
  createBoundKernel,
  createBoundKernelAsync
} from '../gpu-core/utils/bound-kernel';

import {Buffer} from '@luma.gl/core/api';

import {VEHICLE_STRIDE} from './rigid-body-vehicle';
import {getEnsembleContactLayout} from './rigid-body-ensemble-layout';
import type {GPUCommandGraph, GPUGraphBufferHandle} from '../gpu-core/gpu-command-graph';

type Resource = {buffer: Buffer; resource: GPUGraphBufferHandle};

/** Snapshot active bodies and journal contact writes and restore failed contact partitions or an entire failed shared step. */
export function addEnsembleCheckpoint<GraphParameters>(
  graph: GPUCommandGraph<GraphParameters>,
  id: string,
  states: Resource[],
  statistics: Resource,
  ensemble: Resource,
  manifolds: Resource,
  bodiesPerInstance: number,
  maximumPairs: number,
  allocate: (name: string, byteLength: number) => Buffer,
  vehicles?: {state: Resource; vehiclesPerInstance: number},
  pairsPerInstance?: number
) {
  const bodyCount = states[0].buffer.byteLength / 16;
  const instances = bodyCount / bodiesPerInstance;
  const targets = states[5];
  const {
    headOffset,
    linkOffset,
    journalOffset,
    savedKeyOffset,
    savedLinkOffset,
    savedHeadOffset,
    savedHeaderOffset,
    savedManifoldOffset,
    failureOffset
  } = getEnsembleContactLayout(bodyCount, instances, maximumPairs, Boolean(pairsPerInstance));
  const importAllocation = (name: string, byteLength: number): Resource => {
    const buffer = allocate(name, byteLength);
    return {
      buffer,
      resource: graph.importBuffer(
        {id: buffer.id, byteLength, usage: Buffer.STORAGE | Buffer.COPY_DST},
        buffer
      )
    };
  };
  const snapshots = states
    .slice(0, 5)
    .map((state, index) => importAllocation(`checkpoint-${index}`, state.buffer.byteLength));
  const vehicleSnapshot =
    vehicles &&
    importAllocation(
      'checkpoint-vehicles',
      instances * vehicles.vehiclesPerInstance * VEHICLE_STRIDE
    );
  const validity = importAllocation('state-validity', bodyCount * 4);
  type Input = Resource & {name: string; writable?: boolean; atomic?: boolean};
  const addCompute = (name: string, inputs: Input[], source: string, indirect = false) => {
    const properties = {
      id: `${id}-${name}`,
      entryPoint: 'main',
      source: `${inputs.map((input, location) => `@group(0) @binding(${location}) var<storage,${input.writable ? 'read_write' : 'read'}> ${input.name}:array<${input.atomic ? 'atomic<u32>' : 'u32'}>;`).join('\n')}\n${source}`,
      shaderLayout: {
        bindings: inputs.map((input, location) => ({
          name: input.name,
          group: 0,
          location,
          type: input.writable ? ('storage' as const) : ('read-only-storage' as const)
        }))
      },
      bindings: Object.fromEntries(inputs.map(input => [input.name, input.buffer]))
    };
    const executable = (computation: BoundKernel) => ({
      encode: ({computePass}: {computePass: Parameters<BoundKernel['kernel']['dispatch']>[0]}) => {
        if (indirect)
          computation.kernel.dispatchIndirect(computePass, {
            bindings: computation.bindings,
            indirectBuffer: ensemble.buffer,
            indirectOffset: 16
          });
        else computation.kernel.dispatch(computePass, {bindings: computation.bindings, x: 1});
      },
      destroy: () => computation.kernel.destroy()
    });
    graph.addComputePass({
      id: properties.id,
      workload: {commandCount: 1},
      resources: [
        ...inputs.map(input => ({
          buffer: input.resource,
          usage: input.writable ? ('storage-read-write' as const) : ('storage-read' as const)
        })),
        ...(indirect ? [{buffer: ensemble.resource, usage: 'indirect' as const}] : [])
      ],
      compile: () => executable(createBoundKernel(graph.device, properties)),
      compileAsync: async () => executable(await createBoundKernelAsync(graph.device, properties))
    });
  };
  /** Shared failure is sticky; local overflow applies only to the attempted instance. */
  const sharedFailure = 'statistics[1]!=0u||statistics[15]!=0u';
  /** Fast exit before visiting journal entries when every instance accepted the step. */
  const anyFailure = pairsPerInstance
    ? `${sharedFailure}||targets[${failureOffset + instances}u]!=0u`
    : sharedFailure;
  /** Read the local failure word through the already allocated targets buffer. */
  const localFailure = (instance: string) => `targets[${failureOffset}u+${instance}]!=0u`;
  /** Bind local failure words only on recovery passes that need an additional binding. */
  const localFailureInput = pairsPerInstance ? [{...targets, name: 'targets'}] : [];
  const bodyAddress = `let work=invocation.x;if(work>=ensemble[0]*${bodiesPerInstance}u){return;}
 let body=ensemble[${16 + instances * 8}u+work/${bodiesPerInstance}u]*${bodiesPerInstance}u+work%${bodiesPerInstance}u;`;
  /** Journal or restore contiguous vehicle rows for the scheduled instances. */
  const copyVehicleState = (restore: boolean) => {
    if (!vehicles || !vehicleSnapshot) return;
    const count = vehicles.vehiclesPerInstance;
    addCompute(
      restore ? 'rollback-vehicles' : 'checkpoint-vehicles',
      [
        {...vehicles.state, name: 'vehicle', writable: restore},
        {...vehicleSnapshot, name: 'snapshot', writable: !restore},
        {...ensemble, name: 'ensemble'},
        ...(restore ? [{...statistics, name: 'statistics'}, ...localFailureInput] : [])
      ],
      `@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 ${restore ? `if(!(${anyFailure})){return;}` : ''}
 let work=invocation.x;if(work>=ensemble[0]*${count}u){return;}
 let instance=ensemble[${16 + instances * 8}u+work/${count}u];
 ${restore && pairsPerInstance ? `if(!(${sharedFailure})&&!(${localFailure('instance')})){return;}` : ''}
 let row=(instance*${count}u+work%${count}u)*${VEHICLE_STRIDE / 4}u;
 for(var word=0u;word<${VEHICLE_STRIDE / 4}u;word++){
  ${restore ? 'vehicle[row+word]=snapshot[row+word];' : 'snapshot[row+word]=vehicle[row+word];'}
 }
}`,
      true
    );
  };
  const save = () => {
    addCompute(
      'checkpoint-metadata',
      [
        {...targets, name: 'targets', writable: true},
        {...ensemble, name: 'ensemble'},
        {...validity, name: 'validity', writable: true}
      ],
      `
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 if(invocation.x==0u){validity[0]=0u;}
 if(invocation.x<8u){targets[${savedHeaderOffset}u+invocation.x]=targets[${bodyCount * 8}u+invocation.x];}
 for(var work=invocation.x;work<ensemble[0];work+=64u){
  let instance=ensemble[${16 + instances * 8}u+work];
  targets[${savedHeadOffset}u+instance]=targets[${headOffset}u+instance];
  targets[${savedHeadOffset + instances}u+instance]=targets[${headOffset + instances}u+instance];
 }
}`
    );
    copyVehicleState(false);
    states.slice(0, 5).forEach((state, index) =>
      addCompute(
        `checkpoint-${index}`,
        [
          {...state, name: 'state'},
          {...snapshots[index], name: 'snapshot', writable: true},
          {...ensemble, name: 'ensemble'}
        ],
        `@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 ${bodyAddress}
 for(var word=0u;word<4u;word++){snapshot[body*4u+word]=state[body*4u+word];}
}`,
        true
      )
    );
  };
  const restore = () => {
    // Restore payloads before allocator metadata, which contains this step's changed-slot queue.
    addCompute(
      'rollback-contacts',
      [
        {...manifolds, name: 'manifolds', writable: true},
        {...targets, name: 'targets'},
        {...statistics, name: 'statistics'}
      ],
      `
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 if(!(${anyFailure})){return;}
 let count=targets[${bodyCount * 8 + 5}u];
 for(var work=invocation.x;work<count*104u;work+=64u){
  let pair=targets[${journalOffset}u+work/104u];let word=work%104u;
  ${pairsPerInstance ? `if(!(${sharedFailure})&&!(${localFailure(`pair/${pairsPerInstance}u`)})){continue;}` : ''}
  manifolds[pair*104u+word]=targets[${savedManifoldOffset}u+pair*104u+word];
 }
}`
    );
    addCompute(
      'rollback-allocator',
      [
        {...targets, name: 'targets', writable: true},
        {...ensemble, name: 'ensemble'},
        {...statistics, name: 'statistics'}
      ],
      `
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 if(!(${anyFailure})){return;}
 let count=targets[${bodyCount * 8 + 5}u];
 for(var index=invocation.x;index<count;index+=64u){let pair=targets[${journalOffset}u+index];
  ${pairsPerInstance ? `if(!(${sharedFailure})&&!(${localFailure(`pair/${pairsPerInstance}u`)})){continue;}` : ''}
  targets[${bodyCount * 8 + 8}u+pair*2u]=targets[${savedKeyOffset}u+pair*2u];
  targets[${bodyCount * 8 + 9}u+pair*2u]=targets[${savedKeyOffset + 1}u+pair*2u];
  targets[${linkOffset}u+pair]=targets[${savedLinkOffset}u+pair];
 }
 for(var work=invocation.x;work<ensemble[0];work+=64u){let instance=ensemble[${16 + instances * 8}u+work];
  ${pairsPerInstance ? `if(!(${sharedFailure})&&!(${localFailure('instance')})){continue;}` : ''}
  targets[${headOffset}u+instance]=targets[${savedHeadOffset}u+instance];
  targets[${headOffset + instances}u+instance]=targets[${savedHeadOffset + instances}u+instance];
 }
 // Preserve the attempted step's journal list and counters so the next prepare can clear its marks.
 if((${sharedFailure})&&invocation.x<5u){targets[${bodyCount * 8}u+invocation.x]=targets[${savedHeaderOffset}u+invocation.x];}
}`
    );
    copyVehicleState(true);
    states.slice(0, 5).forEach((state, index) =>
      addCompute(
        `rollback-${index}`,
        [
          {...state, name: 'state', writable: true},
          {...snapshots[index], name: 'snapshot'},
          {...statistics, name: 'statistics'},
          {...ensemble, name: 'ensemble'},
          ...localFailureInput
        ],
        `@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 if(!(${anyFailure})){return;}
 ${bodyAddress}
 ${pairsPerInstance ? `if(!(${sharedFailure})&&!(${localFailure(`body/${bodiesPerInstance}u`)})){return;}` : ''}
 for(var word=0u;word<4u;word++){state[body*4u+word]=snapshot[body*4u+word];}
}`,
        true
      )
    );
  };
  const validate = () =>
    addCompute(
      'validate',
      [
        ...states.slice(0, 4).map((state, index) => ({
          ...state,
          name: ['positions', 'orientations', 'velocities', 'angularVelocities'][index]
        })),
        {...validity, name: 'validity', writable: true, atomic: true},
        {...ensemble, name: 'ensemble'}
      ],
      `
fn finite(value:u32)->bool{return abs(bitcast<f32>(value))<=3.402823466e38;}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 ${bodyAddress}
 var valid=true;
 for(var word=0u;word<4u;word++){let address=body*4u+word;valid=valid&&finite(positions[address])&&finite(orientations[address])&&finite(velocities[address])&&finite(angularVelocities[address]);}
 if(!valid){atomicAdd(&validity[0],1u);}
}`,
      true
    );
  return {save, restore, validate, validity: {...validity, count: 1}};
}
