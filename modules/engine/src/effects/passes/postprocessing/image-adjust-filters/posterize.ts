// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** Options for color posterization. */
export type PosterizeProps = {
  /** RGB levels per channel, including black and white. Rounded and clamped to 2–256. Defaults to five. */
  levels?: number;
};

/** Quantizes RGB to evenly spaced finite values in the source encoding. */
const module = {
  name: 'posterize',
  source: /* wgsl */ `
struct posterizeUniforms { levels: f32 };
@group(0) @binding(auto) var<uniform> posterize: posterizeUniforms;

fn posterize_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let intervals = clamp(floor(posterize.levels + 0.5), 2.0, 256.0) - 1.0;
  let quantized = floor(clamp(color.rgb, vec3f(0.0), vec3f(1.0)) * intervals + 0.5);
  return vec4f(quantized / intervals, color.a);
}
`,
  fs: /* glsl */ `
layout(std140) uniform posterizeUniforms { float levels; } posterize;

vec4 posterize_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  float intervals = clamp(floor(posterize.levels + 0.5), 2.0, 256.0) - 1.0;
  vec3 quantized = floor(clamp(color.rgb, 0.0, 1.0) * intervals + 0.5);
  return vec4(quantized / intervals, color.a);
}
`,
  props: {} as PosterizeProps,
  uniformTypes: {levels: 'f32'},
  defaultUniforms: {levels: 5},
  propTypes: {levels: {value: 5, min: 2, max: 256, softMax: 16}}
} as const satisfies ShaderModule<PosterizeProps>;

/**
 * Rounds each normalized RGB channel to the nearest of a fixed number
 * of evenly spaced levels. Preserves alpha and uses the input RGB
 * encoding directly. Apply after tone mapping to posterize display color.
 */
export const posterizeEffect = {
  name: module.name,
  optionDefaults: module.defaultUniforms,
  optionUniforms: {posterize: {levels: {option: 'levels'}}},
  passes: [{kind: 'filter', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<PosterizeProps, never>;
