// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {addSplatComputePass} from './splat-compute-pass';
import {type GPUCommandGraph, type GPUGraphBufferHandle} from '@luma.gl/graph/gpu-graph';

/** Pixel width and height per tile. */
const TILE_SIZE = 8;
/** Scalar components in one projected Gaussian record. */
const PARAMETER_COUNT = 9;

/** Build conservative four-sigma tile lists for small captures. Depth increases away from the camera. */
export function binDifferentiableSplatTiles(
  width: number,
  height: number,
  parameters: Float32Array,
  depths: Float32Array
): {tileOffsets: Uint32Array; splatIndices: Uint32Array} {
  const columns = Math.ceil(width / TILE_SIZE);
  const rows = Math.ceil(height / TILE_SIZE);
  const bins = Array.from({length: columns * rows}, (): number[] => []);
  const sortedIndices = Array.from(depths.keys()).sort(
    (left, right) => depths[left] - depths[right]
  );
  for (const index of sortedIndices) {
    const offset = index * PARAMETER_COUNT;
    const centerX = parameters[offset];
    const centerY = parameters[offset + 1];
    const precisionXX = parameters[offset + 2];
    const precisionXY = parameters[offset + 3];
    const precisionYY = parameters[offset + 4];
    const determinant = precisionXX * precisionYY - precisionXY * precisionXY;
    // Axis-aligned bounds of the tilted ellipse from the diagonal of its covariance.
    const radiusX = 4 * Math.sqrt(precisionYY / determinant);
    const radiusY = 4 * Math.sqrt(precisionXX / determinant);
    const firstColumn = Math.max(0, Math.floor((centerX - radiusX) / TILE_SIZE));
    const lastColumn = Math.min(columns - 1, Math.floor((centerX + radiusX) / TILE_SIZE));
    const firstRow = Math.max(0, Math.floor((centerY - radiusY) / TILE_SIZE));
    const lastRow = Math.min(rows - 1, Math.floor((centerY + radiusY) / TILE_SIZE));
    for (let row = firstRow; row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        bins[row * columns + column].push(index);
      }
    }
  }
  const tileOffsets = new Uint32Array(bins.length + 1);
  for (const [index, bin] of bins.entries()) {
    tileOffsets[index + 1] = tileOffsets[index] + bin.length;
  }
  return {tileOffsets, splatIndices: Uint32Array.from(bins.flat())};
}

/** Buffer and image layout shared by the forward compositor and its backward pass. */
export type DifferentiableSplatTileOptions = {
  /** Image width in pixels. */
  width: number;
  /** Image height in pixels. */
  height: number;
  /** Number of projected Gaussian records. */
  splatCount: number;
  /** Total number of tile/splat pairs. */
  entryCount: number;
  /** Packed projected Gaussian parameters. */
  parameters: GPUGraphBufferHandle;
  /** CSR offsets (one per tile, plus a sentinel), then splat indices in a separate buffer. */
  tileOffsets: GPUGraphBufferHandle;
  /** Front-to-back splat indices grouped by tile. */
  splatIndices: GPUGraphBufferHandle;
  /** Optional CSR mapping from each splat to its tile entries in row-major tile order. */
  reverse?: {offsets: GPUGraphBufferHandle; entries: GPUGraphBufferHandle};
  /** Pixel-major vec4 buffers. RGB channels carry radiance and upstream derivatives; W is unused. */
  image: GPUGraphBufferHandle;
  /** Upstream derivatives for each pixel. */
  imageGradient: GPUGraphBufferHandle;
  /** Optionally record a loss pass that produces imageGradient from the forward image. */
  addImageLoss?: () => void;
  /** Same layout as parameters. Overwritten by each execution. */
  gradients: GPUGraphBufferHandle;
};

/** One record is [centerX, centerY, precisionXX, precisionXY, precisionYY, opacity, red, green, blue].
 * Precision is the positive-definite inverse screen covariance. Pixels sample at half-integers.
 * Tile entries are sorted front-to-back; depth order and membership are fixed during differentiation.
 * Each covered tile must include every splat within its four-sigma support.
 */
