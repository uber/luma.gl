// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderPass} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../passes/effect-renderer';

/** Controls for sharpen. */
export type SharpenProps = {
  /** Sharpening strength from zero to one. */
  strength?: number;
};

/** Sharpens a cross-shaped pixel neighborhood on WebGPU and WebGL. */
const module = {
  name: 'sharpen',
  source: /* wgsl */ `
struct sharpenUniforms {
  strength: f32,
};
@group(0) @binding(auto) var<uniform> sharpen: sharpenUniforms;

fn sharpen_sampleColor(sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let center = textureSample(sourceTexture, sourceTextureSampler, texCoord);
  let strength = clamp(sharpen.strength, 0.0, 1.0);
  if (strength == 0.0) { return center; }
  let delta = 1.0 / texSize;
  let north = textureSampleLevel(sourceTexture, sourceTextureSampler, clamp(texCoord - vec2f(0, delta.y), vec2f(0), vec2f(1)), 0.0);
  let south = textureSampleLevel(sourceTexture, sourceTextureSampler, clamp(texCoord + vec2f(0, delta.y), vec2f(0), vec2f(1)), 0.0);
  let west = textureSampleLevel(sourceTexture, sourceTextureSampler, clamp(texCoord - vec2f(delta.x, 0), vec2f(0), vec2f(1)), 0.0);
  let east = textureSampleLevel(sourceTexture, sourceTextureSampler, clamp(texCoord + vec2f(delta.x, 0), vec2f(0), vec2f(1)), 0.0);
  if (any(vec4f(north.a, south.a, west.a, east.a) != vec4f(center.a))) { return center; }
  let low = min(center.rgb, min(min(north.rgb, south.rgb), min(west.rgb, east.rgb)));
  let high = max(center.rgb, max(max(north.rgb, south.rgb), max(west.rgb, east.rgb)));
  let margin = (high - low) * 0.25;
  let detail = center.rgb - 0.25 * (north.rgb + south.rgb + west.rgb + east.rgb);
  return vec4f(clamp(center.rgb + strength * detail, max(vec3f(0), low - margin), high + margin), center.a);
}

`,
  fs: /* glsl */ `
layout(std140) uniform sharpenUniforms {
  float strength;
} sharpen;

vec4 sharpen_sampleColor(sampler2D sourceTexture, vec2 texSize, vec2 texCoord) {
  vec4 center = texture(sourceTexture, texCoord);
  float strength = clamp(sharpen.strength, 0.0, 1.0);
  if (strength == 0.0) { return center; }
  vec2 delta = 1.0 / texSize;
  vec4 north = textureLod(sourceTexture, clamp(texCoord - vec2(0, delta.y), vec2(0), vec2(1)), 0.0);
  vec4 south = textureLod(sourceTexture, clamp(texCoord + vec2(0, delta.y), vec2(0), vec2(1)), 0.0);
  vec4 west = textureLod(sourceTexture, clamp(texCoord - vec2(delta.x, 0), vec2(0), vec2(1)), 0.0);
  vec4 east = textureLod(sourceTexture, clamp(texCoord + vec2(delta.x, 0), vec2(0), vec2(1)), 0.0);
  if (any(notEqual(vec4(north.a, south.a, west.a, east.a), vec4(center.a)))) { return center; }
  vec3 low = min(center.rgb, min(min(north.rgb, south.rgb), min(west.rgb, east.rgb)));
  vec3 high = max(center.rgb, max(max(north.rgb, south.rgb), max(west.rgb, east.rgb)));
  vec3 margin = (high - low) * 0.25;
  vec3 detail = center.rgb - 0.25 * (north.rgb + south.rgb + west.rgb + east.rgb);
  return vec4(clamp(center.rgb + strength * detail, max(vec3(0), low - margin), high + margin), center.a);
}

`,
  props: {} as SharpenProps,
  uniformTypes: {strength: 'f32'},
  defaultUniforms: {strength: 0.5},
  passes: [{sampler: true}]
} as const satisfies ShaderPass<SharpenProps>;

/** Sharpens local detail while preserving alpha and limiting overshoot. */
export const sharpenEffect = {
  name: 'sharpen',
  optionDefaults: module.defaultUniforms,
  optionUniforms: {sharpen: {strength: {option: 'strength'}}},
  passes: [{kind: 'sample', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<SharpenProps, never>;
