// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {FullscreenEffectModule} from '../../../../api/passes/fullscreen-effect-module';
import {random} from '@luma.gl/shaders';

const source = /* wgsl */ `
struct zoomBlurUniforms {
  center: vec2f,
  strength: f32,
};

@group(0) @binding(auto) var<uniform> zoomBlur : zoomBlurUniforms;


fn zoomBlur_sampleColor(
  sourceTexture: texture_2d<f32>,
  sourceTextureSampler: sampler,
  texSize: vec2f,
  texCoord: vec2f
) -> vec4f {
  var color = vec4f(0.0);
  var total = 0.0;
  let toCenter = zoomBlur.center * texSize - texCoord * texSize;

  /* randomize the lookup values to hide the fixed number of samples */
  let offset = random(vec3f(12.9898, 78.233, 151.7182), 0.0);

  for (var t = 0.0; t <= 40.0; t += 1.0) {
    let percent = (t + offset) / 40.0;
    let weight = 4.0 * (percent - percent * percent);
    let offsetColor = textureSample(
      sourceTexture,
      sourceTextureSampler,
      texCoord + toCenter * percent * zoomBlur.strength / texSize
    );
    color += offsetColor * weight;
    total += weight;
  }

  color /= total;
  return color;
}
`;

const fs = /* glsl */ `
layout(std140) uniform zoomBlurUniforms {
  vec2 center;
  float strength;
} zoomBlur;

vec4 zoomBlur_sampleColor(sampler2D source, vec2 texSize, vec2 texCoord) {
  vec4 color = vec4(0.0);
  float total = 0.0;
  vec2 toCenter = zoomBlur.center * texSize - texCoord * texSize;

  /* randomize the lookup values to hide the fixed number of samples */
  float offset = random(vec3(12.9898, 78.233, 151.7182), 0.0);

  for (float t = 0.0; t <= 40.0; t++) {
    float percent = (t + offset) / 40.0;
    float weight = 4.0 * (percent - percent * percent);
    vec4 offsetColor = texture(source, texCoord + toCenter * percent * zoomBlur.strength / texSize);
    color += offsetColor * weight;
    total += weight;
  }

  color = color / total;
  return color;
}
`;

/**
 * Zoom Blur - Blurs the image away from a certain point, which looks like radial motion blur.
 */
export type ZoomBlurProps = {
  /** - The x, y coordinate of the blur origin. */
  center?: [number, number];
  /** - The strength of the blur. Values in the range 0 to 1 are usually sufficient, where 0 doesn't change the image and 1 creates a highly blurred image. */
  strength?: number;
};

export type ZoomBlurUniforms = ZoomBlurProps;

/**
 * Zoom Blur
 * Blurs the image away from a certain point, which looks like radial motion blur.
 */
export const zoomBlur = {
  name: 'zoomBlur',
  dependencies: [random],
  source,
  fs,

  props: {} as ZoomBlurProps,
  uniforms: {} as ZoomBlurUniforms,
  uniformTypes: {
    center: 'vec2<f32>',
    strength: 'f32'
  },
  propTypes: {
    center: {value: [0.5, 0.5]},
    strength: {value: 0.3, min: 0, softMax: 1}
  },

  passes: [{sampler: true}]
} as const satisfies FullscreenEffectModule<ZoomBlurProps, ZoomBlurProps>;
