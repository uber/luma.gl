// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import {DETAIL_BINDINGS, DETAIL_GLSL, DETAIL_WGSL} from './detail-blur';

/** Shader controls for the unsharp-mask variant. */
type UnsharpMaskUniforms = {
  /** Gain on the extracted detail. */
  strength?: number;
  /** Minimum channel difference before sharpening applies. */
  threshold?: number;
};

/** Adds Gaussian high-frequency detail while guarding coverage edges. */
export const unsharpMask = {
  name: 'unsharpMask',
  source: /* wgsl */ `
${DETAIL_WGSL}
struct unsharpMaskUniforms { strength: f32, threshold: f32 };
@group(0) @binding(auto) var<uniform> unsharpMask: unsharpMaskUniforms;

fn unsharpMask_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let blurred = readDetailBlur(texCoord);
  if (color.a <= 0.0 || abs(blurred.a - color.a) > 0.004) { return color; }
  let difference = color.rgb - blurred.rgb;
  let magnitude = max(abs(difference.r), max(abs(difference.g), abs(difference.b)));
  if (magnitude < max(0.0, unsharpMask.threshold)) { return color; }
  let sharpened = color.rgb + clamp(unsharpMask.strength, 0.0, 1.0) * difference;
  return vec4f(clamp(sharpened, vec3f(0.0), vec3f(1.0)), color.a);
}
`,
  fs: /* glsl */ `
${DETAIL_GLSL}
layout(std140) uniform unsharpMaskUniforms { float strength; float threshold; } unsharpMask;

vec4 unsharpMask_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  vec4 blurred = readDetailBlur(texCoord);
  if (color.a <= 0.0 || abs(blurred.a - color.a) > 0.004) { return color; }
  vec3 difference = color.rgb - blurred.rgb;
  float magnitude = max(abs(difference.r), max(abs(difference.g), abs(difference.b)));
  if (magnitude < max(0.0, unsharpMask.threshold)) { return color; }
  vec3 sharpened = color.rgb + clamp(unsharpMask.strength, 0.0, 1.0) * difference;
  return vec4(clamp(sharpened, 0.0, 1.0), color.a);
}
`,
  props: {} as UnsharpMaskUniforms,
  uniformTypes: {strength: 'f32', threshold: 'f32'},
  defaultUniforms: {strength: 0.5, threshold: 0},
  propTypes: {
    strength: {value: 0.5, min: 0, max: 1},
    threshold: {value: 0, min: 0, softMax: 0.25}
  },
  bindingLayout: DETAIL_BINDINGS
} as const satisfies ShaderModule<UnsharpMaskUniforms>;
