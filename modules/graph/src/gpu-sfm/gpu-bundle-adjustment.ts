// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUCommandGraph} from '../gpu-core/gpu-command-graph';
import {solveBundleAdjustment, type BundleAdjustmentOptions} from './bundle-adjustment';
import type {SparseReconstruction} from './types';

/** Evaluate per-observation projection Jacobians on WebGPU and solve the local Schur system on CPU. */
export async function refineSparseReconstructionOnGPU(
  device: Device,
  input: SparseReconstruction,
  options: BundleAdjustmentOptions = {}
) {
  const solver = solveBundleAdjustment(input, options);
  let trial = solver.next();
  if (trial.done) return trial.value;
  const cameraIndex = new Map(input.cameras.map((camera, index) => [camera.imageId, index]));
  const observations = Uint32Array.from(
    input.points.flatMap((point, index) =>
      point.observations.flatMap(o => [index, cameraIndex.get(o.imageId)!])
    )
  );
  const count = observations.length / 2;
  if (!count) {
    while (!trial.done) trial = solver.next(undefined);
    return trial.value;
  }
  const outputBytes = count * 20 * 4;
  if (
    Math.max(outputBytes, input.cameras.length * 64, input.points.length * 16) >
      device.limits.maxStorageBufferBindingSize ||
    Math.ceil(count / 64) > device.limits.maxComputeWorkgroupsPerDimension
  )
    throw new Error('Bundle window exceeds device compute limits');
  const graph = new GPUCommandGraph(device, {id: 'bundle-projections'});
  const buffers: Buffer[] = [];
  function storage(id: string, byteLength: number) {
    const buffer = device.createBuffer({
      id,
      byteLength,
      usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
    });
    buffers.push(buffer);
    return {buffer, handle: graph.importBuffer({id, byteLength, usage: buffer.usage}, buffer)};
  }
  try {
    const cameras = storage('bundle-cameras', input.cameras.length * 64);
    const points = storage('bundle-points', input.points.length * 16);
    const output = storage('bundle-jacobians', outputBytes);
    graph.add({
      id: 'evaluate-projections',
      command: 'dispatch',
      workgroups: [Math.ceil(count / 64), 1, 1],
      bindings: [
        {name: 'cameras', buffer: cameras.handle, usage: 'storage-read'},
        {name: 'points', buffer: points.handle, usage: 'storage-read'},
        {name: 'observations', data: observations, usage: 'storage-read'},
        {name: 'output', buffer: output.handle, usage: 'storage-write'}
      ],
      source: `
@group(0) @binding(0) var<storage,read> cameras:array<vec4f>;
@group(0) @binding(1) var<storage,read> points:array<vec4f>;
@group(0) @binding(2) var<storage,read> observations:array<vec2u>;
@group(0) @binding(3) var<storage,read_write> output:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let index=invocation.x;if(index>=${count}u){return;}
 let pair=observations[index];let base=pair.y*4u;let world=points[pair.x];
 let horizontal=cameras[base];let vertical=cameras[base+1u];let forward=cameras[base+2u];let calibration=cameras[base+3u];
 let depth=dot(forward,world);let x=dot(horizontal,world)/depth;let y=dot(vertical,world)/depth;
 let offset=index*20u;output[offset]=x*calibration.x+calibration.z;output[offset+1u]=y*calibration.y+calibration.w;
 let rotationX=vec3f(-x*y,1.+x*x,-y)*calibration.x;let rotationY=vec3f(-1.-y*y,x*y,x)*calibration.y;
 let translationX=vec3f(1.,0.,-x)*calibration.x/depth;let translationY=vec3f(0.,1.,-y)*calibration.y/depth;
 for(var axis=0u;axis<3u;axis++){
  output[offset+2u+axis]=rotationX[axis];output[offset+5u+axis]=translationX[axis];
  output[offset+8u+axis]=rotationY[axis];output[offset+11u+axis]=translationY[axis];
  let column=vec3f(horizontal[axis],vertical[axis],forward[axis]);
  output[offset+14u+axis]=dot(translationX,column);output[offset+17u+axis]=dot(translationY,column);
 }
}`
    });
    const compiled = graph.compile();
    try {
      while (!trial.done) {
        cameras.buffer.write(
          Float32Array.from(
            trial.value.cameras.flatMap(camera => [...camera.worldToCamera, ...camera.intrinsics])
          )
        );
        points.buffer.write(
          Float32Array.from(trial.value.points.flatMap(point => [...point.position, 1]))
        );
        compiled.encode(device.commandEncoder, {parameters: undefined});
        device.submit();
        const bytes = await output.buffer.readAsync();
        trial = solver.next(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
      }
      return trial.value;
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const buffer of buffers) buffer.destroy();
  }
}
