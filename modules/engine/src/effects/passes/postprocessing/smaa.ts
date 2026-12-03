// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileCopyrightText: Copyright (C) 2013 Jorge Jimenez
// SPDX-FileCopyrightText: Copyright (C) 2013 Jose I. Echevarria
// SPDX-FileCopyrightText: Copyright (C) 2013 Belen Masia
// SPDX-FileCopyrightText: Copyright (C) 2013 Fernando Navarro
// SPDX-FileCopyrightText: Copyright (C) 2013 Diego Gutierrez
// Adapted from the SMAA reference Medium preset. See THIRD-PARTY-NOTICES.md.

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../api/passes/effect-renderer';

/** Color-edge controls for Subpixel Morphological Antialiasing (SMAA 1×). */
export type SMAAProps = {
  /** Minimum RGB contrast for an edge, in normalized color units. Defaults to 0.1. */
  threshold?: number;
};

/** Detects RGB discontinuities with local contrast adaptation. */
const smaaEdges = {
  name: 'smaaEdges',
  source: /* wgsl */ `
struct smaaEdgesUniforms { threshold: f32 };
@group(0) @binding(auto) var<uniform> smaaEdges: smaaEdgesUniforms;

fn smaaEdges_delta(first: vec3f, second: vec3f) -> f32 {
  let delta = abs(first - second);
  return max(delta.r, max(delta.g, delta.b));
}

fn smaaEdges_sampleColor(sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, size: vec2f, uv: vec2f) -> vec4f {
  let texel = vec2f(1.0) / size;
  let horizontal = vec2f(texel.x, 0.0);
  let vertical = vec2f(0.0, texel.y);
  let center = textureSampleLevel(sourceTexture, sourceTextureSampler, uv, 0.0).rgb;
  let left = textureSampleLevel(sourceTexture, sourceTextureSampler, uv - horizontal, 0.0).rgb;
  let top = textureSampleLevel(sourceTexture, sourceTextureSampler, uv - vertical, 0.0).rgb;
  let delta = vec2f(smaaEdges_delta(center, left), smaaEdges_delta(center, top));
  let threshold = vec2f(clamp(smaaEdges.threshold, 0.0001, 1.0));
  let edges = step(threshold, delta);
  if (dot(edges, vec2f(1.0)) == 0.0) { return vec4f(0.0); }
  let right = smaaEdges_delta(center, textureSampleLevel(sourceTexture, sourceTextureSampler, uv + horizontal, 0.0).rgb);
  let bottom = smaaEdges_delta(center, textureSampleLevel(sourceTexture, sourceTextureSampler, uv + vertical, 0.0).rgb);
  let farLeft = smaaEdges_delta(left, textureSampleLevel(sourceTexture, sourceTextureSampler, uv - horizontal * 2.0, 0.0).rgb);
  let farTop = smaaEdges_delta(top, textureSampleLevel(sourceTexture, sourceTextureSampler, uv - vertical * 2.0, 0.0).rgb);
  let contrast = max(max(max(delta.x, delta.y), max(right, bottom)), max(farLeft, farTop));
  return vec4f(edges * step(vec2f(0.5 * contrast), delta), 0.0, 0.0);
}
`,
  fs: /* glsl */ `
layout(std140) uniform smaaEdgesUniforms { float threshold; } smaaEdges;

float smaaEdges_delta(vec3 first, vec3 second) {
  vec3 delta = abs(first - second);
  return max(delta.r, max(delta.g, delta.b));
}

vec4 smaaEdges_sampleColor(sampler2D sourceTexture, vec2 size, vec2 uv) {
  vec2 texel = vec2(1.0) / size;
  vec2 horizontal = vec2(texel.x, 0.0);
  vec2 vertical = vec2(0.0, texel.y);
  vec3 center = textureLod(sourceTexture, uv, 0.0).rgb;
  vec3 left = textureLod(sourceTexture, uv - horizontal, 0.0).rgb;
  vec3 top = textureLod(sourceTexture, uv - vertical, 0.0).rgb;
  vec2 delta = vec2(smaaEdges_delta(center, left), smaaEdges_delta(center, top));
  vec2 threshold = vec2(clamp(smaaEdges.threshold, 0.0001, 1.0));
  vec2 edges = step(threshold, delta);
  if (dot(edges, vec2(1.0)) == 0.0) { return vec4(0.0); }
  float right = smaaEdges_delta(center, textureLod(sourceTexture, uv + horizontal, 0.0).rgb);
  float bottom = smaaEdges_delta(center, textureLod(sourceTexture, uv + vertical, 0.0).rgb);
  float farLeft = smaaEdges_delta(left, textureLod(sourceTexture, uv - horizontal * 2.0, 0.0).rgb);
  float farTop = smaaEdges_delta(top, textureLod(sourceTexture, uv - vertical * 2.0, 0.0).rgb);
  float contrast = max(max(max(delta.x, delta.y), max(right, bottom)), max(farLeft, farTop));
  return vec4(edges * step(vec2(0.5 * contrast), delta), 0.0, 0.0);
}
`,
  props: {} as SMAAProps,
  uniformTypes: {threshold: 'f32'},
  defaultUniforms: {threshold: 0.1},
  propTypes: {threshold: {value: 0.1, min: 0.01, max: 0.5}}
} as const satisfies ShaderModule<SMAAProps>;

