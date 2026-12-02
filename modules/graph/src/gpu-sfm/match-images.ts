// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUCommandGraph, type GPUGraphBufferHandle} from '../gpu-core/gpu-command-graph';
import type {FeatureMatch} from './types';

/** Controls the descriptor scales and search region in original image coordinates. */
export type ImageMatchingOptions = {
  /** Number of power-of-two levels, including the input image. Defaults to one. */
  pyramidLevels?: number;
  /** Maximum displacement along either image axis in original pixels. Omit for exhaustive matching. */
  maxDisplacementPixels?: number;
};

/** Dimensions and feature offset of a box-filtered image level. */
type PyramidLevel = {
  width: number;
  height: number;
  scale: number;
  offset: number;
  columns: number;
  rows: number;
};

/** Match two equally sized undistorted grayscale images (row-major, intensity 0..1).
 * Keep one Shi-Tomasi corner per cell and mutually consistent binary patch descriptors.
 */
export async function matchImagePair(
  device: Device,
  width: number,
  height: number,
  images: readonly [Float32Array, Float32Array],
  options: ImageMatchingOptions = {}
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
  const {pyramidLevels = 1, maxDisplacementPixels = Math.max(width, height)} = options;
  if (
    !Number.isSafeInteger(pyramidLevels) ||
    pyramidLevels < 1 ||
    !Number.isFinite(maxDisplacementPixels) ||
    maxDisplacementPixels < 0
  )
    throw new Error('Invalid image matching options');
  const radius = Math.min(maxDisplacementPixels, Math.max(width, height));
  const levels: PyramidLevel[] = [];
  let count = 0;
  for (let scale = 1; levels.length < pyramidLevels; scale *= 2) {
    const levelWidth = Math.floor(width / scale);
    const levelHeight = Math.floor(height / scale);
    if (Math.min(levelWidth, levelHeight) < 20) break;
    const columns = Math.ceil(levelWidth / cellSize);
    const rows = Math.ceil(levelHeight / cellSize);
    levels.push({width: levelWidth, height: levelHeight, scale, columns, rows, offset: count});
    count += columns * rows;
  }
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
    const featureSource = `struct Feature { pixel: vec2<u32>, descriptor: array<u32,8> }
const COUNT = ${count}u;`;
    const pixels = new Float32Array(2 * width * height);
    pixels.set(images[0]);
    pixels.set(images[1], width * height);
    let previousBuffer: GPUGraphBufferHandle | undefined;
    for (const [levelIndex, level] of levels.entries()) {
      const {columns, rows, scale, offset} = level;
      let pixelBuffer = previousBuffer;
      if (levelIndex > 0) {
        const previous = levels[levelIndex - 1];
        pixelBuffer = graph.createTransientBuffer({
          id: `pyramid-${scale}`,
          byteLength: 8 * level.width * level.height,
          usage: Buffer.STORAGE
        });
        graph.add({
          command: 'dispatch',
          id: `downsample-${scale}`,
          workgroups: [Math.ceil(level.width / 8), Math.ceil(level.height / 8), 2],
          bindings: [
            {
              name: 'sourcePixels',
              ...(previousBuffer ? {buffer: previousBuffer} : {data: pixels}),
              usage: 'storage-read'
            },
            {name: 'levelPixels', buffer: pixelBuffer, usage: 'storage-write'}
          ],
          source: `
@group(0) @binding(0) var<storage,read> sourcePixels:array<f32>;
@group(0) @binding(1) var<storage,read_write> levelPixels:array<f32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) pixel:vec3u){
 if(pixel.x>=${level.width}u || pixel.y>=${level.height}u){return;}
 let first=pixel.z*${previous.width * previous.height}u+2u*(pixel.y*${previous.width}u+pixel.x);
 levelPixels[pixel.z*${level.width * level.height}u+pixel.y*${level.width}u+pixel.x]=
  0.25*(sourcePixels[first]+sourcePixels[first+1u]+sourcePixels[first+${previous.width}u]+sourcePixels[first+${previous.width + 1}u]);
}`
        });
      }
      previousBuffer = pixelBuffer;
      const source =
        featureSource +
        `
const WIDTH = ${level.width}i;
const HEIGHT = ${level.height}i;
const LEVEL_COUNT = ${columns * rows}u;`;
      graph.add({
        command: 'dispatch',
        id: `detect-and-describe-${scale}`,
        workgroups: [Math.ceil((2 * columns * rows) / 64), 1, 1],
        bindings: [
          {
            name: 'pixels',
            ...(pixelBuffer ? {buffer: pixelBuffer} : {data: pixels}),
            usage: 'storage-read'
          },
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
 let localIndex=invocation.x; if(localIndex>=2u*LEVEL_COUNT){return;}
 let imageIndex=localIndex/LEVEL_COUNT; let cell=localIndex%LEVEL_COUNT;
 let index=imageIndex*COUNT+${offset}u+cell;
 let base=imageIndex*u32(WIDTH*HEIGHT);
  let start=vec2i(i32(cell%${columns}u), i32(cell/${columns}u))*${cellSize};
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
 features[index].pixel=vec2u(0); if(center.x==0){return;}
 // Twice the original image coordinate exactly represents half-pixel centers at every scale.
 features[index].pixel=(vec2u(center)*2u+1u)*${scale}u;
 for(var word=0u;word<8u;word++){var bits=0u;
  for(var bit=0u;bit<32u;bit++){
   let seed=(word*32u+bit)*2u;
   if(samplePixel(base,center+randomOffset(seed))<samplePixel(base,center+randomOffset(seed+1u))){bits |= 1u<<bit;}
  }
  features[index].descriptor[word]=bits;
 }
}`
      });
    }
    graph.add({
      command: 'dispatch',
      id: 'match-descriptors',
      workgroups: [Math.ceil(records / 64), 1, 1],
      bindings: [
        {name: 'features', buffer: features, usage: 'storage-read'},
        {name: 'matches', buffer: matches, usage: 'storage-write'}
      ],
      source:
        featureSource +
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
 ${levels
   .map(
     ({columns, rows, scale, offset}) => `{
 let location=vec2f(pixel)*0.5;
 let lower=clamp(vec2i(floor((location-vec2f(${radius.toFixed(6)}))/${cellSize * scale}.)),vec2i(0),vec2i(${columns - 1},${rows - 1}));
 let upper=clamp(vec2i(floor((location+vec2f(${radius.toFixed(6)}))/${cellSize * scale}.)),vec2i(0),vec2i(${columns - 1},${rows - 1}));
 for(var row=lower.y;row<=upper.y;row++){for(var column=lower.x;column<=upper.x;column++){
  let other=base+${offset}u+u32(row)*${columns}u+u32(column);
  let candidate=features[other].pixel;
  if(candidate.x==0u || any(abs(vec2f(candidate)-vec2f(pixel))>vec2f(${(radius * 2).toFixed(6)}))){continue;}
  var distance=0u;
  for(var word=0u;word<8u;word++){distance+=countOneBits(features[index].descriptor[word]^features[other].descriptor[word]);}
  if(distance<best){second=best;best=distance;selected=other;}else{second=min(second,distance);}
 }}
}`
   )
   .join('')}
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
            [values[index * 3] / 2, values[index * 3 + 1] / 2],
            [values[other * 3] / 2, values[other * 3 + 1] / 2]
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
