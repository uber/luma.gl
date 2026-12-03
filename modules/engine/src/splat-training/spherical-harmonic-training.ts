// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import type {GPUCommandGraph, GPUGraphBufferHandle} from '@luma.gl/graph/gpu-graph';
import {addSplatComputePass} from './splat-compute-pass';

const common = /* wgsl */ `
@group(0) @binding(0) var<storage,read> world:array<f32>;
@group(0) @binding(1) var<storage,read> camera:array<vec4f>;
@group(0) @binding(2) var<storage,read> coefficients:array<f32>;
const firstOrderScale=0.4886025119029199;
fn directionFromCamera(offset:u32)->vec3f {
 let position=vec3f(world[offset],world[offset+1u],world[offset+2u]);
 let translation=vec3f(camera[0].w,camera[1].w,camera[2].w);
 let cameraCenter=-(camera[0].xyz*translation.x+camera[1].xyz*translation.y+camera[2].xyz*translation.z);
 return position-cameraCenter;
}
fn basis(direction:vec3f)->vec3f{
 return firstOrderScale*vec3f(-direction.y,direction.z,-direction.x);
}
fn linearRadiance(row:u32,channel:u32,weights:vec3f)->f32{
 var value=world[row*14u+11u+channel];
 for(var band=0u;band<3u;band++){value+=weights[band]*coefficients[row*9u+band*3u+channel];}
 return value;
}`;

/** Condition linear RGB on viewing direction using the renderer's first non-DC SH band. */
export function addSphericalHarmonicTraining(
  graph: GPUCommandGraph,
  count: number,
  inputs: {
    world: GPUGraphBufferHandle;
    camera: GPUGraphBufferHandle;
    coefficients: GPUGraphBufferHandle;
  },
  outputs: {worldGradients: GPUGraphBufferHandle; coefficientGradients: GPUGraphBufferHandle},
  addProjection: (world: GPUGraphBufferHandle, gradient: GPUGraphBufferHandle) => void
) {
  const descriptor = {byteLength: count * 14 * 4, usage: Buffer.STORAGE};
  const conditioned = graph.createTransientBuffer({...descriptor, id: 'view-conditioned-world'});
  const gradients = graph.createTransientBuffer({...descriptor, id: 'view-conditioned-gradients'});
  const dispatch: [number, number] = [Math.ceil(count / 64), 1];
  addSplatComputePass(
    graph,
    'spherical-harmonics-forward',
    inputs,
    {conditioned},
    dispatch,
    common +
      `
@group(0) @binding(3) var<storage,read_write> conditioned:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let row=invocation.x; if(row>=${count}u){return;}
 let offset=row*14u;
 for(var index=0u;index<14u;index++){conditioned[offset+index]=world[offset+index];}
 let ray=directionFromCamera(offset);let distance=length(ray);if(distance<=1e-6){return;}
 let weights=basis(ray/distance);
 for(var channel=0u;channel<3u;channel++){
  conditioned[offset+11u+channel]=max(0.,linearRadiance(row,channel,weights));
 }
}`
  );
  addProjection(conditioned, gradients);
  addSplatComputePass(
    graph,
    'spherical-harmonics-backward',
    {...inputs, gradients},
    outputs,
    dispatch,
    common +
      `
@group(0) @binding(3) var<storage,read> gradients:array<f32>;
@group(0) @binding(4) var<storage,read_write> worldGradients:array<f32>;
@group(0) @binding(5) var<storage,read_write> coefficientGradients:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let row=invocation.x;if(row>=${count}u){return;}
 let offset=row*14u;
 for(var index=0u;index<14u;index++){worldGradients[offset+index]=gradients[offset+index];}
 let ray=directionFromCamera(offset);let distance=length(ray);
 var direction=vec3f(0.);if(distance>1e-6){direction=ray/distance;}
 let weights=basis(direction);var weightGradient=vec3f(0.);
 for(var channel=0u;channel<3u;channel++){
  if(linearRadiance(row,channel,weights)<=0.){worldGradients[offset+11u+channel]=0.;}
 }
 for(var band=0u;band<3u;band++){
  for(var channel=0u;channel<3u;channel++){
   let index=row*9u+band*3u+channel;let derivative=worldGradients[offset+11u+channel];
   coefficientGradients[index]=derivative*weights[band];
   weightGradient[band]+=derivative*coefficients[index];
  }
 }
 if(distance>1e-6){
  let directionGradient=firstOrderScale*vec3f(-weightGradient.z,-weightGradient.x,weightGradient.y);
  let positionGradient=(directionGradient-direction*dot(direction,directionGradient))/distance;
  for(var index=0u;index<3u;index++){worldGradients[offset+index]+=positionGradient[index];}
 }
}`
  );
}

/** Copy appearance rows in topology order, duplicating the parent row for a split. */
export function copyAppearanceRows(
  previous: Float32Array,
  stride: number,
  sourceSlots: readonly number[]
): Float32Array {
  const compacted = new Float32Array(previous.length);
  for (const [slot, source] of sourceSlots.entries()) {
    compacted.set(previous.subarray(source * stride, (source + 1) * stride), slot * stride);
  }
  return compacted;
}