/** Searches orthogonal edge patterns and reads the reference area and search tables. */
const smaaWeights = {
  name: 'smaaWeights',
  source: /* wgsl */ `
@group(0) @binding(auto) var smaaAreaTexture: texture_2d<f32>;
@group(0) @binding(auto) var smaaAreaTextureSampler: sampler;
@group(0) @binding(auto) var smaaSearchTexture: texture_2d<f32>;
@group(0) @binding(auto) var smaaSearchTextureSampler: sampler;

fn smaaWeights_search(sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, size: vec2f, start: vec2f, direction: vec2f, vertical: bool, positive: bool) -> vec2f {
  var position = start;
  var edges = vec2f(0.0, 1.0);
  for (var stepIndex = 0; stepIndex < 8; stepIndex++) {
    if (edges.y <= 0.8281 || edges.x != 0.0) { break; }
    let sampled = textureSampleLevel(sourceTexture, sourceTextureSampler, position / size, 0.0).rg;
    edges = select(sampled, sampled.gr, vertical);
    position = position + direction * 2.0;
  }
  let side = select(0.0, 33.0, positive);
  let lookup = (edges * vec2f(32.0, -32.0) + vec2f(side + 0.5, 32.5)) / vec2f(64.0, 16.0);
  let correction = 3.25 - (255.0 / 127.0) * textureSampleLevel(smaaSearchTexture, smaaSearchTextureSampler, lookup, 0.0).r;
  return position - direction * correction;
}

fn smaaWeights_area(distance: vec2f, crossing: vec2f) -> vec2f {
  let coordinate = (16.0 * round(4.0 * crossing) + sqrt(abs(round(distance))) + vec2f(0.5)) / vec2f(160.0, 560.0);
  return textureSampleLevel(smaaAreaTexture, smaaAreaTextureSampler, coordinate, 0.0).rg;
}

fn smaaWeights_sampleColor(sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, size: vec2f, uv: vec2f) -> vec4f {
  let pixel = uv * size;
  let edges = textureSampleLevel(sourceTexture, sourceTextureSampler, uv, 0.0).rg;
  var horizontal = vec2f(0.0);
  var vertical = vec2f(0.0);
  if (edges.y > 0.0) {
    let left = smaaWeights_search(sourceTexture, sourceTextureSampler, size, pixel + vec2f(-0.25, -0.125), vec2f(-1.0, 0.0), false, false);
    let right = smaaWeights_search(sourceTexture, sourceTextureSampler, size, pixel + vec2f(1.25, -0.125), vec2f(1.0, 0.0), false, true);
    let crossLeft = textureSampleLevel(sourceTexture, sourceTextureSampler, vec2f(left.x, pixel.y - 0.25) / size, 0.0).r;
    let crossRight = textureSampleLevel(sourceTexture, sourceTextureSampler, vec2f(right.x + 1.0, pixel.y - 0.25) / size, 0.0).r;
    horizontal = smaaWeights_area(vec2f(left.x, right.x) - pixel.xx, vec2f(crossLeft, crossRight));
  }
  if (edges.x > 0.0) {
    let top = smaaWeights_search(sourceTexture, sourceTextureSampler, size, pixel + vec2f(-0.125, -0.25), vec2f(0.0, -1.0), true, false);
    let bottom = smaaWeights_search(sourceTexture, sourceTextureSampler, size, pixel + vec2f(-0.125, 1.25), vec2f(0.0, 1.0), true, true);
    let crossTop = textureSampleLevel(sourceTexture, sourceTextureSampler, vec2f(pixel.x - 0.25, top.y) / size, 0.0).g;
    let crossBottom = textureSampleLevel(sourceTexture, sourceTextureSampler, vec2f(pixel.x - 0.25, bottom.y + 1.0) / size, 0.0).g;
    vertical = smaaWeights_area(vec2f(top.y, bottom.y) - pixel.yy, vec2f(crossTop, crossBottom));
  }
  return vec4f(horizontal, vertical);
}
`,
  fs: /* glsl */ `
uniform sampler2D smaaAreaTexture;
uniform sampler2D smaaSearchTexture;

vec2 smaaWeights_search(sampler2D sourceTexture, vec2 size, vec2 start, vec2 direction, bool vertical, bool positive) {
  vec2 position = start;
  vec2 edges = vec2(0.0, 1.0);
  for (int stepIndex = 0; stepIndex < 8; stepIndex++) {
    if (edges.y <= 0.8281 || edges.x != 0.0) { break; }
    vec2 sampled = textureLod(sourceTexture, position / size, 0.0).rg;
    edges = (vertical ? sampled.gr : sampled);
    position = position + direction * 2.0;
  }
  float side = (positive ? 33.0 : 0.0);
  vec2 lookup = (edges * vec2(32.0, -32.0) + vec2(side + 0.5, 32.5)) / vec2(64.0, 16.0);
  float correction = 3.25 - (255.0 / 127.0) * textureLod(smaaSearchTexture, lookup, 0.0).r;
  return position - direction * correction;
}

vec2 smaaWeights_area(vec2 distance, vec2 crossing) {
  vec2 coordinate = (16.0 * round(4.0 * crossing) + sqrt(abs(round(distance))) + vec2(0.5)) / vec2(160.0, 560.0);
  return textureLod(smaaAreaTexture, coordinate, 0.0).rg;
}

vec4 smaaWeights_sampleColor(sampler2D sourceTexture, vec2 size, vec2 uv) {
  vec2 pixel = uv * size;
  vec2 edges = textureLod(sourceTexture, uv, 0.0).rg;
  vec2 horizontal = vec2(0.0);
  vec2 vertical = vec2(0.0);
  if (edges.y > 0.0) {
    vec2 left = smaaWeights_search(sourceTexture, size, pixel + vec2(-0.25, -0.125), vec2(-1.0, 0.0), false, false);
    vec2 right = smaaWeights_search(sourceTexture, size, pixel + vec2(1.25, -0.125), vec2(1.0, 0.0), false, true);
    float crossLeft = textureLod(sourceTexture, vec2(left.x, pixel.y - 0.25) / size, 0.0).r;
    float crossRight = textureLod(sourceTexture, vec2(right.x + 1.0, pixel.y - 0.25) / size, 0.0).r;
    horizontal = smaaWeights_area(vec2(left.x, right.x) - pixel.xx, vec2(crossLeft, crossRight));
  }
  if (edges.x > 0.0) {
    vec2 top = smaaWeights_search(sourceTexture, size, pixel + vec2(-0.125, -0.25), vec2(0.0, -1.0), true, false);
    vec2 bottom = smaaWeights_search(sourceTexture, size, pixel + vec2(-0.125, 1.25), vec2(0.0, 1.0), true, true);
    float crossTop = textureLod(sourceTexture, vec2(pixel.x - 0.25, top.y) / size, 0.0).g;
    float crossBottom = textureLod(sourceTexture, vec2(pixel.x - 0.25, bottom.y + 1.0) / size, 0.0).g;
    vertical = smaaWeights_area(vec2(top.y, bottom.y) - pixel.yy, vec2(crossTop, crossBottom));
  }
  return vec4(horizontal, vertical);
}
`,
  bindingLayout: [
    {name: 'smaaAreaTexture', group: 0},
    {name: 'smaaSearchTexture', group: 0}
  ]
} as const satisfies ShaderModule;

