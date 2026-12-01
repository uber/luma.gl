// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** Per-channel RGB control. */
type ColorChannels = readonly [red: number, green: number, blue: number];

/** Options for the lift, gamma, and gain stages, in that order. */
export type LiftGammaGainProps = {
  /** Shadow offsets that taper to zero at white. Defaults to [0, 0, 0]. */
  lift?: ColorChannels;
  /** Positive gamma. Values greater than one brighten midtones. Defaults to [1, 1, 1]. */
  gamma?: ColorChannels;
  /** Nonnegative scale applied after gamma. Defaults to [1, 1, 1]. */
  gain?: ColorChannels;
};

/** Identity grade for all three channels. */
const DEFAULTS = {lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1]} as const;

/** Applies signed power for gamma so negative scene values retain their sign. */
const module = {
  name: 'liftGammaGain',
  source: /* wgsl */ `
struct liftGammaGainUniforms { lift: vec3f, gamma: vec3f, gain: vec3f };
@group(0) @binding(auto) var<uniform> liftGammaGain: liftGammaGainUniforms;

fn liftGammaGain_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let lifted = color.rgb + liftGammaGain.lift * (1.0 - clamp(color.rgb, vec3f(0.0), vec3f(1.0)));
  let adjusted = sign(lifted) * pow(abs(lifted), 1.0 / max(liftGammaGain.gamma, vec3f(0.01)));
  return vec4f(adjusted * max(liftGammaGain.gain, vec3f(0.0)), color.a);
}
`,
  fs: /* glsl */ `
layout(std140) uniform liftGammaGainUniforms { vec3 lift; vec3 gamma; vec3 gain; } liftGammaGain;

vec4 liftGammaGain_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  vec3 lifted = color.rgb + liftGammaGain.lift * (1.0 - clamp(color.rgb, 0.0, 1.0));
  vec3 adjusted = sign(lifted) * pow(abs(lifted), 1.0 / max(liftGammaGain.gamma, vec3(0.01)));
  return vec4(adjusted * max(liftGammaGain.gain, vec3(0.0)), color.a);
}
`,
  props: {} as LiftGammaGainProps,
  uniformTypes: {lift: 'vec3<f32>', gamma: 'vec3<f32>', gain: 'vec3<f32>'},
  defaultUniforms: DEFAULTS,
  propTypes: {
    lift: {value: DEFAULTS.lift, softMin: -0.5, softMax: 0.5},
    gamma: {value: DEFAULTS.gamma, min: 0.01, softMax: 3},
    gain: {value: DEFAULTS.gain, min: 0, softMax: 3}
  }
} as const satisfies ShaderModule<LiftGammaGainProps>;

/**
 * Applies lift, gamma, then gain in the input color encoding. Use equal
 * RGB components for a global adjustment or independent components for
 * color balance. A floating-point target retains values outside [0, 1].
 */
export const liftGammaGainEffect = {
  name: module.name,
  optionDefaults: DEFAULTS,
  optionUniforms: {
    liftGammaGain: {lift: {option: 'lift'}, gamma: {option: 'gamma'}, gain: {option: 'gain'}}
  },
  passes: [{kind: 'filter', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<LiftGammaGainProps, never>;
