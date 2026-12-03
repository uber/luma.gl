// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {EffectResource} from '../../../../api/passes/fullscreen-effect-module';

/** Selects the RGB highlight field without carrying alpha into the blur. */
export const opticalHighlights = {
  name: 'opticalHighlights',
  source: /* wgsl */ `
@group(0) @binding(auto) var highlightTexture: texture_2d<f32>;
@group(0) @binding(auto) var highlightTextureSampler: sampler;

fn opticalHighlights_sampleColor(
  sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, texSize: vec2f, texCoord: vec2f
) -> vec4f {
  return vec4f(textureSampleLevel(highlightTexture, highlightTextureSampler, texCoord, 0.0).rgb, 1.0);
}
`,
  fs: /* glsl */ `
uniform sampler2D highlightTexture;

vec4 opticalHighlights_sampleColor(sampler2D sourceTexture, vec2 texSize, vec2 texCoord) {
  return vec4(textureLod(highlightTexture, texCoord, 0.0).rgb, 1.0);
}
`,
  bindingLayout: [
    {name: 'highlightTexture', group: 0},
    {name: 'highlightTextureSampler', group: 0}
  ]
} as const satisfies ShaderModule;

/** Adds a prepared light contribution and retains the alpha of the color chain. */
export const opticalComposite = {
  name: 'opticalComposite',
  source: /* wgsl */ `
struct opticalCompositeUniforms { intensity: f32 };
@group(0) @binding(auto) var<uniform> opticalComposite: opticalCompositeUniforms;
@group(0) @binding(auto) var opticalContribution: texture_2d<f32>;
@group(0) @binding(auto) var opticalContributionSampler: sampler;

fn opticalComposite_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let light = textureSampleLevel(opticalContribution, opticalContributionSampler, texCoord, 0.0).rgb;
  return vec4f(color.rgb + light * max(opticalComposite.intensity, 0.0), color.a);
}
`,
  fs: /* glsl */ `
layout(std140) uniform opticalCompositeUniforms { float intensity; } opticalComposite;
uniform sampler2D opticalContribution;

vec4 opticalComposite_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  vec3 light = textureLod(opticalContribution, texCoord, 0.0).rgb;
  return vec4(color.rgb + light * max(opticalComposite.intensity, 0.0), color.a);
}
`,
  uniformTypes: {intensity: 'f32'},
  defaultUniforms: {intensity: 1},
  bindingLayout: [
    {name: 'opticalContribution', group: 0},
    {name: 'opticalContributionSampler', group: 0}
  ]
} as const satisfies ShaderModule;

/** A half-resolution color target that inherits the renderer's color format. */
export const OPTICAL_TARGET = {
  scale: [0.5, 0.5],
  sampler: {
    minFilter: 'linear',
    magFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge'
  }
} as const satisfies EffectResource;
