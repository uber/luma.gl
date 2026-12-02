// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {FullscreenEffectModule} from '../../../../api/passes/fullscreen-effect-module';

const source = /* wgsl */ `\
struct colorHalftoneUniforms {
  center: vec2f,
  angle: f32,
  size: f32,
};

@group(0) @binding(auto) var<uniform> colorHalftone: colorHalftoneUniforms;

fn pattern(angle: f32, scale: f32, texSize: vec2f, texCoord: vec2f) -> f32 {
  let s = sin(angle);
  let c = cos(angle);
  let tex = texCoord * texSize - colorHalftone.center * texSize;
  let point = vec2f(
    c * tex.x - s * tex.y,
    s * tex.x + c * tex.y
  ) * scale;
  return (sin(point.x) * sin(point.y)) * 4.0;
}

fn colorHalftone_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  let scale = 3.1514 / colorHalftone.size;
  var cmy = vec3f(1.0) - color.rgb;
  var k = min(cmy.x, min(cmy.y, cmy.z));
  let safeDenominator = max(1.0 - k, 0.00001);

  cmy = (cmy - vec3f(k)) / safeDenominator;
  cmy = clamp(
    cmy * 10.0 - vec3f(3.0) + vec3f(
      pattern(colorHalftone.angle + 0.26179, scale, texSize, texCoord),
      pattern(colorHalftone.angle + 1.30899, scale, texSize, texCoord),
      pattern(colorHalftone.angle, scale, texSize, texCoord)
    ),
    vec3f(0.0),
    vec3f(1.0)
  );
  k = clamp(k * 10.0 - 5.0 + pattern(colorHalftone.angle + 0.78539, scale, texSize, texCoord), 0.0, 1.0);
  return vec4f(vec3f(1.0) - cmy - vec3f(k), color.a);
}
`;

// TODO pass texCoord to angle
const fs = /* glsl */ `\
layout(std140) uniform colorHalftoneUniforms {
  vec2 center;
  float angle;
  float size;
} colorHalftone;

float pattern(float angle, float scale, vec2 texSize, vec2 texCoord) {
  float s = sin(angle), c = cos(angle);
  vec2 tex = texCoord * texSize - colorHalftone.center * texSize;
  vec2 point = vec2(
	c * tex.x - s * tex.y,
	s * tex.x + c * tex.y
  ) * scale;
  return (sin(point.x) * sin(point.y)) * 4.0;
}

vec4 colorHalftone_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  float scale = 3.1514 / colorHalftone.size;
  vec3 cmy = 1.0 - color.rgb;
  float k = min(cmy.x, min(cmy.y, cmy.z));

  cmy = (cmy - k) / (1.0 - k);
  cmy = clamp(
	  cmy * 10.0 - 3.0 + vec3(
      pattern(colorHalftone.angle + 0.26179, scale, texSize, texCoord),
	    pattern(colorHalftone.angle + 1.30899, scale, texSize, texCoord),
      pattern(colorHalftone.angle, scale, texSize, texCoord)
    ),
	  0.0,
	  1.0
  );
  k = clamp(k * 10.0 - 5.0 + pattern(colorHalftone.angle + 0.78539, scale, texSize, texCoord), 0.0, 1.0);
  return vec4(1.0 - cmy - k, color.a);
}
`;

/**
 * Color Halftone -
 * Simulates a CMYK halftone rendering of the image by multiplying pixel values
 * with a four rotated 2D sine wave patterns, one each for cyan, magenta, yellow,
 * and black.
 */
export type ColorHalftoneProps = {
  /** The x,y coordinate of the pattern origin. */
  center?: [number, number];
  /** The rotation of the pattern in radians. */
  angle?: number;
  /** The diameter of a dot in pixels. */
  size?: number;
};

export type ColorHalftoneUniforms = ColorHalftoneProps;

/**
 * Color Halftone -
 * Simulates a CMYK halftone rendering of the image by multiplying pixel values
 * with a four rotated 2D sine wave patterns, one each for cyan, magenta, yellow,
 * and black.
 */
export const colorHalftone = {
  name: 'colorHalftone',
  source,
  fs,

  props: {} as ColorHalftoneProps,
  uniforms: {} as ColorHalftoneUniforms,
  uniformTypes: {
    center: 'vec2<f32>',
    angle: 'f32',
    size: 'f32'
  },
  propTypes: {
    center: {value: [0.5, 0.5]},
    angle: {value: 1.1, softMin: 0, softMax: Math.PI / 2},
    size: {value: 4, min: 1, softMin: 3, softMax: 20}
  },

  passes: [{filter: true}]
} as const satisfies FullscreenEffectModule<ColorHalftoneProps, ColorHalftoneProps>;
