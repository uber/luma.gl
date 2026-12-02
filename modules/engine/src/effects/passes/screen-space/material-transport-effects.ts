// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {
  ConfigurableEffectDefinition,
  EffectDefinition
} from '../../../api/passes/effect-renderer';
import type {FullscreenEffectModule} from '../../../api/passes/fullscreen-effect-module';
import {taa} from './temporal-antialiasing';

/** Controls for a separable, depth-limited diffuse-lighting blur. */
export type SubsurfaceDiffusionOptions = {
  /** Per-channel diffusion radius in output pixels. */
  radius?: readonly [number, number, number];
  /** Maximum hardware-depth difference between filtered samples. */
  depthThreshold?: number;
};

/** Default skin-like radius and conservative depth threshold. */
const subsurfaceDefaults: SubsurfaceDiffusionOptions = {
  radius: [9, 4, 2],
  depthThreshold: 0.005
};

/** Material-weighted spatial diffusion of the diffuse lighting buffer. */
const subsurfaceDiffusion = {
  name: 'subsurfaceDiffusion',
  bindingLayout: [
    {name: 'depthTexture', group: 0},
    {name: 'diffusionMaskTexture', group: 0},
    {name: 'diffusionOriginalTexture', group: 0}
  ],
  uniformTypes: {
    radius: 'vec3<f32>',
    direction: 'vec2<f32>',
    depthThreshold: 'f32',
    composite: 'f32'
  },
  source: /* wgsl */ `
struct DiffusionUniforms {
  radius: vec3f,
  direction: vec2f,
  depthThreshold: f32,
  composite: f32,
};
@group(0) @binding(auto) var<uniform> subsurfaceDiffusion: DiffusionUniforms;
@group(0) @binding(auto) var depthTexture: texture_depth_2d;
@group(0) @binding(auto) var diffusionMaskTexture: texture_2d<f32>;
@group(0) @binding(auto) var diffusionOriginalTexture: texture_2d<f32>;
@group(0) @binding(auto) var diffusionOriginalTextureSampler: sampler;
fn subsurfaceDiffusion_sampleColor(
  sourceTexture: texture_2d<f32>, sourceSampler: sampler, size: vec2f, uv: vec2f
) -> vec4f {
  let dimensions = vec2i(textureDimensions(depthTexture));
  let center = clamp(vec2i(uv * vec2f(dimensions)), vec2i(0), dimensions - vec2i(1));
  let centerDepth = textureLoad(depthTexture, center, 0);
  let coverage = clamp(textureLoad(diffusionMaskTexture, center, 0).r, 0.0, 1.0);
  let current = textureSampleLevel(sourceTexture, sourceSampler, uv, 0.0);
  if (coverage <= 0.0 || centerDepth >= 1.0) { return current; }
  let maximumRadius = clamp(max(subsurfaceDiffusion.radius.r,
    max(subsurfaceDiffusion.radius.g, subsurfaceDiffusion.radius.b)), 0.0, 32.0);
  if (maximumRadius <= 0.0) { return current; }
  var result = current.rgb * coverage;
  var weights = vec3f(coverage);
  for (var tap = -6; tap <= 6; tap++) {
    if (tap == 0) { continue; }
    let offset = f32(tap) * maximumRadius / 6.0;
    let sampleUv = clamp(uv + subsurfaceDiffusion.direction * offset / size, vec2f(0.0), vec2f(1.0));
    let coordinate = clamp(vec2i(sampleUv * vec2f(dimensions)), vec2i(0), dimensions - vec2i(1));
    let depth = textureLoad(depthTexture, coordinate, 0);
    let mask = clamp(textureLoad(diffusionMaskTexture, coordinate, 0).r, 0.0, 1.0);
    if (depth >= 1.0 || abs(depth - centerDepth) > subsurfaceDiffusion.depthThreshold || mask <= 0.0) {
      continue;
    }
    let distance = offset / max(subsurfaceDiffusion.radius / 3.0, vec3f(0.001));
    let weight = exp(-0.5 * distance * distance) * mask;
    result += textureSampleLevel(sourceTexture, sourceSampler, sampleUv, 0.0).rgb * weight;
    weights += weight;
  }
  let filtered = result / weights;
  if (subsurfaceDiffusion.composite > 0.5) {
    let original = textureSampleLevel(diffusionOriginalTexture, diffusionOriginalTextureSampler, uv, 0.0);
    return vec4f(mix(original.rgb, filtered, coverage), original.a);
  }
  return vec4f(filtered, current.a);
}
`
} as const satisfies FullscreenEffectModule;

