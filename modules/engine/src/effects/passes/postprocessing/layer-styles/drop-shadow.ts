// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** Options for styling a layer with a shadow derived from its alpha. */
export type DropShadowProps = {
  /** Blur radius in source pixels. Zero gives a hard edge. Defaults to twelve. */
  radius?: number;
  /** Shadow translation in texture coordinates, in source pixels. Defaults to [6, 6]. */
  offset?: readonly [horizontal: number, vertical: number];
  /** Shadow opacity from zero to one. Defaults to 0.55. */
  opacity?: number;
  /** Shadow RGB in the source color encoding. Defaults to black. */
  color?: readonly [red: number, green: number, blue: number];
};

/** Default parameters shared by the effect and its shader stages. */
const DEFAULTS = {radius: 12, offset: [6, 6], opacity: 0.55, color: [0, 0, 0]} as const;

/** Blurs alpha along the direction supplied by the current pass. */
const blurModule = {
  name: 'dropShadowBlur',
  source: /* wgsl */ `
struct dropShadowBlurUniforms {
  direction: vec2f,
  radius: f32,
};
@group(0) @binding(auto) var<uniform> dropShadowBlur: dropShadowBlurUniforms;

fn dropShadowBlur_readAlpha(image: texture_2d<f32>, imageSampler: sampler, coordinate: vec2f) -> f32 {
  if (any(coordinate < vec2f(0.0)) || any(coordinate > vec2f(1.0))) { return 0.0; }
  return textureSampleLevel(image, imageSampler, coordinate, 0.0).a;
}

fn dropShadowBlur_sampleColor(sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let step = dropShadowBlur.direction * max(dropShadowBlur.radius, 0.0) * 0.5 / texSize;
  let alpha = (
    dropShadowBlur_readAlpha(sourceTexture, sourceTextureSampler, texCoord - 2.0 * step)
    + 4.0 * dropShadowBlur_readAlpha(sourceTexture, sourceTextureSampler, texCoord - step)
    + 6.0 * dropShadowBlur_readAlpha(sourceTexture, sourceTextureSampler, texCoord)
    + 4.0 * dropShadowBlur_readAlpha(sourceTexture, sourceTextureSampler, texCoord + step)
    + dropShadowBlur_readAlpha(sourceTexture, sourceTextureSampler, texCoord + 2.0 * step)
  ) / 16.0;
  return vec4f(0.0, 0.0, 0.0, alpha);
}
`,
  fs: /* glsl */ `
layout(std140) uniform dropShadowBlurUniforms {
  vec2 direction;
  float radius;
} dropShadowBlur;

float dropShadowBlur_readAlpha(sampler2D image, vec2 coordinate) {
  if (any(lessThan(coordinate, vec2(0.0))) || any(greaterThan(coordinate, vec2(1.0)))) { return 0.0; }
  return textureLod(image, coordinate, 0.0).a;
}

vec4 dropShadowBlur_sampleColor(sampler2D sourceTexture, vec2 texSize, vec2 texCoord) {
  vec2 step = dropShadowBlur.direction * max(dropShadowBlur.radius, 0.0) * 0.5 / texSize;
  float alpha = (
    dropShadowBlur_readAlpha(sourceTexture, texCoord - 2.0 * step)
    + 4.0 * dropShadowBlur_readAlpha(sourceTexture, texCoord - step)
    + 6.0 * dropShadowBlur_readAlpha(sourceTexture, texCoord)
    + 4.0 * dropShadowBlur_readAlpha(sourceTexture, texCoord + step)
    + dropShadowBlur_readAlpha(sourceTexture, texCoord + 2.0 * step)
  ) / 16.0;
  return vec4(0.0, 0.0, 0.0, alpha);
}
`,
  uniformTypes: {direction: 'vec2<f32>', radius: 'f32'},
  defaultUniforms: {direction: [1, 0], radius: DEFAULTS.radius}
} as const satisfies ShaderModule;

