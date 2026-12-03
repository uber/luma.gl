// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  type BoundKernel,
  createBoundKernel,
  createBoundKernelAsync
} from '../gpu-core/utils/bound-kernel';

import {Buffer, type BindingDeclaration} from '@luma.gl/core/api';

import type {
  GPUCommandGraph,
  GPUGraphBufferHandle,
  GPUCommandGraphComputeExecutable
} from '../gpu-core/gpu-command-graph';
import type {GPURigidBodyCollider} from './rigid-body-properties';
import {RIGID_BODY_QUERY_GEOMETRY_SHADER} from './rigid-body-query-geometry';
import {addRigidBodyEventCompaction} from './rigid-body-event-compaction';

export type GPURigidBodyTrigger = {
  /** Union of sensor colliders; one enter/exit state per target body. */
  colliders: readonly number[];
  /** Emit independent transitions for each target collider instead of merging by body. */
  perCollider?: boolean;
  /** Target collider selection; defaults to all non-sensor colliders. */
  targets?: readonly number[];
  /** Omit selected sensor/target pairs from this union without changing other triggers. */
  excludedPairs?: readonly (readonly [number, number])[];
  /** Detect complete crossings for sphere targets using linear relative center trajectories. */
  swept?: boolean;
};
export type GPURigidBodyTriggerEvent = {
  sequence: number;
  step: number;
  phase: 'enter' | 'exit';
  trigger: number;
  body: number;
  collider: number;
  triggerCollider: number;
  swept: boolean;
};
export type GPURigidBodyTriggerBatch = {
  sequence: number;
  step: number;
  dropped: number;
  saturated: boolean;
  events: GPURigidBodyTriggerEvent[];
};

