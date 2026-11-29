// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../passes/effect-renderer';
import {
  DETAIL_BINDINGS,
  DETAIL_BLUR_PASSES,
  DETAIL_COMPOSITE_INPUTS,
  DETAIL_GLSL,
  DETAIL_RESOURCES,
  DETAIL_WGSL,
  type DetailTarget
} from './detail-blur';

/** Controls for local luminance contrast. */
export type LocalContrastProps = {
  /** Gaussian radius in source pixels, from zero to 32. Defaults to 24. */
  radius?: number;
  /** Strength from zero to one. Defaults to 0.5. */
  strength?: number;
};

/** Default broad blur footprint in source pixels. */
const LOCAL_CONTRAST_RADIUS = 24;

/** Adds a common luminance delta to RGB without perturbing coverage edges. */
const module = {
  name: 'localContrast',
  source: /* wgsl */ `
${DETAIL_WGSL}
struct localContrastUniforms { strength: f32 };
@group(0) @binding(auto) var<uniform> localContrast: localContrastUniforms;

fn localContrast_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let blurred = readDetailBlur(texCoord);
  if (color.a <= 0.0 || abs(blurred.a - color.a) > 0.004) { return color; }
  let difference = dot(color.rgb - blurred.rgb, vec3f(0.2126, 0.7152, 0.0722));
  let adjusted = color.rgb + vec3f(difference * clamp(localContrast.strength, 0.0, 1.0));
  return vec4f(clamp(adjusted, vec3f(0.0), vec3f(1.0)), color.a);
}
`,
  fs: /* glsl */ `
${DETAIL_GLSL}
layout(std140) uniform localContrastUniforms { float strength; } localContrast;

vec4 localContrast_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  vec4 blurred = readDetailBlur(texCoord);
  if (color.a <= 0.0 || abs(blurred.a - color.a) > 0.004) { return color; }
  float difference = dot(color.rgb - blurred.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 adjusted = color.rgb + difference * clamp(localContrast.strength, 0.0, 1.0);
  return vec4(clamp(adjusted, 0.0, 1.0), color.a);
}
`,
  props: {} as Pick<LocalContrastProps, 'strength'>,
  uniformTypes: {strength: 'f32'},
  defaultUniforms: {strength: 0.5},
  propTypes: {strength: {value: 0.5, min: 0, max: 1}},
  bindingLayout: DETAIL_BINDINGS
} as const satisfies ShaderModule<Pick<LocalContrastProps, 'strength'>>;

/** Enhances normalized RGB contrast relative to blurred local luminance. */
export const localContrastEffect = {
  name: module.name,
  optionDefaults: {...module.defaultUniforms, radius: LOCAL_CONTRAST_RADIUS},
  optionUniforms: {
    detailGaussianBlur: {radius: {option: 'radius'}},
    localContrast: {strength: {option: 'strength'}}
  },
  resources: DETAIL_RESOURCES,
  passes: [
    {
      ...DETAIL_BLUR_PASSES[0],
      uniforms: {...DETAIL_BLUR_PASSES[0].uniforms, radius: LOCAL_CONTRAST_RADIUS}
    },
    {
      ...DETAIL_BLUR_PASSES[1],
      uniforms: {...DETAIL_BLUR_PASSES[1].uniforms, radius: LOCAL_CONTRAST_RADIUS}
    },
    {kind: 'filter', module, inputs: DETAIL_COMPOSITE_INPUTS, output: 'previous'}
  ]
} as const satisfies ConfigurableEffectDefinition<LocalContrastProps, DetailTarget>;
