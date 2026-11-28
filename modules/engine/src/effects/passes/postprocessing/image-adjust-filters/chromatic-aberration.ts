// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderPass} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../passes/effect-renderer';

/** Controls for the radial RGB split. */
export type ChromaticAberrationProps = {
  /** Maximum displacement for each shifted channel in source pixels at an image corner. */
  amount?: number;
};

/** Samples red and blue on opposite sides of each pixel along the lens radius. */
const chromaticAberration = {
  name: 'chromaticAberration',
  source: /* wgsl */ `
struct chromaticAberrationUniforms {
  amount: f32,
};
@group(0) @binding(auto) var<uniform> chromaticAberration: chromaticAberrationUniforms;

fn chromaticAberration_sampleColor(
  sourceTexture: texture_2d<f32>,
  sourceTextureSampler: sampler,
  texSize: vec2f,
  texCoord: vec2f
) -> vec4f {
  let center = textureSample(sourceTexture, sourceTextureSampler, texCoord);
  let amount = max(chromaticAberration.amount, 0.0);
  if (amount == 0.0) { return center; }
  let offset = (texCoord - vec2f(0.5)) * amount / length(texSize * 0.5);
  let halfTexel = 0.5 / texSize;
  let red = textureSampleLevel(sourceTexture, sourceTextureSampler,
    clamp(texCoord + offset, halfTexel, vec2f(1.0) - halfTexel), 0.0);
  let blue = textureSampleLevel(sourceTexture, sourceTextureSampler,
    clamp(texCoord - offset, halfTexel, vec2f(1.0) - halfTexel), 0.0);
  return vec4f(red.r, center.g, blue.b, center.a);
}
`,
  fs: /* glsl */ `
layout(std140) uniform chromaticAberrationUniforms {
  float amount;
} chromaticAberration;

vec4 chromaticAberration_sampleColor(sampler2D sourceTexture, vec2 texSize, vec2 texCoord) {
  vec4 center = texture(sourceTexture, texCoord);
  float amount = max(chromaticAberration.amount, 0.0);
  if (amount == 0.0) { return center; }
  vec2 offset = (texCoord - 0.5) * amount / length(texSize * 0.5);
  vec2 halfTexel = 0.5 / texSize;
  vec4 red = textureLod(sourceTexture, clamp(texCoord + offset, halfTexel, 1.0 - halfTexel), 0.0);
  vec4 blue = textureLod(sourceTexture, clamp(texCoord - offset, halfTexel, 1.0 - halfTexel), 0.0);
  return vec4(red.r, center.g, blue.b, center.a);
}
`,
  props: {} as ChromaticAberrationProps,
  uniformTypes: {amount: 'f32'},
  defaultUniforms: {amount: 2},
  passes: [{sampler: true}]
} as const satisfies ShaderPass<ChromaticAberrationProps>;

/** Applies a full-image radial color fringe while preserving the center sample's green and alpha. */
export const chromaticAberrationEffect = {
  name: chromaticAberration.name,
  optionDefaults: chromaticAberration.defaultUniforms,
  optionUniforms: {chromaticAberration: {amount: {option: 'amount'}}},
  passes: [{kind: 'sample', module: chromaticAberration, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<ChromaticAberrationProps, never>;
