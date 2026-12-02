// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {type BoundKernel, createBoundKernel} from '../gpu-core/utils/bound-kernel';
import {Buffer, type Device} from '@luma.gl/core/api';
import {VEHICLE_STRIDE} from './rigid-body-vehicle';

/** One template-sized GPU reset image; no per-instance snapshots or pose readback. */
export function makeEnsembleReset(
  device: Device,
  id: string,
  buffers: readonly Buffer[],
  bodyCount: number,
  bodiesPerInstance: number,
  collidersPerInstance: number,
  maximumPairs: number,
  vehiclesPerInstance: number,
  terrainSlots: ReadonlySet<number>,
  pairsPerInstance?: number
) {
  const find = (name: string) => buffers.find(buffer => buffer.id === `${id}-${name}`)!;
  // A streamed collider row contains a private atlas address, revision and placement.
  // Snapshot only the template rows that reset with the body state.
  const colliderRanges: {name: string; offset: number; size: number; stride: number}[] = [];
  let first = 0;
  for (let collider = 0; collider <= collidersPerInstance; collider++) {
    if (collider < collidersPerInstance && !terrainSlots.has(collider)) continue;
    if (first < collider)
      colliderRanges.push({
        name: 'bodies',
        offset: bodyCount * 48 + first * 96,
        size: (collider - first) * 96,
        stride: collidersPerInstance * 96
      });
    first = collider + 1;
  }
  const plans: {name: string; offset: number; size: number; stride?: number}[] = [
    ...['positions', 'orientations', 'velocities', 'angular-velocities', 'sleep'].map(name => ({
      name,
      offset: 0,
      size: bodiesPerInstance * 16
    })),
    {name: 'targets', offset: 0, size: bodiesPerInstance * 32},
    {name: 'bodies', offset: 0, size: bodiesPerInstance * 48},
    ...colliderRanges,
    {name: 'object-attributes', offset: 0, size: collidersPerInstance * 4},
    {name: 'pose-metadata', offset: 0, size: bodiesPerInstance * 48},
    ...(vehiclesPerInstance
      ? [{name: 'vehicle', offset: 0, size: vehiclesPerInstance * VEHICLE_STRIDE}]
      : [])
  ].filter(plan => find(plan.name));
  const snapshots: Buffer[] = [];
  const settings = device.createBuffer({byteLength: 32, usage: Buffer.UNIFORM | Buffer.COPY_DST});
  let computation: BoundKernel | undefined;
  try {
    const encoder = device.createCommandEncoder();
    for (const plan of plans) {
      const snapshot = device.createBuffer({
        byteLength: plan.size,
        usage: Buffer.COPY_SRC | Buffer.COPY_DST
      });
      snapshots.push(snapshot);
      encoder.copyBufferToBuffer({
        sourceBuffer: find(plan.name),
        sourceOffset: plan.offset,
        destinationBuffer: snapshot,
        size: plan.size
      });
    }
    device.submit(encoder.finish());
    const history = find('contact-history');
    const vehicle = vehiclesPerInstance ? find('vehicle') : null;
    computation = createBoundKernel(device, {
      source: /* wgsl */ `
@group(0) @binding(0) var<uniform> settings:Settings;
struct Settings {selection:vec4u, shift:vec4f}
@group(0) @binding(6) var<storage,read_write> positions:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> metadata:array<u32>;
@group(0) @binding(2) var<storage,read_write> attributes:array<u32>;
@group(0) @binding(3) var<storage,read_write> manifolds:array<u32>;
@group(0) @binding(4) var<storage,read_write> targets:array<u32>;
${history ? '@group(0) @binding(5) var<storage,read_write> history:array<u32>;' : ''}
${vehicle ? '@group(0) @binding(7) var<storage,read_write> vehicle:array<u32>;' : ''}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let index=invocation.x+invocation.y*4194240u;let selection=settings.selection;
 if(index==0u){targets[${bodyCount * 8 + 8 + maximumPairs * 2}u+selection.x/${bodiesPerInstance}u]=0u;}
 if(index<${bodiesPerInstance}u){
  let body=selection.x+index;positions[body]=vec4f(positions[body].xyz-settings.shift.xyz,positions[body].w);
  for(var axis=0u;axis<3u;axis++){let address=body*8u+axis;targets[address]=bitcast<u32>(bitcast<f32>(targets[address])-settings.shift[axis]);}
 }
 if(index<${collidersPerInstance}u){
  let collider=selection.y+index;let address=${bodyCount * 12}u+collider*24u+7u;
  ${terrainSlots.size ? 'if(!(bitcast<f32>(metadata[address+14u])<0.0&&metadata[address+15u]!=0u)){' : ''}
  metadata[address]=bitcast<u32>(bitcast<f32>(metadata[address])+f32(selection.x));
  ${terrainSlots.size ? '}' : ''}
  attributes[collider]=(attributes[collider]&0xffff0000u)|((attributes[collider]&0xffffu)+selection.x);
 }
 ${
   vehicle
     ? `if(index<${vehiclesPerInstance}u){
  let address=(selection.x/${bodiesPerInstance}u*${vehiclesPerInstance}u+index)*${VEHICLE_STRIDE / 4}u;
  vehicle[address+12u]+=selection.x;
  vehicle[address+13u]+=selection.y;
 }`
     : ''
 }
 if(index>=${pairsPerInstance ?? maximumPairs}u){return;}
 ${
   pairsPerInstance
     ? `let pair=(selection.x/${bodiesPerInstance}u)*${pairsPerInstance}u+index;`
     : `let pair=index;
 let key=targets[${bodyCount * 8 + 8}u+pair*2u];
 if(key==0u||key==0xffffffffu){return;}
 let collider=manifolds[pair*104u+97u];
 if(collider<selection.y||collider>=selection.y+${collidersPerInstance}u){return;}`
 }
 let address=pair*104u;
 for(var word=0u;word<104u;word++){manifolds[address+word]=0u;}
 targets[${bodyCount * 8 + 8}u+pair*2u]=${pairsPerInstance ? '0u' : '0xffffffffu'};
 targets[${bodyCount * 8 + 9}u+pair*2u]=0u;
 ${history ? 'for(var word=0u;word<4u;word++){history[pair*4u+word]=0u;}' : ''}
}`,
      shaderLayout: {
        bindings: [
          {name: 'settings', group: 0, location: 0, type: 'uniform'},
          {name: 'positions', group: 0, location: 6, type: 'storage'},
          ...(vehicle ? [{name: 'vehicle', group: 0, location: 7, type: 'storage' as const}] : []),
          ...[
            'metadata',
            'attributes',
            'manifolds',
            'targets',
            ...(history ? ['history'] : [])
          ].map((name, index) => ({name, group: 0, location: index + 1, type: 'storage' as const}))
        ]
      },
      bindings: {
        settings,
        positions: find('positions'),
        metadata: find('bodies'),
        attributes: find('object-attributes'),
        manifolds: find('manifolds'),
        targets: find('targets'),
        ...(history ? {history} : {}),
        ...(vehicle ? {vehicle} : {})
      }
    });
  } catch (error) {
    for (const snapshot of snapshots) snapshot.destroy();
    settings.destroy();
    computation?.kernel.destroy();
    throw error;
  }
  return {
    byteLength: snapshots.reduce((total, buffer) => total + buffer.byteLength, settings.byteLength),
    reset(instance: number, shift: readonly number[]) {
      const data = new ArrayBuffer(32);
      new Uint32Array(data).set([instance * bodiesPerInstance, instance * collidersPerInstance]);
      new Float32Array(data).set(shift, 4);
      settings.write(new Uint8Array(data));
      const encoder = device.createCommandEncoder();
      for (const [index, plan] of plans.entries())
        encoder.copyBufferToBuffer({
          sourceBuffer: snapshots[index],
          destinationBuffer: find(plan.name),
          destinationOffset: plan.offset + instance * (plan.stride ?? plan.size),
          size: plan.size
        });
      const pass = encoder.beginComputePass();
      const groups = Math.ceil(
        Math.max(
          pairsPerInstance ?? maximumPairs,
          collidersPerInstance,
          bodiesPerInstance,
          vehiclesPerInstance
        ) / 64
      );
      computation!.kernel.dispatch(pass, {
        bindings: computation!.bindings,
        x: Math.min(65535, groups),
        y: Math.ceil(groups / 65535)
      });
      pass.end();
      device.submit(encoder.finish());
    },
    destroy() {
      computation!.kernel.destroy();
      settings.destroy();
      for (const snapshot of snapshots) snapshot.destroy();
    }
  };
}