export function addDifferentiableSplatTiles(
  graph: GPUCommandGraph,
  options: DifferentiableSplatTileOptions
): void {
  const {
    width,
    height,
    splatCount,
    entryCount,
    parameters,
    tileOffsets,
    splatIndices,
    image,
    imageGradient,
    gradients
  } = options;
  const tileColumns = Math.ceil(width / TILE_SIZE);
  const tileRows = Math.ceil(height / TILE_SIZE);
  const samplesPerTile = TILE_SIZE * TILE_SIZE;
  const sampleCount = Math.max(1, entryCount * samplesPerTile);
  const transmittance = graph.createTransientBuffer({
    id: 'splat-prefix-transmittance',
    usage: Buffer.STORAGE,
    byteLength: sampleCount * 4
  });
  const contributions = graph.createTransientBuffer({
    id: 'splat-gradient-contributions',
    usage: Buffer.STORAGE,
    byteLength: Math.max(1, entryCount) * PARAMETER_COUNT * 4
  });
  const sharedShader = /* wgsl */ `
const WIDTH = ${width}u;
const HEIGHT = ${height}u;
const TILE_COLUMNS = ${tileColumns}u;
const SAMPLES = ${samplesPerTile}u;
const STRIDE = ${PARAMETER_COUNT}u;
@group(0) @binding(0) var<storage, read> parameters: array<f32>;
@group(0) @binding(1) var<storage, read> tileOffsets: array<u32>;
@group(0) @binding(2) var<storage, read> splatIndices: array<u32>;

fn gaussianWeight(offset: u32, delta: vec2<f32>) -> f32 {
  let precisionDelta = vec2<f32>(
    parameters[offset+2] * delta.x + parameters[offset+3] * delta.y,
    parameters[offset+3] * delta.x + parameters[offset+4] * delta.y);
  let squaredRadius = dot(delta, precisionDelta);
  return select(0., exp(-0.5 * max(0., squaredRadius)), squaredRadius <= 16.);
}
fn color(offset: u32) -> vec3<f32> {
  return vec3<f32>(parameters[offset+6], parameters[offset+7], parameters[offset+8]);
}`;
  const inputs = {parameters, tileOffsets, splatIndices};
  addSplatComputePass(
    graph,
    'splat-tile-forward',
    inputs,
    {transmittance, image},
    [tileColumns, tileRows],
    sharedShader +
      /* wgsl */ `
@group(0) @binding(3) var<storage, read_write> transmittance: array<f32>;
@group(0) @binding(4) var<storage, read_write> image: array<vec4<f32>>;
@compute @workgroup_size(${TILE_SIZE}, ${TILE_SIZE})
fn main(@builtin(global_invocation_id) pixel: vec3<u32>, @builtin(workgroup_id) tile: vec3<u32>, @builtin(local_invocation_index) lane: u32) {
  if (pixel.x >= WIDTH || pixel.y >= HEIGHT) { return; }
  let tileIndex = tile.y * TILE_COLUMNS + tile.x;
  var remaining = 1.;
  var radiance = vec3<f32>(0.);
  for (var entry = tileOffsets[tileIndex]; entry < tileOffsets[tileIndex+1]; entry++) {
    let offset = splatIndices[entry] * STRIDE;
    let delta = vec2<f32>(pixel.xy) + 0.5 - vec2<f32>(parameters[offset], parameters[offset+1]);
    let alpha = parameters[offset+5] * gaussianWeight(offset, delta);
    transmittance[entry * SAMPLES + lane] = remaining;
    radiance += remaining * alpha * color(offset);
    remaining *= 1. - alpha;
  }
  image[pixel.y * WIDTH + pixel.x] = vec4<f32>(radiance, 0.);
}`
  );
  options.addImageLoss?.();
  addSplatComputePass(
    graph,
    'splat-tile-backward',
    {...inputs, transmittance, imageGradient},
    {contributions},
    [tileColumns, tileRows],
    sharedShader +
      /* wgsl */ `
@group(0) @binding(3) var<storage, read> transmittance: array<f32>;
@group(0) @binding(4) var<storage, read> imageGradient: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> contributions: array<f32>;
var<workgroup> tileRange: vec2u;
var<workgroup> partial: array<f32, ${samplesPerTile * PARAMETER_COUNT}>;
@compute @workgroup_size(${TILE_SIZE}, ${TILE_SIZE})
fn main(@builtin(global_invocation_id) pixel: vec3<u32>, @builtin(workgroup_id) tile: vec3<u32>, @builtin(local_invocation_index) lane: u32) {
  let tileIndex = tile.y * TILE_COLUMNS + tile.x;
  if (lane == 0u) { tileRange = vec2u(tileOffsets[tileIndex], tileOffsets[tileIndex+1]); }
  let range = workgroupUniformLoad(&tileRange);
  var behind = vec3<f32>(0.);
  var entry = range.y;
  while (entry > range.x) {
    entry--;
    let sampleIndex = entry * SAMPLES + lane;
    let outputOffset = lane * STRIDE;
    if (pixel.x >= WIDTH || pixel.y >= HEIGHT) {
      for (var component = 0u; component < STRIDE; component++) { partial[outputOffset+component] = 0.; }
    } else {
    let upstream = imageGradient[pixel.y * WIDTH + pixel.x].rgb;
    let offset = splatIndices[entry] * STRIDE;
    let delta = vec2<f32>(pixel.xy) + 0.5 - vec2<f32>(parameters[offset], parameters[offset+1]);
    let weight = gaussianWeight(offset, delta);
    let alpha = parameters[offset+5] * weight;
    let prefix = transmittance[sampleIndex];
    let alphaGradient = prefix * dot(upstream, color(offset) - behind);
    let factor = alphaGradient * alpha;
    partial[outputOffset] = factor * (parameters[offset+2]*delta.x + parameters[offset+3]*delta.y);
    partial[outputOffset+1] = factor * (parameters[offset+3]*delta.x + parameters[offset+4]*delta.y);
    partial[outputOffset+2] = -0.5 * factor * delta.x * delta.x;
    partial[outputOffset+3] = -factor * delta.x * delta.y;
    partial[outputOffset+4] = -0.5 * factor * delta.y * delta.y;
    partial[outputOffset+5] = alphaGradient * weight;
    let colorGradient = prefix * alpha * upstream;
    for (var channel = 0u; channel < 3u; channel++) { partial[outputOffset+6+channel] = colorGradient[channel]; }
    behind = alpha * color(offset) + (1. - alpha) * behind;
    }
    workgroupBarrier();
    if (lane < STRIDE) {
      var total = 0.;
      for (var sampleLane = 0u; sampleLane < SAMPLES; sampleLane++) {
        total += partial[sampleLane * STRIDE + lane];
      }
      contributions[entry * STRIDE + lane] = total;
    }
    workgroupBarrier();
  }
}`
  );
  const reverse = options.reverse;
  addSplatComputePass(
    graph,
    'splat-tile-reduce',
    reverse
      ? {entries: reverse.entries, contributions, starts: reverse.offsets}
      : {splatIndices, contributions, tileOffsets},
    {gradients},
    [Math.ceil((splatCount * PARAMETER_COUNT) / 64), 1],
    /* wgsl */ `
@group(0) @binding(0) var<storage, read> splatIndices: array<u32>;
@group(0) @binding(1) var<storage, read> contributions: array<f32>;
@group(0) @binding(2) var<storage, read> tileOffsets: array<u32>;
@group(0) @binding(3) var<storage, read_write> gradients: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) invocation: vec3<u32>) {
  let index = invocation.x;
  if (index >= ${splatCount * PARAMETER_COUNT}u) { return; }
  var total = 0.;
  ${
    reverse
      ? `let splat = index / ${PARAMETER_COUNT}u;
  for (var offset = tileOffsets[splat]; offset < tileOffsets[splat+1u]; offset++) {
    let entry = splatIndices[offset];`
      : `for (var entry = 0u; entry < tileOffsets[${tileColumns * tileRows}u]; entry++) {
    if (splatIndices[entry] != index / ${PARAMETER_COUNT}u) { continue; }`
  }
    total += contributions[entry * ${PARAMETER_COUNT}u + index % ${PARAMETER_COUNT}u];
  }
  gradients[index] = total;
}`
  );
}
