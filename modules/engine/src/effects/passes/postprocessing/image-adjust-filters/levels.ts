// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** One normalized control value for each color channel. */
type RGB = readonly [red: number, green: number, blue: number];

/** Per-channel controls for the normalized RGB levels adjustment. */
export type LevelsProps = {
  /** Input black point in each channel. Defaults to zero. */
  inputBlack?: RGB;
  /** Input white point in each channel. Defaults to one. */
  inputWhite?: RGB;
  /** Midtone gamma per channel. Values above one brighten midtones. Defaults to one. */
  gamma?: RGB;
  /** Output black point per channel. Defaults to zero. */
  outputBlack?: RGB;
  /** Output white point per channel. Defaults to one. */
  outputWhite?: RGB;
};

/** Neutral lower endpoint for all three channels. */
const BLACK = [0, 0, 0] as const;
/** Neutral upper endpoint or unity gamma. */
const WHITE = [1, 1, 1] as const;

/** Remaps normalized input RGB while retaining source alpha. */
const module = {
  name: 'levels',
  source: /* wgsl */ `
struct levelsUniforms {
  inputBlack: vec3f,
  inputWhite: vec3f,
  gamma: vec3f,
  outputBlack: vec3f,
  outputWhite: vec3f,
};
@group(0) @binding(auto) var<uniform> levels: levelsUniforms;

fn levels_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let range = max(levels.inputWhite - levels.inputBlack, vec3f(0.000001));
  let normalized = clamp((color.rgb - levels.inputBlack) / range, vec3f(0), vec3f(1));
  let adjusted = pow(normalized, 1.0 / max(levels.gamma, vec3f(0.01)));
  return vec4f(mix(levels.outputBlack, levels.outputWhite, adjusted), color.a);
}
`,
  fs: /* glsl */ `
layout(std140) uniform levelsUniforms {
  vec3 inputBlack;
  vec3 inputWhite;
  vec3 gamma;
  vec3 outputBlack;
  vec3 outputWhite;
} levels;

vec4 levels_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  vec3 range = max(levels.inputWhite - levels.inputBlack, vec3(0.000001));
  vec3 normalized = clamp((color.rgb - levels.inputBlack) / range, vec3(0), vec3(1));
  vec3 adjusted = pow(normalized, 1.0 / max(levels.gamma, vec3(0.01)));
  return vec4(mix(levels.outputBlack, levels.outputWhite, adjusted), color.a);
}
`,
  props: {} as LevelsProps,
  uniformTypes: {
    inputBlack: 'vec3<f32>',
    inputWhite: 'vec3<f32>',
    gamma: 'vec3<f32>',
    outputBlack: 'vec3<f32>',
    outputWhite: 'vec3<f32>'
  },
  defaultUniforms: {
    inputBlack: BLACK,
    inputWhite: WHITE,
    gamma: WHITE,
    outputBlack: BLACK,
    outputWhite: WHITE
  },
  propTypes: {
    inputBlack: {value: BLACK, min: 0, max: 1},
    inputWhite: {value: WHITE, min: 0, max: 1},
    gamma: {value: WHITE, min: 0.01, softMax: 4},
    outputBlack: {value: BLACK, min: 0, max: 1},
    outputWhite: {value: WHITE, min: 0, max: 1}
  }
} as const satisfies ShaderModule<LevelsProps>;

/**
 * Clips each RGB channel to its input range, adjusts the midtones, and
 * remaps the result to its output range. Alpha passes through unchanged.
 *
 * Runs in the RGB encoding supplied by the source texture. Use after tone
 * mapping for display-referred levels, with input white above input black.
 * Set the same value in each RGB position for a global adjustment.
 */
export const levelsEffect = {
  name: module.name,
  optionDefaults: module.defaultUniforms,
  optionUniforms: {
    levels: {
      inputBlack: {option: 'inputBlack'},
      inputWhite: {option: 'inputWhite'},
      gamma: {option: 'gamma'},
      outputBlack: {option: 'outputBlack'},
      outputWhite: {option: 'outputWhite'}
    }
  },
  passes: [{kind: 'filter', module, output: 'previous'}]
} as const satisfies ConfigurableEffectDefinition<LevelsProps, never>;