/**
 * Diffuses linear diffuse lighting before specular is added.
 * Supply matching screen-sized hardware depth and a red-channel diffusion mask.
 * Use separate runs for materials that need different diffusion profiles.
 */
export const subsurfaceDiffusionEffect = {
  name: 'subsurfaceDiffusion',
  optionDefaults: subsurfaceDefaults,
  optionUniforms: {
    subsurfaceDiffusion: {radius: {option: 'radius'}, depthThreshold: {option: 'depthThreshold'}}
  },
  resources: {horizontal: {}},
  passes: [
    {
      kind: 'sample',
      module: subsurfaceDiffusion,
      inputs: {sourceTexture: 'previous', diffusionOriginalTexture: 'previous'},
      uniforms: {direction: [1, 0], composite: 0},
      output: 'horizontal'
    },
    {
      kind: 'sample',
      module: subsurfaceDiffusion,
      inputs: {sourceTexture: 'horizontal', diffusionOriginalTexture: 'previous'},
      uniforms: {direction: [0, 1], composite: 1},
      output: 'previous'
    }
  ]
} as const satisfies ConfigurableEffectDefinition<SubsurfaceDiffusionOptions, 'horizontal'>;

/** Temporal filtering parameters for linear radiance or scalar visibility. */
export type TemporalDenoiseOptions = {
  /** Contribution of valid history after neighborhood clipping. */
  historyWeight?: number;
  /** Maximum hardware-depth difference for valid reprojection. */
  depthThreshold?: number;
};

/** Defaults for the shared temporal accumulation kernel. */
const temporalDenoiseDefaults: TemporalDenoiseOptions = {
  historyWeight: 0.9,
  depthThreshold: 0.01
};

/**
 * Accumulates a screen-aligned RGB signal using the shared TAA reprojection
 * kernel. Pass noisy reflection radiance or pack scalar visibility into RGB.
 * The color history uses the renderer's working format. Alpha is current-frame
 * metadata. Supply velocity and depth each frame and reset on cuts or resize.
 */
export const temporalDenoiseEffect = {
  ...taa,
  name: 'temporalDenoise',
  optionDefaults: temporalDenoiseDefaults,
  optionUniforms: {
    taaResolve: {
      historyWeight: {option: 'historyWeight'},
      depthThreshold: {option: 'depthThreshold'}
    }
  }
} as const satisfies ConfigurableEffectDefinition<
  TemporalDenoiseOptions,
  'taaHistoryColor' | 'taaHistoryDepth'
>;

/** Composites a screen-space signal with separately produced fallback radiance. */
const hybridReflections = {
  name: 'hybridReflections',
  bindingLayout: [
    {name: 'screenReflectionTexture', group: 0},
    {name: 'fallbackReflectionTexture', group: 0}
  ],
  source: /* wgsl */ `
@group(0) @binding(auto) var screenReflectionTexture: texture_2d<f32>;
@group(0) @binding(auto) var screenReflectionTextureSampler: sampler;
@group(0) @binding(auto) var fallbackReflectionTexture: texture_2d<f32>;
@group(0) @binding(auto) var fallbackReflectionTextureSampler: sampler;
fn hybridReflections_filterColor_ext(color: vec4f, size: vec2f, uv: vec2f) -> vec4f {
  let screen = textureSample(screenReflectionTexture, screenReflectionTextureSampler, uv);
  let fallback = textureSample(fallbackReflectionTexture, fallbackReflectionTextureSampler, uv).rgb;
  return vec4f(color.rgb + mix(fallback, screen.rgb, clamp(screen.a, 0.0, 1.0)), color.a);
}
`,
  fs: /* glsl */ `
uniform sampler2D screenReflectionTexture;
uniform sampler2D fallbackReflectionTexture;
vec4 hybridReflections_filterColor_ext(vec4 color, vec2 size, vec2 uv) {
  vec4 screen = texture(screenReflectionTexture, uv);
  vec3 fallback = texture(fallbackReflectionTexture, uv).rgb;
  return vec4(color.rgb + mix(fallback, screen.rgb, clamp(screen.a, 0.0, 1.0)), color.a);
}
`
} as const satisfies FullscreenEffectModule;

/**
 * Adds hybrid reflected radiance to linear scene color. Screen-space hits
 * carry unweighted reflected RGB and confidence in alpha. A probe or
 * offscreen tracing stage supplies an already shaded fallback at screen UVs.
 */
export const hybridReflectionsEffect = {
  name: 'hybridReflections',
  passes: [{kind: 'filter', module: hybridReflections, output: 'previous'}]
} as const satisfies EffectDefinition<never>;
