// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {patternFillFunctions} from '@luma.gl/shaders/modules';
import type {ShaderPlugin} from '@luma.gl/shaders/assembler';

export const FillPattern = {
  none: 0,
  hash0: 1,
  hash45: 2,
  hash90: 3,
  hash135: 4,
  checker0: 5,
  checker45: 6,
  dotgrid: 7,
  dotgrid45: 8
} as const;

export type FillPatternType = (typeof FillPattern)[keyof typeof FillPattern];

const GLSL_FILL_PATTERN_SOURCE = /* glsl */ `\
vec4 plugin_applyFillPattern(vec4 color, float preset, vec2 uv, vec2 size) {
  int pattern = int(preset + 0.5);
  float period = max(size.x + size.y, 0.0001);
  float width = size.x / period;
  vec2 grid = uv;
  if (pattern == 1) { grid = uv.yx; }
  if (pattern == 2 || pattern == 6) { grid = vec2(uv.x + uv.y, uv.x - uv.y); }
  if (pattern == 4) { grid.x = uv.x - uv.y; }
  if (pattern == 8) { grid = vec2(uv.x - uv.y, uv.x + uv.y) * 0.70710678; }
  int family = pattern >= 7 ? 2 : (pattern >= 5 ? 1 : 0);
  vec2 phase = grid / period - vec2(family == 2 ? 0.0 : width * 0.5);
  float coverage = patternFill_getPatternCoverage(phase, family, width);
  return vec4(color.rgb, color.a * (pattern == 0 ? 1.0 : coverage));
}
`;

const WGSL_FILL_PATTERN_SOURCE = /* wgsl */ `\
fn pluginApplyFillPattern(color: vec4<f32>, preset: f32, uv: vec2<f32>, size: vec2<f32>) -> vec4<f32> {
  let pattern = i32(preset + 0.5);
  let period = max(size.x + size.y, 0.0001);
  let width = size.x / period;
  var grid = uv;
  if (pattern == 1) { grid = uv.yx; }
  if (pattern == 2 || pattern == 6) { grid = vec2<f32>(uv.x + uv.y, uv.x - uv.y); }
  if (pattern == 4) { grid.x = uv.x - uv.y; }
  if (pattern == 8) { grid = vec2<f32>(uv.x - uv.y, uv.x + uv.y) * 0.70710678; }
  let family = select(select(0, 1, pattern >= 5), 2, pattern >= 7);
  let phase = grid / period - vec2<f32>(select(width * 0.5, 0.0, family == 2));
  let coverage = patternFill_getPatternCoverage(phase, family, width);
  return vec4<f32>(color.rgb, color.a * select(coverage, 1.0, pattern == 0));
}
`;

export const fillPatternShaderPlugin = {
  name: 'fill-pattern-plugin',
  module: patternFillFunctions,
  injections: [
    {
      stage: 'fragment',
      target: '#decl',
      glsl: GLSL_FILL_PATTERN_SOURCE,
      wgsl: WGSL_FILL_PATTERN_SOURCE
    }
  ]
} as const satisfies ShaderPlugin;
