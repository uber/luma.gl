// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileCopyrightText: Copyright (C) 2011 by Evan Wallace
// Classic filter adapted from glfx.js; see the package THIRD-PARTY-NOTICES.md.

import type {FullscreenEffectModule} from '../../../../api/passes/fullscreen-effect-module';

const source = /* wgsl */ `\
struct vibranceUniforms {
  amount: f32,
};

@group(0) @binding(auto) var<uniform> vibrance: vibranceUniforms;

fn vibrance_filterColor(color: vec4f) -> vec4f {
  let average = (color.r + color.g + color.b) / 3.0;
  let mx = max(color.r, max(color.g, color.b));
  let amt = (mx - average) * (-vibrance.amount * 3.0);
  let resultRgb = mix(color.rgb, vec3f(mx), amt);
  return vec4f(resultRgb, color.a);
}

fn vibrance_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  return vibrance_filterColor(color);
}
`;

const fs = /* glsl */ `\
layout(std140) uniform vibranceUniforms {
  float amount;
} vibrance;

vec4 vibrance_filterColor(vec4 color) {
  float average = (color.r + color.g + color.b) / 3.0;
  float mx = max(color.r, max(color.g, color.b));
  float amt = (mx - average) * (-vibrance.amount * 3.0);
  color.rgb = mix(color.rgb, vec3(mx), amt);
  return color;
}

vec4 vibrance_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  return vibrance_filterColor(color);
}
`;

/**
 * Vibrance - Modifies the saturation of desaturated colors, leaving saturated colors unmodified.
 */
export type VibranceProps = {
  /** -1 to 1 (-1 is minimum vibrance, 0 is no change, and 1 is maximum vibrance) */
  amount?: number;
};

export type VibranceUniforms = VibranceProps;

/** Vibrance - Modifies the saturation of desaturated colors, leaving saturated colors unmodified. */
export const vibrance = {
  props: {} as VibranceProps,
  uniforms: {} as VibranceUniforms,
  name: 'vibrance',
  uniformTypes: {
    amount: 'f32'
  },
  propTypes: {
    amount: {value: 0, min: -1, max: 1}
  },
  source,
  fs,
  passes: [{filter: true}]
} as const satisfies FullscreenEffectModule<VibranceProps, VibranceProps>;
