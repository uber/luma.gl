// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderPass} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../passes/effect-renderer';

/** Controls for lutColorGrading. */
export type LutColorGradingProps = {
  /** Blend with the graded color, from zero to one. */
  intensity?: number;
};

/** Samples a packed RGB cube with sampler-independent trilinear interpolation. */
const module = {
  name: 'lutColorGrading',
  source: /* wgsl */ `
struct lutColorGradingUniforms {
  intensity: f32,
};
@group(0) @binding(auto) var<uniform> lutColorGrading: lutColorGradingUniforms;
@group(0) @binding(auto) var colorLut: texture_2d<f32>;

fn lutColorGrading_read(index: vec3i, size: i32) -> vec3f {
  return textureLoad(colorLut, vec2i(index.x + index.z * size, index.y), 0).rgb;
}

fn lutColorGrading_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let dimensions = vec2i(textureDimensions(colorLut, 0));
  let size = dimensions.y;
  if (size < 2 || dimensions.x % size != 0 || dimensions.x / size != size) { return color; }
  let coordinate = clamp(color.rgb, vec3f(0), vec3f(1)) * f32(size - 1);
  let first = vec3i(floor(coordinate));
  let last = min(first + vec3i(1), vec3i(size - 1));
  let weight = fract(coordinate);
  let low = mix(
    mix(lutColorGrading_read(first, size), lutColorGrading_read(vec3i(last.x, first.yz), size), weight.x),
    mix(lutColorGrading_read(vec3i(first.x, last.y, first.z), size), lutColorGrading_read(vec3i(last.xy, first.z), size), weight.x),
    weight.y
  );
  let high = mix(
    mix(lutColorGrading_read(vec3i(first.xy, last.z), size), lutColorGrading_read(vec3i(last.x, first.y, last.z), size), weight.x),
    mix(lutColorGrading_read(vec3i(first.x, last.yz), size), lutColorGrading_read(last, size), weight.x),
    weight.y
  );
  return vec4f(mix(color.rgb, mix(low, high, weight.z), clamp(lutColorGrading.intensity, 0.0, 1.0)), color.a);
}

`,
  fs: /* glsl */ `
layout(std140) uniform lutColorGradingUniforms {
  float intensity;
} lutColorGrading;
uniform sampler2D colorLut;

vec3 lutColorGrading_read(ivec3 index, int size) {
  return texelFetch(colorLut, ivec2(index.x + index.z * size, index.y), 0).rgb;
}

vec4 lutColorGrading_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  ivec2 dimensions = textureSize(colorLut, 0);
  int size = dimensions.y;
  if (size < 2 || dimensions.x % size != 0 || dimensions.x / size != size) { return color; }
  vec3 coordinate = clamp(color.rgb, vec3(0), vec3(1)) * float(size - 1);
  ivec3 first = ivec3(floor(coordinate));
  ivec3 last = min(first + ivec3(1), ivec3(size - 1));
  vec3 weight = fract(coordinate);
  vec3 low = mix(
    mix(lutColorGrading_read(first, size), lutColorGrading_read(ivec3(last.x, first.yz), size), weight.x),
    mix(lutColorGrading_read(ivec3(first.x, last.y, first.z), size), lutColorGrading_read(ivec3(last.xy, first.z), size), weight.x),
    weight.y
  );
  vec3 high = mix(
    mix(lutColorGrading_read(ivec3(first.xy, last.z), size), lutColorGrading_read(ivec3(last.x, first.y, last.z), size), weight.x),
    mix(lutColorGrading_read(ivec3(first.x, last.yz), size), lutColorGrading_read(last, size), weight.x),
    weight.y
  );
  return vec4(mix(color.rgb, mix(low, high, weight.z), clamp(lutColorGrading.intensity, 0.0, 1.0)), color.a);
}

`,
  props: {} as LutColorGradingProps,
  uniformTypes: {intensity: 'f32'},
  defaultUniforms: {intensity: 1},
  bindingLayout: [{name: 'colorLut', group: 0}],
  passes: [{filter: true}]
} as const satisfies ShaderPass<LutColorGradingProps>;

/** Grades RGB through a caller-owned packed color lookup texture. */
export const lutColorGradingEffect = {
  name: 'lutColorGrading',
  optionDefaults: module.defaultUniforms,
  optionUniforms: {lutColorGrading: {intensity: {option: 'intensity'}}},
  passes: [{kind: 'filter', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<LutColorGradingProps, never>;
