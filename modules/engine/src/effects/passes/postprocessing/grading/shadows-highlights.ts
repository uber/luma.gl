// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';
import type {EffectResource} from '../../../../api/passes/fullscreen-effect-module';
import {gaussianBlur} from '../image-blur-filters/gaussianblur';

/** Numeric shadow and highlight controls. */
type TonalUniforms = {
  /** Amount to lift the shadows, from zero to one. Defaults to zero. */
  shadows?: number;
  /** Amount to reduce highlights, from zero to one. Defaults to zero. */
  highlights?: number;
  /** Weighted luma range influenced by the shadow control, from zero to one. */
  shadowWidth?: number;
  /** Weighted luma range influenced by the highlight control, from zero to one. */
  highlightWidth?: number;
};

/** Options for locally guided shadow and highlight recovery. */
export type ShadowsHighlightsProps = TonalUniforms & {
  /** Radius of local luminance smoothing in half-resolution texels. Defaults to eight. */
  radius?: number;
};

/** Identity adjustment and its default tonal ranges. */
const TONAL_DEFAULTS = {shadows: 0, highlights: 0, shadowWidth: 0.4, highlightWidth: 0.4};

/** The luma guide owns a uniform namespace independent of standalone Gaussian blur. */
const lumaGuideBlur = {
  ...gaussianBlur,
  name: 'lumaGuideBlur',
  source: gaussianBlur.source.replaceAll('gaussianBlur', 'lumaGuideBlur'),
  fs: gaussianBlur.fs.replaceAll('gaussianBlur', 'lumaGuideBlur')
} as const;

/** Default guide radius in half-resolution texels. */
const DEFAULT_RADIUS = 8;

/** Half-resolution texture sampling that remains portable across both backends. */
const GUIDE_TARGET = {
  format: 'rgba8unorm',
  scale: [0.5, 0.5],
  sampler: {minFilter: 'linear', magFilter: 'linear'}
} as const satisfies EffectResource;

/** Captures Rec. 709-weighted luma in the input encoding. */
const lumaModule = {
  name: 'shadowsHighlightsLuma',
  source: /* wgsl */ `
fn shadowsHighlightsLuma_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let luma = dot(clamp(color.rgb, vec3f(0.0), vec3f(1.0)), vec3f(0.2126, 0.7152, 0.0722));
  return vec4f(vec3f(luma), 1.0);
}
`,
  fs: /* glsl */ `
vec4 shadowsHighlightsLuma_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  float luma = dot(clamp(color.rgb, 0.0, 1.0), vec3(0.2126, 0.7152, 0.0722));
  return vec4(vec3(luma), 1.0);
}
`
} as const satisfies ShaderModule;

/** Maps the blurred guide to separate shadow and highlight weights. */
const tonalModule = {
  name: 'shadowsHighlights',
  source: /* wgsl */ `
struct shadowsHighlightsUniforms {
  shadows: f32,
  highlights: f32,
  shadowWidth: f32,
  highlightWidth: f32,
};
@group(0) @binding(auto) var<uniform> shadowsHighlights: shadowsHighlightsUniforms;
@group(0) @binding(auto) var localLuma: texture_2d<f32>;
@group(0) @binding(auto) var localLumaSampler: sampler;

fn shadowsHighlights_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let luma = textureSampleLevel(localLuma, localLumaSampler, texCoord, 0.0).r;
  let shadows = 1.0 - smoothstep(0.0, clamp(shadowsHighlights.shadowWidth, 0.001, 1.0), luma);
  let highlights = smoothstep(1.0 - clamp(shadowsHighlights.highlightWidth, 0.001, 1.0), 1.0, luma);
  let amount = shadows * clamp(shadowsHighlights.shadows, 0.0, 1.0)
    - highlights * clamp(shadowsHighlights.highlights, 0.0, 1.0);
  let lifted = mix(color.rgb, vec3f(1.0), max(amount, 0.0));
  return vec4f(lifted * (1.0 + min(amount, 0.0)), color.a);
}
`,
  fs: /* glsl */ `
layout(std140) uniform shadowsHighlightsUniforms {
  float shadows;
  float highlights;
  float shadowWidth;
  float highlightWidth;
} shadowsHighlights;
uniform sampler2D localLuma;

vec4 shadowsHighlights_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  float luma = textureLod(localLuma, texCoord, 0.0).r;
  float shadows = 1.0 - smoothstep(0.0, clamp(shadowsHighlights.shadowWidth, 0.001, 1.0), luma);
  float highlights = smoothstep(1.0 - clamp(shadowsHighlights.highlightWidth, 0.001, 1.0), 1.0, luma);
  float amount = shadows * clamp(shadowsHighlights.shadows, 0.0, 1.0)
    - highlights * clamp(shadowsHighlights.highlights, 0.0, 1.0);
  vec3 lifted = mix(color.rgb, vec3(1.0), max(amount, 0.0));
  return vec4(lifted * (1.0 + min(amount, 0.0)), color.a);
}
`,
  props: {} as TonalUniforms,
  uniformTypes: {shadows: 'f32', highlights: 'f32', shadowWidth: 'f32', highlightWidth: 'f32'},
  defaultUniforms: TONAL_DEFAULTS,
  propTypes: {
    shadows: {value: TONAL_DEFAULTS.shadows, min: 0, max: 1},
    highlights: {value: TONAL_DEFAULTS.highlights, min: 0, max: 1},
    shadowWidth: {value: TONAL_DEFAULTS.shadowWidth, min: 0, max: 1},
    highlightWidth: {value: TONAL_DEFAULTS.highlightWidth, min: 0, max: 1}
  },
  bindingLayout: [
    {name: 'localLuma', group: 0},
    {name: 'localLumaSampler', group: 0}
  ]
} as const satisfies ShaderModule<TonalUniforms>;

/**
 * Lifts dark regions or reduces bright regions using a blurred luminance guide.
 * Works on normalized RGB and preserves alpha. The guide makes each adjustment
 * depend on the neighborhood while the final pass retains the full-resolution
 * image detail. Use after tone mapping for display color.
 */
export const shadowsHighlightsEffect = {
  name: tonalModule.name,
  optionDefaults: {...TONAL_DEFAULTS, radius: DEFAULT_RADIUS},
  optionUniforms: {
    lumaGuideBlur: {radius: {option: 'radius'}},
    shadowsHighlights: {
      shadows: {option: 'shadows'},
      highlights: {option: 'highlights'},
      shadowWidth: {option: 'shadowWidth'},
      highlightWidth: {option: 'highlightWidth'}
    }
  },
  resources: {luma: GUIDE_TARGET, horizontal: GUIDE_TARGET, guide: GUIDE_TARGET},
  passes: [
    {kind: 'filter', module: lumaModule, output: 'luma'},
    {
      kind: 'sample',
      module: lumaGuideBlur,
      inputs: {sourceTexture: 'luma'},
      uniforms: {delta: [1, 0], radius: DEFAULT_RADIUS},
      output: 'horizontal'
    },
    {
      kind: 'sample',
      module: lumaGuideBlur,
      inputs: {sourceTexture: 'horizontal'},
      uniforms: {delta: [0, 1], radius: DEFAULT_RADIUS},
      output: 'guide'
    },
    {
      kind: 'filter',
      module: tonalModule,
      inputs: {sourceTexture: 'previous', localLuma: 'guide'},
      output: 'previous'
    }
  ]
} as const satisfies ConfigurableEffectDefinition<
  ShadowsHighlightsProps,
  'luma' | 'horizontal' | 'guide'
>;
