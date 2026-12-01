// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';
import {
  DETAIL_BINDINGS,
  DETAIL_COMPOSITE_INPUTS,
  DETAIL_GLSL,
  DETAIL_RADIUS,
  DETAIL_RESOURCES,
  DETAIL_WGSL,
  makeDetailBlurPasses,
  type DetailTarget
} from './detail-blur';

/** Gaussian passes with uniforms scoped to this effect. */
const blurPasses = makeDetailBlurPasses('highPassBlur', DETAIL_RADIUS);

/** Controls for generating a visible detail layer. */
export type HighPassProps = {
  /** Gaussian radius in source pixels, from zero to 32. Defaults to eight. */
  radius?: number;
  /** Gain of the extracted detail. Defaults to one. */
  gain?: number;
  /** Output value for constant input regions. Defaults to 0.5. */
  bias?: number;
};

/** Controls used by the final detail visualization pass. */
type HighPassUniforms = Omit<HighPassProps, 'radius'>;

/** Encodes signed high-frequency detail around a neutral RGB value. */
const module = {
  name: 'highPass',
  source: /* wgsl */ `
${DETAIL_WGSL}
struct highPassUniforms { gain: f32, bias: f32 };
@group(0) @binding(auto) var<uniform> highPass: highPassUniforms;

fn highPass_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let blurred = readDetailBlur(texCoord);
  let difference = color.rgb - blurred.rgb;
  let covered = color.a > 0.0 && abs(blurred.a - color.a) <= 0.004;
  let adjusted = vec3f(highPass.bias) + select(vec3f(0.0), difference, covered) * max(0.0, highPass.gain);
  return vec4f(clamp(adjusted, vec3f(0.0), vec3f(1.0)), color.a);
}
`,
  fs: /* glsl */ `
${DETAIL_GLSL}
layout(std140) uniform highPassUniforms { float gain; float bias; } highPass;

vec4 highPass_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  vec4 blurred = readDetailBlur(texCoord);
  vec3 difference = color.rgb - blurred.rgb;
  bool covered = color.a > 0.0 && abs(blurred.a - color.a) <= 0.004;
  vec3 adjusted = vec3(highPass.bias) + (covered ? difference : vec3(0.0)) * max(0.0, highPass.gain);
  return vec4(clamp(adjusted, 0.0, 1.0), color.a);
}
`,
  props: {} as HighPassUniforms,
  uniformTypes: {gain: 'f32', bias: 'f32'},
  defaultUniforms: {gain: 1, bias: 0.5},
  propTypes: {gain: {value: 1, min: 0, softMax: 4}, bias: {value: 0.5, min: 0, max: 1}},
  bindingLayout: DETAIL_BINDINGS
} as const satisfies ShaderModule<HighPassUniforms>;

/**
 * Outputs the detail band of normalized RGB. Constant areas become neutral
 * gray by default, and detail above or below the local average becomes
 * brighter or darker. The original alpha is retained.
 */
export const highPassEffect = {
  name: module.name,
  optionDefaults: {...module.defaultUniforms, radius: DETAIL_RADIUS},
  optionUniforms: {
    [blurPasses[0].module.name]: {radius: {option: 'radius'}},
    highPass: {gain: {option: 'gain'}, bias: {option: 'bias'}}
  },
  resources: DETAIL_RESOURCES,
  passes: [
    ...blurPasses,
    {kind: 'filter', module, inputs: DETAIL_COMPOSITE_INPUTS, output: 'previous'}
  ]
} as const satisfies ConfigurableEffectDefinition<HighPassProps, DetailTarget>;
