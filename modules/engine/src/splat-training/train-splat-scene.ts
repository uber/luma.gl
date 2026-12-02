// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import type {SparseReconstruction} from '@luma.gl/graph/gpu-sfm';
import {addPerspectiveSplatTiles} from './differentiable-splat-projection';
import type {SplatSource} from '../splats/splat-data';

/** Pixel coordinates and intrinsics must refer to this exact resolution. RGB is linear, alpha unused. */
export type SplatTrainingPhoto = {
  imageId: string;
  width: number;
  height: number;
  rgba: Float32Array;
};

/** Fit a fixed set of Gaussians to small calibrated multi-view images. Each iteration visits one view.
 * Image IDs omitted from trainingImageIds are evaluated without updating parameters or initializing colors.
 * This reference implementation reserves every tile/splat pair and rejects oversized scratch buffers.
 */
export async function trainSplatScene(
  device: Device,
  reconstruction: SparseReconstruction,
  photos: readonly SplatTrainingPhoto[],
  options: {
    iterations: number;
    trainingImageIds?: readonly string[];
    learningRate?: number;
    maxSplats?: number;
  }
) {
  const {iterations, learningRate = 0.015, maxSplats = 64} = options;
  if (
    !photos.length ||
    !Number.isSafeInteger(iterations) ||
    iterations < 0 ||
    !(learningRate > 0 && Number.isFinite(learningRate)) ||
    !Number.isSafeInteger(maxSplats) ||
    maxSplats < 1
  )
    throw new Error('Invalid splat training options');
  const {width, height} = photos[0];
  const pixelCount = width * height;
  const cameraById = new Map(reconstruction.cameras.map(c => [c.imageId, c]));
  const photoById = new Map(photos.map(p => [p.imageId, p]));
  const training = options.trainingImageIds ?? photos.map(p => p.imageId);
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !training.length ||
    training.some(id => !photoById.has(id)) ||
    photoById.size !== photos.length ||
    photos.some(
      p =>
        !cameraById.has(p.imageId) ||
        p.width !== width ||
        p.height !== height ||
        p.rgba.length !== pixelCount * 4
    )
  )
    throw new Error('Incompatible calibrated training photos');
  const trainingIds = new Set(training);
  const seeds = reconstruction.points.filter(p =>
    p.observations.some(o => trainingIds.has(o.imageId))
  );
  const count = Math.min(maxSplats, seeds.length);
  if (!count) throw new Error('No observed splat seeds');
  const parameters = new Float32Array(count * 14);
  for (let index = 0; index < count; index++) {
    const seed = seeds[Math.floor((index * seeds.length) / count)];
    const colors = [0, 0, 0];
    let observed = 0,
      projectedScale = 0;
    for (const observation of seed.observations) {
      if (!trainingIds.has(observation.imageId)) continue;
      const photo = photoById.get(observation.imageId)!;
      const camera = cameraById.get(observation.imageId)!;
      const x = Math.floor(observation.pixel[0]),
        y = Math.floor(observation.pixel[1]);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const depth = camera.worldToCamera
        .slice(8, 11)
        .reduce((sum, v, k) => sum + v * seed.position[k], camera.worldToCamera[11]);
      if (!(depth > 0)) continue;
      for (let channel = 0; channel < 3; channel++)
        colors[channel] += photo.rgba[4 * (width * y + x) + channel];
      projectedScale += depth / camera.intrinsics[0];
      observed++;
    }
    if (!observed) throw new Error('Seed has no visible training observation');
    const scale = (projectedScale / observed) * 1.5;
    parameters.set(
      [...seed.position, scale, scale, scale, 1, 0, 0, 0, 0.6, ...colors.map(v => v / observed)],
      index * 14
    );
  }
  const tileCount = Math.ceil(width / 8) * Math.ceil(height / 8),
    entryCount = tileCount * count;
  if (entryCount * 64 * 9 * 4 > device.limits.maxStorageBufferBindingSize)
    throw new Error(
      'Splat training scratch exceeds the device limit; reduce resolution or maxSplats'
    );
  const graph = new GPUCommandGraph(device, {id: 'splat-training'});
  const buffers: Buffer[] = [];
  function storage(id: string, data: Float32Array | Uint32Array) {
    const buffer = device.createBuffer({
      id,
      data,
      usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
    });
    buffers.push(buffer);
    return {
      buffer,
      handle: graph.importBuffer({id, byteLength: buffer.byteLength, usage: buffer.usage}, buffer)
    };
  }
  function scratch(id: string, byteLength: number) {
    return graph.createTransientBuffer({id, byteLength, usage: Buffer.STORAGE});
  }
  try {
    const world = storage('world', parameters),
      camera = storage('camera', new Float32Array(16));
    const target = storage('target', new Float32Array(pixelCount * 4)),
      image = storage('image', new Float32Array(pixelCount * 4));
    const control = storage('adam-control', new Float32Array(3));
    const moments = storage('adam-moments', new Float32Array(parameters.length * 2));
    const tileOffsets = storage(
      'tile-offsets',
      Uint32Array.from({length: tileCount + 1}, (_, i) => i * count)
    ).handle;
    const splatIndices = scratch('sorted-tile-indices', entryCount * 4),
      imageGradient = scratch('image-gradient', pixelCount * 16);
    const worldGradients = scratch('world-gradients', parameters.length * 4);
    graph.add({
      command: 'dispatch',
      id: 'sort-training-view',
      workgroups: [Math.ceil(count / 64), 1, 1],
      bindings: [
        {name: 'world', buffer: world.handle, usage: 'storage-read'},
        {name: 'camera', buffer: camera.handle, usage: 'storage-read'},
        {name: 'indices', buffer: splatIndices, usage: 'storage-write'}
      ],
      source: `
@group(0) @binding(0) var<storage,read> world:array<f32>;
@group(0) @binding(1) var<storage,read> camera:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> indices:array<u32>;
fn depth(i:u32)->f32 {let k=i*14u;return dot(camera[2],vec4f(world[k],world[k+1],world[k+2],1.));}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u) {
 let i=invocation.x;if(i>=${count}u){return;}let z=depth(i);var rank=0u;
 for(var j=0u;j<${count}u;j++){let other=depth(j);if(other<z || (other==z && j<i)){rank++;}}
 for(var tile=0u;tile<${tileCount}u;tile++){indices[tile*${count}u+rank]=i;}
}`
    });
    addPerspectiveSplatTiles(graph, {
      width,
      height,
      splatCount: count,
      entryCount,
      worldParameters: world.handle,
      camera: camera.handle,
      worldGradients,
      tileOffsets,
      splatIndices,
      image: image.handle,
      imageGradient,
      addImageLoss: () =>
        graph.add({
          command: 'dispatch',
          id: 'rgb-mse',
          workgroups: [Math.ceil(pixelCount / 64), 1, 1],
          bindings: [
            {name: 'image', buffer: image.handle, usage: 'storage-read'},
            {name: 'truth', buffer: target.handle, usage: 'storage-read'},
            {name: 'gradient', buffer: imageGradient, usage: 'storage-write'}
          ],
          source: `
@group(0) @binding(0) var<storage,read> image:array<vec4f>;
@group(0) @binding(1) var<storage,read> truth:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> gradient:array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let i=invocation.x;if(i<${pixelCount}u){gradient[i]=vec4f((image[i].rgb-truth[i].rgb)*(2./${pixelCount * 3}.),0.);}
}`
        })
    });
    graph.add({
      command: 'dispatch',
      id: 'adam-update',
      workgroups: [Math.ceil(parameters.length / 64), 1, 1],
      bindings: [
        {name: 'world', buffer: world.handle, usage: 'storage-read-write'},
        {name: 'gradients', buffer: worldGradients, usage: 'storage-read'},
        {name: 'moments', buffer: moments.handle, usage: 'storage-read-write'},
        {name: 'control', buffer: control.handle, usage: 'storage-read'}
      ],
      source: `
@group(0) @binding(0) var<storage,read_write> world:array<f32>;
@group(0) @binding(1) var<storage,read> gradients:array<f32>;
@group(0) @binding(2) var<storage,read_write> moments:array<vec2f>;
@group(0) @binding(3) var<storage,read> control:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let i=invocation.x;if(i>=${parameters.length}u || control[0]==0.){return;}
 let g=gradients[i];let m=moments[i]*vec2f(.9,.999)+vec2f(.1*g,.001*g*g);moments[i]=m;
 let delta=control[0]*(m.x/control[1])/(sqrt(m.y/control[2])+1e-8);
 let component=i%14u;var value=world[i]-delta;
 if(component>=3u && component<6u){value=max(0.0001,value);}
 if(component>=10u){value=clamp(value,0.,1.);}
 world[i]=value;
}`
    });
    const compiled = graph.compile();
    try {
      function step(id: string, iteration: number) {
        const c = cameraById.get(id)!;
        camera.buffer.write(new Float32Array([...c.worldToCamera, ...c.intrinsics]));
        target.buffer.write(photoById.get(id)!.rgba);
        control.buffer.write(
          new Float32Array([
            iteration ? learningRate : 0,
            1 - 0.9 ** iteration,
            1 - 0.999 ** iteration
          ])
        );
        compiled.encode(device.commandEncoder, {parameters: undefined});
        device.submit();
      }
      async function evaluate() {
        const errors: Record<string, number> = Object.create(null);
        for (const p of photos) {
          step(p.imageId, 0);
          const bytes = await image.buffer.readAsync();
          const prediction = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
          let sum = 0;
          for (let i = 0; i < prediction.length; i++)
            if (i % 4 !== 3) sum += (prediction[i] - p.rgba[i]) ** 2;
          errors[p.imageId] = sum / (3 * pixelCount);
        }
        return errors;
      }
      const initialMeanSquaredError = await evaluate();
      for (let iteration = 1; iteration <= iterations; iteration++)
        step(training[(iteration - 1) % training.length], iteration);
      const finalMeanSquaredError = await evaluate();
      const bytes = await world.buffer.readAsync();
      const trained = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      const splats: SplatSource = {
        positions: new Float32Array(count * 3),
        scales: new Float32Array(count * 3),
        rotations: new Float32Array(count * 4),
        opacities: new Float32Array(count),
        colors: new Float32Array(count * 4)
      };
      for (let i = 0; i < count; i++) {
        const row = trained.subarray(i * 14, (i + 1) * 14);
        splats.positions.set(row.subarray(0, 3), i * 3);
        splats.scales.set(row.subarray(3, 6), i * 3);
        const quaternion = row.slice(6, 10);
        splats.rotations.set(
          quaternion.map(v => v / Math.hypot(...quaternion)),
          i * 4
        );
        splats.opacities[i] = row[10];
        splats.colors.set([...row.subarray(11, 14), 1], i * 4);
      }
      return {splats, initialMeanSquaredError, finalMeanSquaredError};
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const buffer of buffers) buffer.destroy();
  }
}