/** Composites the translated shadow behind the straight-alpha input. */
const compositeModule = {
  name: 'dropShadow',
  source: /* wgsl */ `
struct dropShadowUniforms {
  color: vec3f,
  opacity: f32,
  offset: vec2f,
};
@group(0) @binding(auto) var<uniform> dropShadow: dropShadowUniforms;
@group(0) @binding(auto) var dropShadowMask: texture_2d<f32>;
@group(0) @binding(auto) var dropShadowMaskSampler: sampler;

fn dropShadow_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let coordinate = texCoord - dropShadow.offset / texSize;
  if (any(coordinate < vec2f(0.0)) || any(coordinate > vec2f(1.0))) { return color; }
  let mask = textureSampleLevel(dropShadowMask, dropShadowMaskSampler, coordinate, 0.0).a;
  let shadowAlpha = mask * clamp(dropShadow.opacity, 0.0, 1.0) * (1.0 - color.a);
  if (shadowAlpha == 0.0) { return color; }
  let alpha = color.a + shadowAlpha;
  let rgb = (color.rgb * color.a + dropShadow.color * shadowAlpha) / max(alpha, 0.000001);
  return vec4f(rgb, alpha);
}
`,
  fs: /* glsl */ `
layout(std140) uniform dropShadowUniforms {
  vec3 color;
  float opacity;
  vec2 offset;
} dropShadow;
uniform sampler2D dropShadowMask;

vec4 dropShadow_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  vec2 coordinate = texCoord - dropShadow.offset / texSize;
  if (any(lessThan(coordinate, vec2(0.0))) || any(greaterThan(coordinate, vec2(1.0)))) { return color; }
  float mask = textureLod(dropShadowMask, coordinate, 0.0).a;
  float shadowAlpha = mask * clamp(dropShadow.opacity, 0.0, 1.0) * (1.0 - color.a);
  if (shadowAlpha == 0.0) { return color; }
  float alpha = color.a + shadowAlpha;
  vec3 rgb = (color.rgb * color.a + dropShadow.color * shadowAlpha) / max(alpha, 0.000001);
  return vec4(rgb, alpha);
}
`,
  props: {} as Omit<DropShadowProps, 'radius'>,
  uniformTypes: {color: 'vec3<f32>', opacity: 'f32', offset: 'vec2<f32>'},
  defaultUniforms: {color: DEFAULTS.color, opacity: DEFAULTS.opacity, offset: DEFAULTS.offset},
  propTypes: {
    color: {value: DEFAULTS.color, min: 0, max: 1},
    opacity: {value: DEFAULTS.opacity, min: 0, max: 1},
    offset: {value: DEFAULTS.offset, softMin: -48, softMax: 48}
  },
  bindingLayout: [
    {name: 'dropShadowMask', group: 0},
    {name: 'dropShadowMaskSampler', group: 0}
  ]
} as const satisfies ShaderModule<Omit<DropShadowProps, 'radius'>>;

/** Portable alpha target with linear sampling for fractional offsets. */
const MASK = {
  format: 'rgba8unorm',
  sampler: {
    minFilter: 'linear',
    magFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge'
  }
} as const;

/**
 * Blurs the source alpha horizontally and vertically, then composites the
 * translated shadow behind the source. Supply straight-alpha color with room
 * around the layer for the shadow. The returned image uses straight alpha.
 * Set the per-frame radius through `uniforms.dropShadowBlur.radius`, and
 * set the remaining per-frame controls through `uniforms.dropShadow`.
 */
export const dropShadowEffect = {
  name: compositeModule.name,
  resources: {horizontal: MASK, mask: MASK},
  optionDefaults: DEFAULTS,
  optionUniforms: {
    dropShadowBlur: {radius: {option: 'radius'}},
    dropShadow: {offset: {option: 'offset'}, opacity: {option: 'opacity'}, color: {option: 'color'}}
  },
  passes: [
    {kind: 'sample', module: blurModule, output: 'horizontal'},
    {
      kind: 'sample',
      module: blurModule,
      inputs: {sourceTexture: 'horizontal'},
      uniforms: {direction: [0, 1]},
      output: 'mask'
    },
    {
      kind: 'filter',
      module: compositeModule,
      inputs: {sourceTexture: 'previous', dropShadowMask: 'mask'},
      output: 'previous'
    }
  ]
} as const satisfies ConfigurableEffectDefinition<DropShadowProps, 'horizontal' | 'mask'>;
