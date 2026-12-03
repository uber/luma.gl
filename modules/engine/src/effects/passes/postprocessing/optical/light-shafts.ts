// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';
import {OPTICAL_TARGET, opticalComposite} from './optical-textures';

/** Options for a screen-space shaft of light from one projected source. */
export type LightShaftsProps = {
  /** Source position in normalized top-left-origin UV, including off-screen positions. */
  lightPosition?: readonly [horizontal: number, vertical: number];
  /** Fraction of the segment to march toward the light, from zero to one. Defaults to one. */
  density?: number;
  /** Multiplier applied to the weight of each successive sample. Defaults to 0.92. */
  decay?: number;
  /** RGB tint in the scene's color encoding. Defaults to white. */
  color?: readonly [red: number, green: number, blue: number];
  /** Overall additive brightness. Defaults to 0.7. */
  intensity?: number;
};

/** Default position, march settings, and tint exposed by the effect and gallery. */
const LIGHT_SHAFTS_DEFAULTS = {
  lightPosition: [0.5, 0.5],
  density: 1,
  decay: 0.92,
  color: [1, 1, 1],
  intensity: 0.7
} as const;

/** Number of visibility samples per half-resolution fragment. */
const SAMPLE_COUNT = 16;

/** Accumulates decaying visibility samples along the ray toward the projected light. */
const module = {
  name: 'lightShafts',
  source: /* wgsl */ `
struct lightShaftsUniforms {
  lightPosition: vec2f,
  density: f32,
  decay: f32,
  color: vec3f,
};
@group(0) @binding(auto) var<uniform> lightShafts: lightShaftsUniforms;
@group(0) @binding(auto) var lightShaftsMask: texture_2d<f32>;
@group(0) @binding(auto) var lightShaftsMaskSampler: sampler;

fn lightShafts_sampleColor(
  sourceTexture: texture_2d<f32>, sourceTextureSampler: sampler, texSize: vec2f, texCoord: vec2f
) -> vec4f {
  let segment = (lightShafts.lightPosition - texCoord) * clamp(lightShafts.density, 0.0, 1.0);
  let decay = clamp(lightShafts.decay, 0.0, 1.0);
  var weight = 1.0;
  var illumination = 0.0;
  for (var sampleIndex = 0; sampleIndex < ${SAMPLE_COUNT}; sampleIndex += 1) {
    let coordinate = texCoord + segment * ((f32(sampleIndex) + 0.5) / ${SAMPLE_COUNT}.0);
    if (all(coordinate >= vec2f(0.0)) && all(coordinate <= vec2f(1.0))) {
      illumination += textureSampleLevel(lightShaftsMask, lightShaftsMaskSampler, coordinate, 0.0).r * weight;
    }
    weight *= decay;
  }
  return vec4f(lightShafts.color * illumination / ${SAMPLE_COUNT}.0, 1.0);
}
`,
  fs: /* glsl */ `
layout(std140) uniform lightShaftsUniforms {
  vec2 lightPosition;
  float density;
  float decay;
  vec3 color;
} lightShafts;
uniform sampler2D lightShaftsMask;

vec4 lightShafts_sampleColor(sampler2D sourceTexture, vec2 texSize, vec2 texCoord) {
  vec2 lightPosition = vec2(lightShafts.lightPosition.x, 1.0 - lightShafts.lightPosition.y);
  vec2 segment = (lightPosition - texCoord) * clamp(lightShafts.density, 0.0, 1.0);
  float decay = clamp(lightShafts.decay, 0.0, 1.0);
  float weight = 1.0;
  float illumination = 0.0;
  for (int sampleIndex = 0; sampleIndex < ${SAMPLE_COUNT}; sampleIndex += 1) {
    vec2 coordinate = texCoord + segment * ((float(sampleIndex) + 0.5) / ${SAMPLE_COUNT}.0);
    if (all(greaterThanEqual(coordinate, vec2(0.0))) && all(lessThanEqual(coordinate, vec2(1.0)))) {
      illumination += textureLod(lightShaftsMask, coordinate, 0.0).r * weight;
    }
    weight *= decay;
  }
  return vec4(lightShafts.color * illumination / ${SAMPLE_COUNT}.0, 1.0);
}
`,
  props: {} as LightShaftsProps,
  uniformTypes: {lightPosition: 'vec2<f32>', density: 'f32', decay: 'f32', color: 'vec3<f32>'},
  defaultUniforms: {
    lightPosition: LIGHT_SHAFTS_DEFAULTS.lightPosition,
    density: LIGHT_SHAFTS_DEFAULTS.density,
    decay: LIGHT_SHAFTS_DEFAULTS.decay,
    color: LIGHT_SHAFTS_DEFAULTS.color
  },
  propTypes: {
    lightPosition: {value: LIGHT_SHAFTS_DEFAULTS.lightPosition, softMin: -0.5, softMax: 1.5},
    density: {value: LIGHT_SHAFTS_DEFAULTS.density, min: 0, max: 1},
    decay: {value: LIGHT_SHAFTS_DEFAULTS.decay, min: 0, max: 1},
    color: {value: LIGHT_SHAFTS_DEFAULTS.color, min: 0, max: 1}
  },
  bindingLayout: [
    {name: 'lightShaftsMask', group: 0},
    {name: 'lightShaftsMaskSampler', group: 0}
  ]
} as const satisfies ShaderModule<Omit<LightShaftsProps, 'intensity'>>;

/**
 * Produces a screen-space scattering approximation from a caller-provided
 * `lightShaftsMask`, with bright red values on visible light and zero where
 * blocked. Marches 16 samples per half-resolution fragment, then composites
 * the result additively. Run before tone mapping for linear-light accumulation.
 */
export const lightShaftsEffect = {
  name: module.name,
  resources: {shafts: OPTICAL_TARGET},
  optionDefaults: LIGHT_SHAFTS_DEFAULTS,
  optionUniforms: {
    lightShafts: {
      lightPosition: {option: 'lightPosition'},
      density: {option: 'density'},
      decay: {option: 'decay'},
      color: {option: 'color'}
    },
    opticalComposite: {intensity: {option: 'intensity'}}
  },
  passes: [
    {kind: 'sample', module, output: 'shafts'},
    {
      kind: 'filter',
      module: opticalComposite,
      inputs: {sourceTexture: 'previous', opticalContribution: 'shafts'},
      output: 'previous'
    }
  ]
} as const satisfies ConfigurableEffectDefinition<LightShaftsProps, 'shafts'>;