/** Blends across the dominant edge using the calculated neighborhood weights. */
const smaaBlend = {
  name: 'smaaBlend',
  source: /* wgsl */ `
@group(0) @binding(auto) var smaaBlendWeights: texture_2d<f32>;
@group(0) @binding(auto) var smaaBlendWeightsSampler: sampler;

fn smaaBlend_sampleColor(sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, size: vec2f, uv: vec2f) -> vec4f {
  let texel = vec2f(1.0) / size;
  let center = textureSampleLevel(smaaBlendWeights, smaaBlendWeightsSampler, uv, 0.0);
  let right = textureSampleLevel(smaaBlendWeights, smaaBlendWeightsSampler, uv + vec2f(texel.x, 0.0), 0.0).a;
  let bottom = textureSampleLevel(smaaBlendWeights, smaaBlendWeightsSampler, uv + vec2f(0.0, texel.y), 0.0).g;
  let horizontal = max(right, center.b) > max(bottom, center.r);
  let weights = select(vec2f(bottom, center.r), vec2f(right, center.b), horizontal);
  let sum = weights.x + weights.y;
  if (sum < 0.00001) { return textureSampleLevel(sourceTexture, sourceTextureSampler, uv, 0.0); }
  let axis = select(vec2f(0.0, texel.y), vec2f(texel.x, 0.0), horizontal);
  let color = textureSampleLevel(sourceTexture, sourceTextureSampler, uv, 0.0);
  let positive = textureSampleLevel(sourceTexture, sourceTextureSampler, uv + axis, 0.0);
  let negative = textureSampleLevel(sourceTexture, sourceTextureSampler, uv - axis, 0.0);
  return (weights.x * mix(color, positive, weights.x) +
          weights.y * mix(color, negative, weights.y)) / sum;
}
`,
  fs: /* glsl */ `
uniform sampler2D smaaBlendWeights;

vec4 smaaBlend_sampleColor(sampler2D sourceTexture, vec2 size, vec2 uv) {
  vec2 texel = vec2(1.0) / size;
  vec4 center = textureLod(smaaBlendWeights, uv, 0.0);
  float right = textureLod(smaaBlendWeights, uv + vec2(texel.x, 0.0), 0.0).a;
  float bottom = textureLod(smaaBlendWeights, uv + vec2(0.0, texel.y), 0.0).g;
  bool horizontal = max(right, center.b) > max(bottom, center.r);
  vec2 weights = (horizontal ? vec2(right, center.b) : vec2(bottom, center.r));
  float sum = weights.x + weights.y;
  if (sum < 0.00001) { return textureLod(sourceTexture, uv, 0.0); }
  vec2 axis = (horizontal ? vec2(texel.x, 0.0) : vec2(0.0, texel.y));
  vec4 color = textureLod(sourceTexture, uv, 0.0);
  vec4 positive = textureLod(sourceTexture, uv + axis, 0.0);
  vec4 negative = textureLod(sourceTexture, uv - axis, 0.0);
  return (weights.x * mix(color, positive, weights.x) +
          weights.y * mix(color, negative, weights.y)) / sum;
}
`,
  bindingLayout: [{name: 'smaaBlendWeights', group: 0}]
} as const satisfies ShaderModule;

/**
 * Subpixel Morphological Antialiasing smooths jagged edges in a single frame without motion
 * vectors or history. This SMAA 1× definition uses the orthogonal Medium path.
 * Supply the reference area and search lookup textures as external shader bindings.
 */
export const smaaEffect = {
  name: 'smaa',
  optionDefaults: smaaEdges.defaultUniforms,
  optionUniforms: {smaaEdges: {threshold: {option: 'threshold'}}},
  resources: {
    edges: {
      format: 'rgba8unorm',
      sampler: {
        minFilter: 'linear',
        magFilter: 'linear',
        addressModeU: 'clamp-to-edge',
        addressModeV: 'clamp-to-edge'
      }
    },
    weights: {format: 'rgba8unorm'}
  },
  passes: [
    {kind: 'sample', module: smaaEdges, output: 'edges'},
    {kind: 'sample', module: smaaWeights, inputs: {sourceTexture: 'edges'}, output: 'weights'},
    {
      kind: 'sample',
      module: smaaBlend,
      inputs: {sourceTexture: 'previous', smaaBlendWeights: 'weights'},
      output: 'previous'
    }
  ]
} as const satisfies ConfigurableEffectDefinition<SMAAProps, 'edges' | 'weights'>;
