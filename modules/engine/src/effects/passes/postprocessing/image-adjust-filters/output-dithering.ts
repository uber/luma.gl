// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderPass} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../passes/effect-renderer';

/** Controls for outputDithering. */
export type OutputDitheringProps = {
  /** Integer RGB precision, clamped between one and sixteen bits. */
  bitDepth?: number;
};

/** Applies ordered quantization in the input RGB encoding. */
const module = {
  name: 'outputDithering',
  source: /* wgsl */ `
struct outputDitheringUniforms {
  bitDepth: f32,
};
@group(0) @binding(auto) var<uniform> outputDithering: outputDitheringUniforms;

fn outputDithering_bayer2(pixel: vec2u) -> u32 {
  return 2u * (pixel.x ^ pixel.y) + pixel.y;
}

fn outputDithering_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let pixel = vec2u(clamp(floor(texCoord * texSize), vec2f(0), texSize - 1.0));
  let low = pixel & vec2u(1u);
  let high = (pixel >> vec2u(1u)) & vec2u(1u);
  let threshold = (f32(4u * outputDithering_bayer2(low) + outputDithering_bayer2(high)) + 0.5) / 16.0;
  let levels = exp2(clamp(round(outputDithering.bitDepth), 1.0, 16.0)) - 1.0;
  let rgb = floor(clamp(color.rgb, vec3f(0), vec3f(1)) * levels + threshold) / levels;
  return vec4f(rgb, color.a);
}

`,
  fs: /* glsl */ `
layout(std140) uniform outputDitheringUniforms {
  float bitDepth;
} outputDithering;

uint outputDithering_bayer2(uvec2 pixel) {
  return 2u * (pixel.x ^ pixel.y) + pixel.y;
}

vec4 outputDithering_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  uvec2 pixel = uvec2(clamp(floor(texCoord * texSize), vec2(0), texSize - 1.0));
  uvec2 low = pixel & uvec2(1u);
  uvec2 high = (pixel >> 1u) & uvec2(1u);
  float threshold = (float(4u * outputDithering_bayer2(low) + outputDithering_bayer2(high)) + 0.5) / 16.0;
  float levels = exp2(clamp(round(outputDithering.bitDepth), 1.0, 16.0)) - 1.0;
  vec3 rgb = floor(clamp(color.rgb, vec3(0), vec3(1)) * levels + threshold) / levels;
  return vec4(rgb, color.a);
}

`,
  props: {} as OutputDitheringProps,
  uniformTypes: {bitDepth: 'f32'},
  defaultUniforms: {bitDepth: 8},
  passes: [{filter: true}]
} as const satisfies ShaderPass<OutputDitheringProps>;

/** Quantizes normalized RGB using stable 4 by 4 ordered dithering. */
export const outputDitheringEffect = {
  name: 'outputDithering',
  optionDefaults: module.defaultUniforms,
  optionUniforms: {outputDithering: {bitDepth: {option: 'bitDepth'}}},
  passes: [{kind: 'filter', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<OutputDitheringProps, never>;
