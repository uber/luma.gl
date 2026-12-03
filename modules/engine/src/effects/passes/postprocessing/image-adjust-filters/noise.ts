// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileCopyrightText: Copyright (C) 2011 by Evan Wallace
// Classic filter adapted from glfx.js; see the package THIRD-PARTY-NOTICES.md.

import type {FullscreenEffectModule} from '../../../../api/passes/fullscreen-effect-module';

const source = /* wgsl */ `\
struct noiseUniforms {
  amount: f32,
};

@group(0) @binding(auto) var<uniform> noise: noiseUniforms;

fn rand(co: vec2f) -> f32 {
	return fract(sin(dot(co.xy, vec2f(12.9898, 78.233))) * 43758.547);
} 

fn noise_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let diff = (rand(texCoord) - 0.5) * noise.amount;
  var result = color;
  result.r += diff;
  result.g += diff;
  result.b += diff;
  return result;
}
`;

const fs = /* glsl */ `\
layout(std140) uniform noiseUniforms {
  float amount;
} noise;

float rand(vec2 co) {
  return fract(sin(dot(co.xy ,vec2(12.9898,78.233))) * 43758.5453);
}

vec4 noise_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  float diff = (rand(texCoord) - 0.5) * noise.amount;
  color.r += diff;
  color.g += diff;
  color.b += diff;
  return color;
}
`;

/**
 * Noise - Adds black and white noise to the image.
 */
export type NoiseProps = {
  /**  0 to 1 (0 for no effect, 1 for maximum noise) */
  amount?: number;
};

export type NoiseUniforms = NoiseProps;

/**
 * Noise
 * Adds black and white noise to the image.
 */
export const noise = {
  name: 'noise',
  fs,
  source,

  props: {} as NoiseProps,
  uniforms: {} as NoiseUniforms,
  uniformTypes: {
    amount: 'f32'
  },
  propTypes: {
    amount: {value: 0.5, min: 0, max: 1}
  },

  passes: [{filter: true}]
} as const satisfies FullscreenEffectModule<NoiseProps, NoiseProps>;
