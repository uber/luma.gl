// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** Options for a caller-supplied RGB curve texture. */
export type CurvesProps = {
  /** Apply the master curve from the alpha channel before the separate RGB curves. */
  useMaster?: boolean;
};

/** Samples normalized per-channel curves and an optional master curve. */
const module = {
  name: 'curves',
  source: /* wgsl */ `
struct curvesUniforms { useMaster: f32 };
@group(0) @binding(auto) var<uniform> curves: curvesUniforms;
@group(0) @binding(auto) var curveTexture: texture_2d<f32>;
@group(0) @binding(auto) var curveTextureSampler: sampler;

fn curves_lookup(value: f32, width: f32) -> vec4f {
  let position = (clamp(value, 0.0, 1.0) * (width - 1.0) + 0.5) / width;
  return textureSampleLevel(curveTexture, curveTextureSampler, vec2f(position, 0.5), 0.0);
}

fn curves_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let width = f32(textureDimensions(curveTexture, 0).x);
  var rgb = color.rgb;
  if (curves.useMaster != 0.0) {
    rgb = vec3f(curves_lookup(rgb.r, width).a, curves_lookup(rgb.g, width).a, curves_lookup(rgb.b, width).a);
  }
  return vec4f(
    curves_lookup(rgb.r, width).r, curves_lookup(rgb.g, width).g, curves_lookup(rgb.b, width).b,
    color.a
  );
}
`,
  fs: /* glsl */ `
layout(std140) uniform curvesUniforms { float useMaster; } curves;
uniform sampler2D curveTexture;

vec4 curves_lookup(float value, float width) {
  float position = (clamp(value, 0.0, 1.0) * (width - 1.0) + 0.5) / width;
  return textureLod(curveTexture, vec2(position, 0.5), 0.0);
}

vec4 curves_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  float width = float(textureSize(curveTexture, 0).x);
  vec3 rgb = color.rgb;
  if (curves.useMaster != 0.0) {
    rgb = vec3(curves_lookup(rgb.r, width).a, curves_lookup(rgb.g, width).a, curves_lookup(rgb.b, width).a);
  }
  return vec4(
    curves_lookup(rgb.r, width).r, curves_lookup(rgb.g, width).g, curves_lookup(rgb.b, width).b,
    color.a
  );
}
`,
  uniformTypes: {useMaster: 'f32'},
  defaultUniforms: {useMaster: 0},
  bindingLayout: [
    {name: 'curveTexture', group: 0},
    {name: 'curveTextureSampler', group: 0}
  ]
} as const satisfies ShaderModule;

/**
 * Grades normalized source RGB using a caller-owned `curveTexture`.
 *
 * Pack N evenly spaced input samples from zero to one into an N × 1 RGBA
 * texture. Store the per-channel outputs in RGB and the optional master
 * curve in alpha. Use a numeric format and a linear clamp sampler. The
 * input and output share the texture's numerical encoding. Scene alpha
 * is preserved, independently of the table's alpha channel.
 */
export const curvesEffect = {
  name: module.name,
  optionDefaults: {useMaster: false},
  optionUniforms: {curves: {useMaster: {option: 'useMaster', values: {true: 1, false: 0}}}},
  passes: [{kind: 'filter', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<CurvesProps, never>;
