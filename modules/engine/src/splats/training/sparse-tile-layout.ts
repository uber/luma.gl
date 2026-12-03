// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import type {GPUCommandGraph, GPUGraphBufferHandle} from '@luma.gl/graph/gpu-graph';
import {GPUScan} from '@luma.gl/graph/gpu-primitives';
import {getSplatProjectionShader} from './differentiable-splat-projection';
import {addSplatComputePass} from './splat-compute-pass';

/** Count each projected four-sigma bounding box into tiles and scan to CSR offsets. */
export function addSparseTileCounts(
  graph: GPUCommandGraph,
  width: number,
  height: number,
  splatCount: number,
  world: GPUGraphBufferHandle,
  camera: GPUGraphBufferHandle,
  bounds: GPUGraphBufferHandle,
  ordered: GPUGraphBufferHandle,
  offsets: GPUGraphBufferHandle,
  populationControl?: GPUGraphBufferHandle,
  pixelVariance = 0
) {
  const columns = Math.ceil(width / 8),
    rows = Math.ceil(height / 8),
    length = columns * rows + 1;
  const counts = graph.createTransientBuffer({
    id: 'tile-counts',
    byteLength: length * 4,
    usage: Buffer.STORAGE
  });
  addSplatComputePass(
    graph,
    'clear-tile-counts',
    {},
    {counts},
    [Math.ceil(length / 64), 1],
    `
@group(0) @binding(0) var<storage,read_write> counts:array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 if(invocation.x<${length}u){counts[invocation.x]=0u;}
}`
  );
  const {common, loadCenter, setup, projectAxis} = getSplatProjectionShader(splatCount);
  addSplatComputePass(
    graph,
    'count-tile-overlaps',
    populationControl
      ? {worldParameters: world, camera, populationControl}
      : {worldParameters: world, camera},
    {bounds, ordered, counts},
    [Math.ceil(splatCount / 64), 1],
    common +
      `
${populationControl ? '@group(0) @binding(2) var<storage,read> populationControl:array<f32>;' : ''}
@group(0) @binding(${populationControl ? 3 : 2}) var<storage,read_write> bounds:array<vec4u>;
@group(0) @binding(${populationControl ? 4 : 3}) var<storage,read_write> ordered:array<u32>;
@group(0) @binding(${populationControl ? 5 : 4}) var<storage,read_write> counts:array<atomic<u32>>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 ${loadCenter}
 var rank=0u;
 for(var candidate=0u;candidate<${splatCount}u;candidate++){
  let depth=dot(camera[2].xyz,worldVector(candidate*14u))+camera[2].w;
  let ownDepth=dot(camera[2].xyz,worldVector(worldOffset))+camera[2].w;
  if(depth<ownDepth || (depth==ownDepth && candidate<index)){rank++;}
 }
 ordered[rank]=index;
 bounds[index]=vec4u(0);
 ${populationControl ? 'if(index>=u32(populationControl[8])){return;}' : ''}
 if(center.z<=0.){return;}
 ${setup}
 var variance=vec2f(0.);
 for(var component=0u;component<3u;component++){
  ${projectAxis}
  variance+=screenAxis*screenAxis;
 }
 let radius=4.*sqrt(variance+vec2f(${pixelVariance.toExponential(9)}));
 let pixel=camera[3].xy*normalizedCenter+camera[3].zw;
 let limit=vec2f(${columns}.,${rows}.);
 let lower=vec2u(clamp(floor((pixel-radius)/8.),vec2f(0.),limit));
 let upper=vec2u(clamp(floor((pixel+radius)/8.)+1.,vec2f(0.),limit));
 bounds[index]=vec4u(lower,upper);
 for(var row=lower.y;row<upper.y;row++){for(var column=lower.x;column<upper.x;column++){
  atomicAdd(&counts[row*${columns}u+column],1u);
 }}
}`
  );
  graph.add(
    new GPUScan({
      id: 'scan-tile-counts',
      input: graph.createDataView(counts, {format: 'uint32', length}),
      output: graph.createDataView(offsets, {format: 'uint32', length})
    })
  );
}

/** Scatter each tile's overlapping splats in stable camera-depth order. */
export function addSparseTileScatter(
  graph: GPUCommandGraph,
  width: number,
  height: number,
  splatCount: number,
  bounds: GPUGraphBufferHandle,
  ordered: GPUGraphBufferHandle,
  offsets: GPUGraphBufferHandle,
  indices: GPUGraphBufferHandle,
  reverse?: {offsets: GPUGraphBufferHandle; entries: GPUGraphBufferHandle}
) {
  const columns = Math.ceil(width / 8),
    tileCount = columns * Math.ceil(height / 8);
  if (reverse) {
    const length = splatCount + 1;
    const counts = graph.createTransientBuffer({
      id: 'splat-overlap-counts',
      byteLength: length * 4,
      usage: Buffer.STORAGE
    });
    addSplatComputePass(
      graph,
      'count-splat-overlaps',
      {bounds},
      {counts},
      [Math.ceil(length / 64), 1],
      `
@group(0) @binding(0) var<storage,read> bounds:array<vec4u>;
@group(0) @binding(1) var<storage,read_write> counts:array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u) {
  let index=invocation.x;
  if(index<${splatCount}u){let box=bounds[index]; counts[index]=(box.z-box.x)*(box.w-box.y);}
  if(index==${splatCount}u){counts[index]=0u;}
}`
    );
    graph.add(
      new GPUScan({
        id: 'scan-splat-overlaps',
        input: graph.createDataView(counts, {format: 'uint32', length}),
        output: graph.createDataView(reverse.offsets, {format: 'uint32', length})
      })
    );
  }
  addSplatComputePass(
    graph,
    'scatter-tile-overlaps',
    reverse ? {bounds, ordered, offsets, starts: reverse.offsets} : {bounds, ordered, offsets},
    reverse ? {indices, entries: reverse.entries} : {indices},
    [Math.ceil(tileCount / 64), 1],
    `
@group(0) @binding(0) var<storage,read> bounds:array<vec4u>;
@group(0) @binding(1) var<storage,read> ordered:array<u32>;
@group(0) @binding(2) var<storage,read> offsets:array<u32>;
@group(0) @binding(${reverse ? 4 : 3}) var<storage,read_write> indices:array<u32>;
${reverse ? '@group(0) @binding(3) var<storage,read> starts:array<u32>; @group(0) @binding(5) var<storage,read_write> entries:array<u32>;' : ''}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let tile=invocation.x;
 if(tile>=${tileCount}u || offsets[tile]==offsets[tile+1u]){return;}
 let cell=vec2u(tile%${columns}u,tile/${columns}u);
 var next=offsets[tile];
 for(var rank=0u;rank<${splatCount}u;rank++){
  let index=ordered[rank];let box=bounds[index];
  if(all(cell>=box.xy) && all(cell<box.zw)){
    indices[next]=index;
    ${reverse ? 'entries[starts[index]+(cell.y-box.y)*(box.z-box.x)+cell.x-box.x]=next;' : ''}
    next++;
  }
 }
}`
  );
}
