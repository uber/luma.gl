// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** Options for texture-driven image displacement. */
export type DisplacementMapProps = {
  /** Maximum horizontal and vertical source-sample offset in source pixels. Defaults to [16, 16]. */
  scale?: readonly [horizontal: number, vertical: number];
};

/** Default displacement amplitude on both texture axes, in source pixels. */
const DEFAULT_SCALE = [16, 16] as const;

/** Decodes the RG field and clamps displaced lookups to the source image. */
const module = {
  name: 'displacementMap',
  source: /* wgsl */ `
struct displacementMapUniforms { scale: vec2f };
@group(0) @binding(auto) var<uniform> displacementMap: displacementMapUniforms;
@group(0) @binding(auto) var displacementTexture: texture_2d<f32>;
@group(0) @binding(auto) var displacementTextureSampler: sampler;

fn displacementMap_sampleColor(
  sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler,
  texSize: vec2f, texCoord: vec2f
) -> vec4f {
  let direction = textureSampleLevel(displacementTexture, displacementTextureSampler, texCoord, 0.0).rg;
  let offset = (direction * 2.0 - 1.0) * displacementMap.scale / texSize;
  let halfTexel = 0.5 / texSize;
  let coordinate = clamp(texCoord + offset, halfTexel, vec2f(1.0) - halfTexel);
  return textureSampleLevel(sourceTexture, sourceTextureSampler, coordinate, 0.0);
}
`,
  fs: /* glsl */ `
layout(std140) uniform displacementMapUniforms { vec2 scale; } displacementMap;
uniform sampler2D displacementTexture;

vec4 displacementMap_sampleColor(sampler2D sourceTexture, vec2 texSize, vec2 texCoord) {
  vec2 direction = textureLod(displacementTexture, texCoord, 0.0).rg;
  vec2 offset = (direction * 2.0 - 1.0) * displacementMap.scale / texSize;
  vec2 halfTexel = 0.5 / texSize;
  vec2 coordinate = clamp(texCoord + offset, halfTexel, 1.0 - halfTexel);
  return textureLod(sourceTexture, coordinate, 0.0);
}
`,
  props: {} as DisplacementMapProps,
  uniformTypes: {scale: 'vec2<f32>'},
  defaultUniforms: {scale: DEFAULT_SCALE},
  propTypes: {scale: {value: DEFAULT_SCALE, softMin: -96, softMax: 96}},
  bindingLayout: [
    {name: 'displacementTexture', group: 0},
    {name: 'displacementTextureSampler', group: 0}
  ]
} as const satisfies ShaderModule<DisplacementMapProps>;

/**
 * Warps the source image and alpha by sampling at an offset from each output pixel.
 *
 * Bind a caller-owned, sampleable 2D texture as `displacementTexture`.
 * Red and green encode horizontal and vertical offsets in texture coordinates.
 * Values zero, one half, and one represent the negative limit, no displacement,
 * and positive limit. Use a numeric format such as `rg8unorm` or `rg16float`.
 * The map can have a different resolution from the source. Its sampler controls
 * field interpolation. Source samples clamp to the image edges.
 */
export const displacementMapEffect = {
  name: module.name,
  optionDefaults: module.defaultUniforms,
  optionUniforms: {displacementMap: {scale: {option: 'scale'}}},
  passes: [{kind: 'sample', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<DisplacementMapProps, never>;
