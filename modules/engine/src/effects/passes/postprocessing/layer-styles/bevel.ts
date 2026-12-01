// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** Options for directional bevel shading near the edge of an alpha layer. */
export type BevelProps = {
  /** Sampling radius in source pixels. Defaults to three. */
  radius?: number;
  /** Lighting strength from zero to one. Defaults to 0.35. */
  strength?: number;
  /** Direction of increasing highlight in texture coordinates, in radians from positive U. */
  angle?: number;
};

/** Uses two directional alpha samples to shade the covered side of an edge. */
const module = {
  name: 'bevel',
  source: /* wgsl */ `
struct bevelUniforms {
  radius: f32,
  strength: f32,
  angle: f32,
};
@group(0) @binding(auto) var<uniform> bevel: bevelUniforms;

fn bevel_readAlpha(image: texture_2d<f32>, imageSampler: sampler, coordinate: vec2f) -> f32 {
  if (any(coordinate < vec2f(0.0)) || any(coordinate > vec2f(1.0))) { return 0.0; }
  return textureSampleLevel(image, imageSampler, coordinate, 0.0).a;
}

fn bevel_sampleColor(sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let color = textureSampleLevel(sourceTexture, sourceTextureSampler, texCoord, 0.0);
  if (color.a == 0.0) { return color; }
  let direction = vec2f(cos(bevel.angle), sin(bevel.angle));
  let offset = direction * max(bevel.radius, 0.0) / texSize;
  let gradient = bevel_readAlpha(sourceTexture, sourceTextureSampler, texCoord + offset)
    - bevel_readAlpha(sourceTexture, sourceTextureSampler, texCoord - offset);
  let amount = gradient * clamp(bevel.strength, 0.0, 1.0);
  let highlight = mix(color.rgb, vec3f(1.0), max(amount, 0.0));
  return vec4f(highlight * (1.0 + min(amount, 0.0)), color.a);
}
`,
  fs: /* glsl */ `
layout(std140) uniform bevelUniforms {
  float radius;
  float strength;
  float angle;
} bevel;

float bevel_readAlpha(sampler2D image, vec2 coordinate) {
  if (any(lessThan(coordinate, vec2(0.0))) || any(greaterThan(coordinate, vec2(1.0)))) { return 0.0; }
  return textureLod(image, coordinate, 0.0).a;
}

vec4 bevel_sampleColor(sampler2D sourceTexture, vec2 texSize, vec2 texCoord) {
  vec4 color = textureLod(sourceTexture, texCoord, 0.0);
  if (color.a == 0.0) { return color; }
  vec2 direction = vec2(cos(bevel.angle), sin(bevel.angle));
  vec2 offset = direction * max(bevel.radius, 0.0) / texSize;
  float gradient = bevel_readAlpha(sourceTexture, texCoord + offset)
    - bevel_readAlpha(sourceTexture, texCoord - offset);
  float amount = gradient * clamp(bevel.strength, 0.0, 1.0);
  vec3 highlight = mix(color.rgb, vec3(1.0), max(amount, 0.0));
  return vec4(highlight * (1.0 + min(amount, 0.0)), color.a);
}
`,
  props: {} as BevelProps,
  uniformTypes: {radius: 'f32', strength: 'f32', angle: 'f32'},
  defaultUniforms: {radius: 3, strength: 0.35, angle: 0},
  propTypes: {
    radius: {value: 3, min: 0, softMax: 24},
    strength: {value: 0.35, min: 0, max: 1},
    angle: {value: 0, min: -Math.PI, max: Math.PI}
  }
} as const satisfies ShaderModule<BevelProps>;

/**
 * Lights one side of a source alpha edge and darkens the opposite side.
 * The alpha gradient controls the shading and the output retains source alpha.
 * Supply straight-alpha color, with transparent coverage outside the layer.
 */
export const bevelEffect = {
  name: module.name,
  optionDefaults: module.defaultUniforms,
  optionUniforms: {
    bevel: {radius: {option: 'radius'}, strength: {option: 'strength'}, angle: {option: 'angle'}}
  },
  passes: [{kind: 'sample', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<BevelProps, never>;