export function makeRigidBodyTriggerLayout(
  triggers: readonly GPURigidBodyTrigger[],
  colliders: readonly (GPURigidBodyCollider & {body: number})[]
) {
  const groups: number[] = [];
  const pairs: number[] = [];
  for (const [triggerIndex, trigger] of triggers.entries()) {
    const sources = [...new Set(trigger.colliders)];
    if (
      !sources.length ||
      sources.some(
        index =>
          !Number.isInteger(index) ||
          !colliders[index]?.isTrigger ||
          (trigger.swept && colliders[index].shape.type !== 'sphere')
      )
    )
      throw new Error('Invalid sensor colliders or swept trigger shapes');
    const selected = [
      ...new Set(
        trigger.targets ??
          colliders.flatMap((collider, index) => (collider.isTrigger ? [] : [index]))
      )
    ];
    if (
      selected.some(
        index =>
          !Number.isInteger(index) ||
          !colliders[index] ||
          (trigger.swept && colliders[index].shape.type !== 'sphere')
      )
    )
      throw new Error('Invalid trigger targets');
    const excludedPairs = new Set(
      (trigger.excludedPairs ?? []).map(([source, target]) => {
        if (!sources.includes(source) || !selected.includes(target))
          throw new Error('Invalid excluded trigger pair');
        return `${source}:${target}`;
      })
    );
    const selections = trigger.perCollider
      ? selected.map(index => [index])
      : [...new Set(selected.map(index => colliders[index].body))].map(body =>
          selected.filter(index => colliders[index].body === body)
        );
    for (const selection of selections) {
      const body = colliders[selection[0]].body;
      const start = pairs.length / 2;
      for (const source of sources)
        for (const target of selection) {
          if (
            colliders[target].body === body &&
            colliders[source].body !== body &&
            !excludedPairs.has(`${source}:${target}`)
          )
            pairs.push(source, target);
        }
      const count = pairs.length / 2 - start;
      if (count) groups.push(triggerIndex, body, start, count | (trigger.swept ? 0x80000000 : 0));
    }
  }
  if (groups.length / 4 > 65536 || pairs.length / 2 > 65536)
    throw new Error('Trigger pair capacity exceeded');
  return {
    groups: new Uint32Array(groups.length ? groups : [0, 0, 0, 0]),
    pairs: new Uint32Array(pairs.length ? pairs : [0, 0]),
    count: groups.length / 4
  };
}
export function decodeRigidBodyTriggerEvents(
  data: Uint32Array,
  cursor = 0
): GPURigidBodyTriggerBatch {
  const capacity = (data.length - 4) / 8;
  const sequence = data[0];
  const events: GPURigidBodyTriggerEvent[] = [];
  for (let index = Math.max(cursor, sequence - capacity); index < sequence; index++) {
    const offset = 4 + (index % capacity) * 8;
    events.push({
      sequence: data[offset],
      step: data[offset + 1],
      phase: data[offset + 2] === 0 ? 'enter' : 'exit',
      swept: data[offset + 3] !== 0,
      trigger: data[offset + 4],
      body: data[offset + 5],
      triggerCollider: data[offset + 6],
      collider: data[offset + 7]
    });
  }
  return {
    sequence,
    step: data[1],
    dropped: Math.max(0, sequence - cursor - capacity),
    saturated: data[2] !== 0,
    events
  };
}
type BoundBuffer = {name: string; buffer: Buffer; resource: GPUGraphBufferHandle; location: number};
export function addRigidBodyTriggers<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  source: string,
  colliderCount: number,
  layout: ReturnType<typeof makeRigidBodyTriggerLayout>,
  capacity: number,
  bindings: BoundBuffer[],
  statistics: BoundBuffer,
  allocate: (name: string, data: number | Uint32Array) => Buffer,
  hasJoints = false,
  extended = false
) {
  const allocations = [
    {name: 'triggerPrevious', key: 'trigger-previous', data: colliderCount * 16},
    {name: 'triggerGroups', key: 'trigger-groups', data: layout.groups},
    {name: 'triggerPairs', key: 'trigger-pairs', data: layout.pairs},
    {name: 'triggerSamples', key: 'trigger-samples', data: Math.max(1, layout.count) * 16},
    {name: 'triggerHistory', key: 'trigger-history', data: Math.max(1, layout.count) * 16},
    {name: 'triggerEvents', key: 'trigger-events', data: 16 + capacity * 32}
  ];
  const extras = allocations.map((item, index) => {
    const buffer = allocate(item.key, item.data);
    return {
      name: item.name,
      buffer,
      location: 12 + index,
      resource: graph.importBuffer(
        {id: `${id}-${item.key}`, byteLength: buffer.byteLength, usage: Buffer.STORAGE},
        buffer
      )
    };
  });
  const shader =
    source +
    RIGID_BODY_QUERY_GEOMETRY_SHADER +
    /* wgsl */ `
@group(0) @binding(12) var<storage,read_write> triggerPrevious:array<vec4f>;
@group(0) @binding(13) var<storage,read> triggerGroups:array<vec4u>;
@group(0) @binding(14) var<storage,read> triggerPairs:array<vec2u>;
@group(0) @binding(15) var<storage,read_write> triggerSamples:array<vec4u>;
@group(0) @binding(16) var<storage,read_write> triggerHistory:array<vec4u>;
struct TriggerRecord {stamp:vec4u,identifiers:vec4u}
struct TriggerRing {sequence:u32,step:u32,saturated:u32,reserved:u32,entries:array<TriggerRecord,${capacity}>}
@group(0) @binding(17) var<storage,read_write> triggerEvents:TriggerRing;
@group(0) @binding(18) var<storage,read> triggerStatistics:array<u32>;
@compute @workgroup_size(64) fn saveTriggers(@builtin(global_invocation_id) invocation:vec3u){let collider=invocation.x;if(collider<COLLIDER_COUNT){triggerPrevious[collider]=vec4f(colliderPosition(collider),0);}}
@compute @workgroup_size(64) fn sampleTriggers(@builtin(global_invocation_id) invocation:vec3u){
 let index=invocation.x;if(index>=${layout.count}u){return;}let group=triggerGroups[index];var overlapping=false;var crossed=false;var incomplete=false;var selected=vec2u(0);
 for(var offset=0u;offset<(group.w&0x7fffffffu);offset++){
  let pair=triggerPairs[group.z+offset];if(excludes(pair.x,pair.y)||excludes(pair.y,pair.x)){continue;}
  let radius=bodies.colliders[pair.x].shape.x;
  // Sphere-vs-surface distance is symmetric: avoid GJK/EPA degeneracy when the sphere is the target.
  if(bodies.colliders[pair.x].shape.w==0.0||bodies.colliders[pair.y].shape.w==0.0){
  let sphere=select(pair.y,pair.x,bodies.colliders[pair.x].shape.w==0.0);
  let surfaceCollider=select(pair.x,pair.y,sphere==pair.x);
  let center=colliderLocal(surfaceCollider,colliderPosition(sphere)-colliderPosition(surfaceCollider));
  let targetShape=bodies.colliders[surfaceCollider].shape;if(targetShape.w==6.0&&targetShape.z==0.0&&center.y<0.0){continue;}
  let surface=closestSurface(surfaceCollider,center);
  incomplete=incomplete||surface.complete==0u;
  if(surface.distance<=bodies.colliders[sphere].shape.x){overlapping=true;selected=pair;}
  }${
    extended
      ? `else {
    let firstMesh=bodies.colliders[pair.x].shape.w==3.0;let secondMesh=bodies.colliders[pair.y].shape.w==3.0;
    let firstCount=select(1u,u32(bodies.colliders[pair.x].padding.w),firstMesh);
    let secondCount=select(1u,u32(bodies.colliders[pair.y].padding.w),secondMesh);
    var tested=0u;var found=false;
    for(var firstTriangle=0u;firstTriangle<firstCount&&!found;firstTriangle++){
      for(var secondTriangle=0u;secondTriangle<secondCount;secondTriangle++){
        if(tested>=MESH_TRAVERSAL_BUDGET){incomplete=true;break;}tested++;
        if((firstMesh&&!meshTriangleActive(pair.x,firstTriangle))||(secondMesh&&!meshTriangleActive(pair.y,secondTriangle))){continue;}
        if(!permitsPlaneContact(pair.x,pair.y)||!permitsPlaneContact(pair.y,pair.x)){continue;}
        let hit=convexContact(pair.x,pair.y,select(-1,i32(firstTriangle),firstMesh),select(-1,i32(secondTriangle),secondMesh));
        incomplete=incomplete||hit.status==2u;
        if(hit.status==1u&&hit.depth>=0.0){overlapping=true;selected=pair;found=true;break;}
      }
      if(tested>=MESH_TRAVERSAL_BUDGET){break;}
    }
  }`
      : ''
  }
  if((group.w&0x80000000u)!=0u){
   let start=triggerPrevious[pair.y].xyz-triggerPrevious[pair.x].xyz;
   let finish=colliderPosition(pair.y)-colliderPosition(pair.x);
   let distance=length(closestSegment(vec3f(0),start,finish));
   if(distance<=radius+bodies.colliders[pair.y].shape.x){crossed=true;if(!overlapping){selected=pair;}}
  }
 }
 triggerSamples[index]=vec4u(select(0u,1u,overlapping)|select(0u,2u,crossed)|select(0u,4u,incomplete),selected,0u);
}
`;
  /** Geometry sampling and ordered publication compile as separate entry point families. */
  const eventShader =
    shader +
    /* wgsl */ `
const TRIGGER_ENTER:u32=1u;
const TRIGGER_EXIT:u32=2u;
const TRIGGER_SWEPT:u32=4u;
fn eventCommit()->bool{return triggerStatistics[1]==0u&&triggerStatistics[15]==0u;}
fn eventClassify(index:u32)->u32{
 let sample=triggerSamples[index];let previous=triggerHistory[index];
 let overlapping=(sample.x&1u)!=0u;let prior=(previous.x&1u)!=0u;
 if(overlapping&&!prior){return TRIGGER_ENTER;}
 if(!overlapping&&prior){return TRIGGER_EXIT;}
 if(!overlapping&&!prior&&(sample.x&2u)!=0u){return TRIGGER_ENTER|TRIGGER_EXIT|TRIGGER_SWEPT;}
 return 0u;
}
fn eventCount(flags:u32)->u32{return countOneBits(flags&3u);}
fn emitTrigger(sequence:u32,step:u32,group:vec4u,pair:vec2u,phase:u32,swept:u32){
 let slot=(sequence-1u)%${capacity}u;
 triggerEvents.entries[slot]=TriggerRecord(vec4u(sequence,step,phase,swept),vec4u(group.x,group.y,pair));
}
fn eventPublish(index:u32,flags:u32,offset:u32,reservation:vec3u){
 let sample=triggerSamples[index];
 let swept=select(0u,1u,(flags&TRIGGER_SWEPT)!=0u);
 if((flags&TRIGGER_ENTER)!=0u){
  let sequence=retainedEventSequence(reservation,offset);
  if(sequence!=0u){emitTrigger(sequence,reservation.z,triggerGroups[index],sample.yz,0u,swept);}
 }
 if((flags&TRIGGER_EXIT)!=0u){
  let sequence=retainedEventSequence(reservation,offset+swept);
  if(sequence!=0u){
   let pair=select(triggerHistory[index].yz,sample.yz,swept!=0u);
   emitTrigger(sequence,reservation.z,triggerGroups[index],pair,1u,swept);
  }
 }
 triggerHistory[index]=sample;
}
`;
  const addStage = (entryPoint: string, names: string[], count: number) => {
    const selected = [...bindings, ...extras, statistics].filter(binding =>
      names.includes(binding.name)
    );
    const readOnly = ['bodies', 'triggerGroups', 'triggerPairs', 'triggerStatistics'];
    const properties = {
      id: `${id}-${entryPoint}`,
      source: shader,
      entryPoint,
      shaderLayout: {
        bindings: selected.map((binding): BindingDeclaration => {
          const base = {name: binding.name, location: binding.location, group: 0};
          return binding.name === 'settings'
            ? {...base, type: 'uniform'}
            : {...base, type: readOnly.includes(binding.name) ? 'read-only-storage' : 'storage'};
        })
      },
      bindings: Object.fromEntries(selected.map(binding => [binding.name, binding.buffer]))
    };
    const executable = (
      computation: BoundKernel
    ): GPUCommandGraphComputeExecutable<Parameters> => ({
      encode: ({computePass}) => {
        computation.kernel.dispatch(computePass, {
          bindings: computation.bindings,
          x: Math.max(1, Math.ceil(count / 64))
        });
      },
      destroy: () => computation.kernel.destroy()
    });
    graph.addComputePass({
      id: properties.id,
      resources: selected.map(binding => ({
        buffer: binding.resource,
        usage:
          binding.name === 'settings'
            ? ('uniform' as const)
            : readOnly.includes(binding.name)
              ? ('storage-read' as const)
              : ('storage-read-write' as const)
      })),
      compile: () => executable(createBoundKernel(graph.device, properties)),
      compileAsync: async () => executable(await createBoundKernelAsync(graph.device, properties))
    });
  };
  addStage(
    'saveTriggers',
    ['positions', 'orientations', 'bodies', 'triggerPrevious'],
    colliderCount
  );
  return {
    events: extras[5].buffer,
    history: extras[4].buffer,
    samples: {buffer: extras[3].buffer, resource: extras[3].resource, count: layout.count},
    sample: () =>
      addStage(
        'sampleTriggers',
        [
          ...(extended ? ['settings'] : []),
          'positions',
          'orientations',
          'bodies',
          'triggerPrevious',
          'triggerGroups',
          'triggerPairs',
          'triggerSamples',
          ...(hasJoints ? ['targets'] : [])
        ],
        layout.count
      ),
    publish: () => {
      /** Select only the storage declarations reached by each compaction stage. */
      const resources = [...extras, statistics].map(({name, resource, location}) => ({
        name,
        resource,
        location,
        readOnly: name === 'triggerGroups' || name === 'triggerStatistics'
      }));
      addRigidBodyEventCompaction(graph, {
        id: `${id}-trigger-events`,
        rowCount: layout.count,
        capacity,
        ring: 'triggerEvents',
        source: eventShader,
        classify: resources.filter(binding =>
          ['triggerSamples', 'triggerHistory'].includes(binding.name)
        ),
        commit: resources.filter(binding =>
          ['triggerEvents', 'triggerStatistics'].includes(binding.name)
        ),
        publish: resources.filter(binding =>
          ['triggerGroups', 'triggerSamples', 'triggerHistory', 'triggerEvents'].includes(
            binding.name
          )
        )
      });
    }
  };
}
