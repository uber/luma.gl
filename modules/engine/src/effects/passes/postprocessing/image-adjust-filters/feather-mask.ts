// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {
  ConfigurableEffectDefinition,
  EffectDefinition
} from '../../../../passes/effect-renderer';
import type {FullscreenEffectModule} from '../../../../passes/fullscreen-effect-module';
import {DETAIL_RESOURCES, makeDetailBlurPasses} from '../detail/detail-blur';

/** Feather radius in output pixels. Zero preserves the original coverage. */
export type FeatherMaskProps = {radius?: number};

/** Packs coverage into opaque grayscale so straight mask values survive the Gaussian passes. */
const maskCoverage = {
  name: 'maskCoverage',
  source: /* wgsl */ `
fn maskCoverage_filterColor_ext(color: vec4f, size: vec2f, uv: vec2f) -> vec4f {
  return vec4f(vec3f(clamp(color.r, 0.0, 1.0)), 1.0);
}
`,
  fs: /* glsl */ `
vec4 maskCoverage_filterColor_ext(vec4 color, vec2 size, vec2 uv) {
  return vec4(vec3(clamp(color.r, 0.0, 1.0)), 1.0);
}
`,
  passes: [{filter: true}]
} as const satisfies FullscreenEffectModule;

/** Horizontal and vertical coverage blur share the standard Gaussian kernel. */
const blurPasses = makeDetailBlurPasses('featherMaskBlur', 8);

/** Default feather radius with a public numeric option type. */
const featherMaskDefaults: FeatherMaskProps = {radius: 8};

/** Feathers a red-channel coverage texture, returning opaque grayscale for reuse. */
export const featherMaskEffect = {
  name: 'featherMask',
  optionDefaults: featherMaskDefaults,
  optionUniforms: {[blurPasses[0].module.name]: {radius: {option: 'radius'}}},
  resources: {mask: DETAIL_RESOURCES.horizontal, horizontal: DETAIL_RESOURCES.horizontal},
  passes: [
    {kind: 'filter', module: maskCoverage, output: 'mask'},
    {...blurPasses[0], inputs: {sourceTexture: 'mask'}},
    {...blurPasses[1], output: 'previous'}
  ]
} as const satisfies ConfigurableEffectDefinition<FeatherMaskProps, 'mask' | 'horizontal'>;

/** Mixes the original and adjusted images using independent mask coverage. */
const maskedAdjustment = {
  name: 'maskedAdjustment',
  bindingLayout: [
    {name: 'originalTexture', group: 0},
    {name: 'maskTexture', group: 0}
  ],
  source: /* wgsl */ `
@group(0) @binding(auto) var originalTexture: texture_2d<f32>;
@group(0) @binding(auto) var originalTextureSampler: sampler;
@group(0) @binding(auto) var maskTexture: texture_2d<f32>;
@group(0) @binding(auto) var maskTextureSampler: sampler;
fn maskedAdjustment_filterColor_ext(adjusted: vec4f, size: vec2f, uv: vec2f) -> vec4f {
  let originalSize = vec2f(textureDimensions(originalTexture));
  let ratio = (originalSize.x * size.y) / (originalSize.y * size.x);
  let scale = max(vec2f(ratio, 1.0 / ratio), vec2f(1.0));
  let originalUv = (uv - vec2f(0.5)) / scale + vec2f(0.5);
  let original = textureSample(originalTexture, originalTextureSampler, originalUv);
  let coverage = clamp(textureSample(maskTexture, maskTextureSampler, uv).r, 0.0, 1.0);
  return mix(original, adjusted, coverage);
}
`,
  fs: /* glsl */ `
uniform sampler2D originalTexture;
uniform sampler2D maskTexture;
vec4 maskedAdjustment_filterColor_ext(vec4 adjusted, vec2 size, vec2 uv) {
  vec2 originalSize = vec2(textureSize(originalTexture, 0));
  float ratio = (originalSize.x * size.y) / (originalSize.y * size.x);
  vec2 scale = max(vec2(ratio, 1.0 / ratio), vec2(1.0));
  vec2 originalUv = (uv - 0.5) / scale + 0.5;
  vec4 original = texture(originalTexture, originalUv);
  float coverage = clamp(texture(maskTexture, uv).r, 0.0, 1.0);
  return mix(original, adjusted, coverage);
}
`,
  passes: [{filter: true}]
} as const satisfies FullscreenEffectModule;

/**
 * Applies the current color chain through a borrowed red-channel mask.
 * Place after the adjustments. Zero coverage returns the stack input and one
 * returns the adjusted color. Both must share a color space and alpha convention.
 */
export const maskedAdjustmentEffect = {
  name: 'maskedAdjustment',
  passes: [
    {
      kind: 'filter',
      module: maskedAdjustment,
      inputs: {sourceTexture: 'previous', originalTexture: 'original'},
      output: 'previous'
    }
  ]
} as const satisfies EffectDefinition<never>;
