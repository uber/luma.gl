// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUCommandGraph} from '../gpu-core/gpu-command-graph';
import type {FeatureMatch} from './types';

/** Match two equally sized undistorted grayscale images (row-major, intensity 0..1).
 * Keep one Shi-Tomasi corner per cell and mutually consistent binary patch descriptors.
 */
export async function matchImagePair(
  device: Device,
  width: number,
  height: number,
  images: readonly [Float32Array, Float32Array]
): Promise<FeatureMatch[]> {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 20 ||
    height < 20 ||
    images.some(image => image.length !== width * height)
  )
    throw new Error('Invalid SfM image dimensions');
  if (
    2 * width * height * Float32Array.BYTES_PER_ELEMENT >
    device.limits.maxStorageBufferBindingSize
  )
    throw new Error('Resize SfM images to fit the device storage binding limit');
  const cellSize = 10;
  const columns = Math.ceil(width / cellSize);
  const count = columns * Math.ceil(height / cellSize);
  const graph = new GPUCommandGraph(device, {id: 'sfm-image-pair'});
  const records = 2 * count;
  const features = graph.createTransientBuffer({
    id: 'features',
    byteLength: records * 40,
    usage: Buffer.STORAGE
  });
  const output = device.createBuffer({
    id: 'sfm-matches',
    byteLength: records * 12,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  try {
    const matches = graph.importBuffer(
      {id: 'matches', byteLength: output.byteLength, usage: output.usage},
      output
    );
    const source = `
struct Feature { pixel: vec2<u32>, descriptor: array<u32,8> }
const COUNT = ${count}u;
const WIDTH = ${width}i;
const HEIGHT = ${height}i;`;
    const pixels = new Float32Array(2 * width * height);
    pixels.set(images[0]);
    pixels.set(images[1], width * height);
    graph.add({
      command: 'dispatch',
      id: 'detect-and-describe',
      workgroups: [Math.ceil(records / 64), 1, 1],
      bindings: [
        {name: 'pixels', data: pixels, usage: 'storage-read'},
        {name: 'features', buffer: features, usage: 'storage-write'}
      ],
      source:
        source +
        `
@group(0) @binding(0) var<storage,read> pixels:array<f32>;
@group(0) @binding(1) var<storage,read_write> features:array<Feature>;
fn samplePixel(base:u32,p:vec2i)->f32 {return pixels[base+u32(p.y*WIDTH+p.x)];}
fn randomOffset(seed:u32)->vec2i {
 var bits = seed * 747796405u + 2891336453u;
 bits = ((bits >> ((bits >> 28u)+4u)) ^ bits) * 277803737u;
 bits ^= bits >> 22u;
 return vec2i(i32(bits%15u)-7, i32((bits>>16u)%15u)-7);
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u) {
 let index=invocation.x; if(index>=2u*COUNT){return;}
 let base=index/COUNT*u32(WIDTH*HEIGHT);
 let cell=index%COUNT; let start=vec2i(i32(cell%${columns}u), i32(cell/${columns}u))*${cellSize};
 var best=0.002; var center=vec2i(0);
 for(var y=0;y<${cellSize};y++){for(var x=0;x<${cellSize};x++){
   let p=start+vec2i(x,y); if(any(p<vec2i(8))||p.x>=WIDTH-8||p.y>=HEIGHT-8){continue;}
   var tensor=vec3f(0.);
   for(var j=-2;j<=2;j++){for(var i=-2;i<=2;i++){let q=p+vec2i(i,j);
    let dx=samplePixel(base,q+vec2i(1,0))-samplePixel(base,q-vec2i(1,0));
    let dy=samplePixel(base,q+vec2i(0,1))-samplePixel(base,q-vec2i(0,1));
    tensor+=vec3f(dx*dx,dx*dy,dy*dy);
   }}
   let score=0.5*(tensor.x+tensor.z-length(vec2f(tensor.x-tensor.z,2.*tensor.y)));
   if(score>best){best=score;center=p;}
 }}
 features[index].pixel=vec2u(center); if(center.x==0){return;}
 for(var word=0u;word<8u;word++){var bits=0u;
  for(var bit=0u;bit<32u;bit++){
   let seed=(word*32u+bit)*2u;
   if(samplePixel(base,center+randomOffset(seed))<samplePixel(base,center+randomOffset(seed+1u))){bits |= 1u<<bit;}
  }
  features[index].descriptor[word]=bits;
 }
}`
    });
    graph.add({
      command: 'dispatch',
      id: 'match-descriptors',
      workgroups: [Math.ceil(records / 64), 1, 1],
      bindings: [
        {name: 'features', buffer: features, usage: 'storage-read'},
        {name: 'matches', buffer: matches, usage: 'storage-write'}
      ],
      source:
        source +
        `
@group(0) @binding(0) var<storage,read> features:array<Feature>;
@group(0) @binding(1) var<storage,read_write> matches:array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u) {
 let index=invocation.x; if(index>=COUNT*2u){return;}
 let pixel=features[index].pixel;
 matches[index*3u]=pixel.x; matches[index*3u+1u]=pixel.y; matches[index*3u+2u]=0xffffffffu;
 if(pixel.x==0u){return;}
 let base=(1u-index/COUNT)*COUNT;
 var best=257u; var second=257u; var selected=0u;
 for(var other=base;other<base+COUNT;other++){
  if(features[other].pixel.x==0u){continue;} var distance=0u;
  for(var k=0u;k<8u;k++){distance+=countOneBits(features[index].descriptor[k]^features[other].descriptor[k]);}
  if(distance<best){second=best;best=distance;selected=other;}else{second=min(second,distance);}
 }
 if(best<75u && best*100u<second*85u){matches[index*3u+2u]=selected;}
}`
    });
    const compiled = graph.compile();
    try {
      compiled.encode(device.commandEncoder, {parameters: undefined});
      device.submit();
      const bytes = await output.readAsync();
      const values = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      const result: FeatureMatch[] = [];
      for (let index = 0; index < count; index++) {
        const other = values[index * 3 + 2];
        if (other < records && values[other * 3 + 2] === index)
          result.push([
            [values[index * 3] + 0.5, values[index * 3 + 1] + 0.5],
            [values[other * 3] + 0.5, values[other * 3 + 1] + 0.5]
          ]);
      }
      return result;
    } finally {
      compiled.destroy();
    }
  } finally {
    output.destroy();
  }
}
