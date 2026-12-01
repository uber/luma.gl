// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** Options for the binary luma adjustment. */
export type ThresholdProps = {
  /** Luma cutoff from zero to one. Defaults to 0.5. */
  threshold?: number;
};

/** Computes input luma and applies a binary cutoff while retaining alpha. */
const module = {
  name: 'threshold',
  source: /* wgsl */ `
struct thresholdUniforms { threshold: f32 };
@group(0) @binding(auto) var<uniform> threshold: thresholdUniforms;

fn threshold_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let luma = dot(color.rgb, vec3f(0.2126, 0.7152, 0.0722));
  return vec4f(vec3f(step(clamp(threshold.threshold, 0.0, 1.0), luma)), color.a);
}
`,
  fs: /* glsl */ `
layout(std140) uniform thresholdUniforms { float threshold; } threshold;

vec4 threshold_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  return vec4(vec3(step(clamp(threshold.threshold, 0.0, 1.0), luma)), color.a);
}
`,
  props: {} as ThresholdProps,
  uniformTypes: {threshold: 'f32'},
  defaultUniforms: {threshold: 0.5},
  propTypes: {threshold: {value: 0.5, min: 0, max: 1}}
} as const satisfies ShaderModule<ThresholdProps>;

/**
 * Maps pixels at or above the Rec. 709-weighted luma cutoff to white
 * and pixels below it to black. Preserves alpha and uses the input
 * RGB encoding directly. Use on normalized scene or image color.
 */
export const thresholdEffect = {
  name: module.name,
  optionDefaults: module.defaultUniforms,
  optionUniforms: {threshold: {threshold: {option: 'threshold'}}},
  passes: [{kind: 'filter', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<ThresholdProps, never>;
