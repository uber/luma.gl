// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';

/** Three domain endpoints, in red, green, blue order. */
type ColorDomain = readonly [red: number, green: number, blue: number];

/** Tables sampled by the selected fullscreen pass. */
type LookupMode = 'cube' | 'shaper' | 'shaper-cube';

/** Options for a 3D grade with an optional 1D shaper. */
export type LutColorGradingProps = {
  /** Blend with the graded color, from zero to one. */
  intensity?: number;
  /** Input value corresponding to the first table sample in each channel. */
  domainMin?: ColorDomain;
  /** Input value corresponding to the last table sample in each channel. */
  domainMax?: ColorDomain;
  /** Trilinear or tetrahedral 3D interpolation. Defaults to trilinear. */
  interpolation?: 'trilinear' | 'tetrahedral';
  /** Cube edge length. Required for a texture with multiple rows of blue slices. */
  lutSize?: number;
  /** Choose the cube, a 1D table, or both in sequence. Defaults to the cube. */
  mode?: LookupMode;
  /** Entries in a 1D texture spanning multiple rows. Defaults to its width. */
  shaperSize?: number;
  /** First input sample of the 1D shaper, per channel. */
  shaperDomainMin?: ColorDomain;
  /** Last input sample of the 1D shaper, per channel. */
  shaperDomainMax?: ColorDomain;
};

/** Numeric uniform representation shared by both shader variants. */
type LutUniforms = Omit<LutColorGradingProps, 'interpolation' | 'mode'> & {
  /** Zero selects trilinear and one selects tetrahedral interpolation. */
  interpolationMode?: number;
};

/** Fields and lookup functions shared by both WGSL variants. */
const WGSL_SHARED = /* wgsl */ `
struct lutColorGradingUniforms {
  domainMin: vec3f,
  domainMax: vec3f,
  shaperDomainMin: vec3f,
  shaperDomainMax: vec3f,
  intensity: f32,
  lutSize: f32,
  shaperSize: f32,
  interpolationMode: f32,
};
@group(0) @binding(auto) var<uniform> lutColorGrading: lutColorGradingUniforms;

fn lutColorGrading_normalize(value: vec3f, lower: vec3f, upper: vec3f) -> vec3f {
  let span = upper - lower;
  return clamp((value - lower) / select(vec3f(1.0), span, span > vec3f(0.0)), vec3f(0.0), vec3f(1.0));
}

`;

/** 3D sampling for the WGSL cube variants. */
const WGSL_LUT = /* wgsl */ `
@group(0) @binding(auto) var colorLut: texture_2d<f32>;

fn lutColorGrading_read(index: vec3i, size: i32, columns: i32) -> vec3f {
  let tile = vec2i(index.z % columns, index.z / columns) * size;
  return textureLoad(colorLut, tile + index.xy, 0).rgb;
}

fn lutColorGrading_tetrahedral(first: vec3i, last: vec3i, weight: vec3f, size: i32, columns: i32) -> vec3f {
  let largest = max(weight.r, max(weight.g, weight.b));
  let smallest = min(weight.r, min(weight.g, weight.b));
  let middle = weight.r + weight.g + weight.b - largest - smallest;
  let largestAxis = select(
    select(vec3i(0, 0, 1), vec3i(0, 1, 0), weight.g == largest),
    vec3i(1, 0, 0), weight.r == largest
  );
  let smallestAxis = select(
    select(vec3i(1, 0, 0), vec3i(0, 1, 0), weight.g == smallest),
    vec3i(0, 0, 1), weight.b == smallest
  );
  let interval = last - first;
  return (1.0 - largest) * lutColorGrading_read(first, size, columns)
    + (largest - middle) * lutColorGrading_read(first + interval * largestAxis, size, columns)
    + (middle - smallest) * lutColorGrading_read(last - interval * smallestAxis, size, columns)
    + smallest * lutColorGrading_read(last, size, columns);
}

fn lutColorGrading_lookup(input: vec3f, size: i32, columns: i32) -> vec3f {
  let coordinate = lutColorGrading_normalize(input, lutColorGrading.domainMin, lutColorGrading.domainMax) * f32(size - 1);
  let first = vec3i(floor(coordinate));
  let last = min(first + vec3i(1), vec3i(size - 1));
  let weight = fract(coordinate);
  if (lutColorGrading.interpolationMode != 0.0) {
    return lutColorGrading_tetrahedral(first, last, weight, size, columns);
  }
  let low = mix(
    mix(lutColorGrading_read(first, size, columns), lutColorGrading_read(vec3i(last.x, first.yz), size, columns), weight.x),
    mix(lutColorGrading_read(vec3i(first.x, last.y, first.z), size, columns), lutColorGrading_read(vec3i(last.xy, first.z), size, columns), weight.x),
    weight.y
  );
  let high = mix(
    mix(lutColorGrading_read(vec3i(first.xy, last.z), size, columns), lutColorGrading_read(vec3i(last.x, first.y, last.z), size, columns), weight.x),
    mix(lutColorGrading_read(vec3i(first.x, last.yz), size, columns), lutColorGrading_read(last, size, columns), weight.x),
    weight.y
  );
  return mix(low, high, weight.z);
}
`;

/** Manual 1D interpolation permits numeric textures without a filtering sampler. */
const WGSL_SHAPER = /* wgsl */ `
@group(0) @binding(auto) var colorLutShaper: texture_2d<f32>;

fn lutColorGrading_readShaper(value: f32, size: i32, width: i32) -> vec3f {
  let coordinate = value * f32(size - 1);
  let first = i32(floor(coordinate));
  let last = min(first + 1, size - 1);
  return mix(textureLoad(colorLutShaper, vec2i(first % width, first / width), 0).rgb,
    textureLoad(colorLutShaper, vec2i(last % width, last / width), 0).rgb, fract(coordinate));
}

fn lutColorGrading_shape(input: vec3f) -> vec3f {
  let dimensions = vec2i(textureDimensions(colorLutShaper, 0));
  let size = select(dimensions.x, i32(lutColorGrading.shaperSize), lutColorGrading.shaperSize >= 2.0);
  if (size > dimensions.x * dimensions.y) { return input; }
  let rgb = lutColorGrading_normalize(input, lutColorGrading.shaperDomainMin, lutColorGrading.shaperDomainMax);
  return vec3f(lutColorGrading_readShaper(rgb.r, size, dimensions.x).r,
    lutColorGrading_readShaper(rgb.g, size, dimensions.x).g, lutColorGrading_readShaper(rgb.b, size, dimensions.x).b);
}
`;

/** Fields and matching lookup functions for WebGL. */
const GLSL_SHARED = /* glsl */ `
layout(std140) uniform lutColorGradingUniforms {
  vec3 domainMin;
  vec3 domainMax;
  vec3 shaperDomainMin;
  vec3 shaperDomainMax;
  float intensity;
  float lutSize;
  float shaperSize;
  float interpolationMode;
} lutColorGrading;

vec3 lutColorGrading_normalize(vec3 value, vec3 lower, vec3 upper) {
  vec3 span = upper - lower;
  return clamp((value - lower) / mix(vec3(1.0), span, greaterThan(span, vec3(0.0))), 0.0, 1.0);
}

`;

/** 3D sampling for the GLSL cube variants. */
const GLSL_LUT = /* glsl */ `
uniform sampler2D colorLut;

vec3 lutColorGrading_read(ivec3 index, int size, int columns) {
  ivec2 tile = ivec2(index.z % columns, index.z / columns) * size;
  return texelFetch(colorLut, tile + index.xy, 0).rgb;
}

vec3 lutColorGrading_tetrahedral(ivec3 first, ivec3 last, vec3 weight, int size, int columns) {
  float largest = max(weight.r, max(weight.g, weight.b));
  float smallest = min(weight.r, min(weight.g, weight.b));
  float middle = weight.r + weight.g + weight.b - largest - smallest;
  ivec3 largestAxis = weight.r == largest ? ivec3(1, 0, 0)
    : weight.g == largest ? ivec3(0, 1, 0) : ivec3(0, 0, 1);
  ivec3 smallestAxis = weight.b == smallest ? ivec3(0, 0, 1)
    : weight.g == smallest ? ivec3(0, 1, 0) : ivec3(1, 0, 0);
  ivec3 interval = last - first;
  return (1.0 - largest) * lutColorGrading_read(first, size, columns)
    + (largest - middle) * lutColorGrading_read(first + interval * largestAxis, size, columns)
    + (middle - smallest) * lutColorGrading_read(last - interval * smallestAxis, size, columns)
    + smallest * lutColorGrading_read(last, size, columns);
}

vec3 lutColorGrading_lookup(vec3 inputColor, int size, int columns) {
  vec3 coordinate = lutColorGrading_normalize(inputColor, lutColorGrading.domainMin, lutColorGrading.domainMax) * float(size - 1);
  ivec3 first = ivec3(floor(coordinate));
  ivec3 last = min(first + ivec3(1), ivec3(size - 1));
  vec3 weight = fract(coordinate);
  if (lutColorGrading.interpolationMode != 0.0) {
    return lutColorGrading_tetrahedral(first, last, weight, size, columns);
  }
  vec3 low = mix(
    mix(lutColorGrading_read(first, size, columns), lutColorGrading_read(ivec3(last.x, first.yz), size, columns), weight.x),
    mix(lutColorGrading_read(ivec3(first.x, last.y, first.z), size, columns), lutColorGrading_read(ivec3(last.xy, first.z), size, columns), weight.x),
    weight.y
  );
  vec3 high = mix(
    mix(lutColorGrading_read(ivec3(first.xy, last.z), size, columns), lutColorGrading_read(ivec3(last.x, first.y, last.z), size, columns), weight.x),
    mix(lutColorGrading_read(ivec3(first.x, last.yz), size, columns), lutColorGrading_read(last, size, columns), weight.x),
    weight.y
  );
  return mix(low, high, weight.z);
}
`;

/** Manual WebGL interpolation of the optional 1D shaper texture. */
const GLSL_SHAPER = /* glsl */ `
uniform sampler2D colorLutShaper;

vec3 lutColorGrading_readShaper(float value, int size, int width) {
  float coordinate = value * float(size - 1);
  int first = int(floor(coordinate));
  int last = min(first + 1, size - 1);
  return mix(texelFetch(colorLutShaper, ivec2(first % width, first / width), 0).rgb,
    texelFetch(colorLutShaper, ivec2(last % width, last / width), 0).rgb, fract(coordinate));
}

vec3 lutColorGrading_shape(vec3 inputColor) {
  ivec2 dimensions = textureSize(colorLutShaper, 0);
  int size = lutColorGrading.shaperSize >= 2.0 ? int(lutColorGrading.shaperSize) : dimensions.x;
  if (size > dimensions.x * dimensions.y) { return inputColor; }
  vec3 rgb = lutColorGrading_normalize(inputColor, lutColorGrading.shaperDomainMin, lutColorGrading.shaperDomainMax);
  return vec3(lutColorGrading_readShaper(rgb.r, size, dimensions.x).r,
    lutColorGrading_readShaper(rgb.g, size, dimensions.x).g, lutColorGrading_readShaper(rgb.b, size, dimensions.x).b);
}
`;

/** Generates the WGSL entry point with only the selected bindings. */
function makeLookupWGSL(mode: LookupMode): string {
  const input = mode === 'cube' ? 'color.rgb' : 'lutColorGrading_shape(color.rgb)';
  const cube =
    mode === 'shaper'
      ? ''
      : /* wgsl */ `
  let dimensions = vec2i(textureDimensions(colorLut, 0));
  let size = select(dimensions.y, i32(lutColorGrading.lutSize), lutColorGrading.lutSize >= 2.0);
  if (size < 2 || any(dimensions % vec2i(size) != vec2i(0))) { return color; }
  let columns = dimensions.x / size;
  let rows = dimensions.y / size;
  if (columns * rows < size) { return color; }
`;
  return /* wgsl */ `${WGSL_SHARED}${cube ? WGSL_LUT : ''}${mode === 'cube' ? '' : WGSL_SHAPER}
fn lutColorGrading_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  ${cube}
  let graded = ${cube ? `lutColorGrading_lookup(${input}, size, columns)` : input};
  return vec4f(mix(color.rgb, graded, clamp(lutColorGrading.intensity, 0.0, 1.0)), color.a);
}
`;
}

/** Generates the GLSL entry point with only the selected bindings. */
function makeLookupGLSL(mode: LookupMode): string {
  const input = mode === 'cube' ? 'color.rgb' : 'lutColorGrading_shape(color.rgb)';
  const cube =
    mode === 'shaper'
      ? ''
      : /* glsl */ `
  ivec2 dimensions = textureSize(colorLut, 0);
  int size = lutColorGrading.lutSize >= 2.0 ? int(lutColorGrading.lutSize) : dimensions.y;
  if (size < 2 || any(notEqual(dimensions % size, ivec2(0)))) { return color; }
  int columns = dimensions.x / size;
  int rows = dimensions.y / size;
  if (columns * rows < size) { return color; }
`;
  return /* glsl */ `${GLSL_SHARED}${cube ? GLSL_LUT : ''}${mode === 'cube' ? '' : GLSL_SHAPER}
vec4 lutColorGrading_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  ${cube}
  vec3 graded = ${cube ? `lutColorGrading_lookup(${input}, size, columns)` : input};
  return vec4(mix(color.rgb, graded, clamp(lutColorGrading.intensity, 0.0, 1.0)), color.a);
}
`;
}

/** Default shader values match the original single-row trilinear effect. */
const DEFAULTS = {
  domainMin: [0, 0, 0],
  domainMax: [1, 1, 1],
  shaperDomainMin: [0, 0, 0],
  shaperDomainMax: [1, 1, 1],
  intensity: 1,
  lutSize: 0,
  shaperSize: 0
} as const;

/** Samples the 3D table without requiring a shaper texture. */
const module = {
  name: 'lutColorGrading',
  source: makeLookupWGSL('cube'),
  fs: makeLookupGLSL('cube'),
  props: {} as LutUniforms,
  uniformTypes: {
    domainMin: 'vec3<f32>',
    domainMax: 'vec3<f32>',
    shaperDomainMin: 'vec3<f32>',
    shaperDomainMax: 'vec3<f32>',
    intensity: 'f32',
    lutSize: 'f32',
    shaperSize: 'f32',
    interpolationMode: 'f32'
  },
  defaultUniforms: {...DEFAULTS, interpolationMode: 0},
  bindingLayout: [{name: 'colorLut', group: 0, sampleType: 'unfilterable-float'}]
} as const satisfies ShaderModule<LutUniforms>;

/** The opt-in variant samples the 1D shaper before the 3D table. */
const moduleWithShaper = {
  ...module,
  source: makeLookupWGSL('shaper-cube'),
  fs: makeLookupGLSL('shaper-cube'),
  bindingLayout: [
    ...module.bindingLayout,
    {name: 'colorLutShaper', group: 0, sampleType: 'unfilterable-float'}
  ]
} as const satisfies ShaderModule<LutUniforms>;

/** The standalone 1D variant requires no 3D table. */
const moduleShaperOnly = {
  ...module,
  source: makeLookupWGSL('shaper'),
  fs: makeLookupGLSL('shaper'),
  bindingLayout: [{name: 'colorLutShaper', group: 0, sampleType: 'unfilterable-float'}]
} as const satisfies ShaderModule<LutUniforms>;

/**
 * Grades RGB through a caller-owned packed `colorLut` texture and keeps source alpha.
 * Use numeric textures and supply the input domains in the table's color encoding.
 * Use mode `shaper` for a 1D table or `shaper-cube` to run it before the cube.
 */
export const lutColorGradingEffect = {
  name: module.name,
  optionDefaults: {...DEFAULTS, interpolation: 'trilinear', mode: 'cube'},
  optionUniforms: {
    lutColorGrading: {
      domainMin: {option: 'domainMin'},
      domainMax: {option: 'domainMax'},
      shaperDomainMin: {option: 'shaperDomainMin'},
      shaperDomainMax: {option: 'shaperDomainMax'},
      intensity: {option: 'intensity'},
      lutSize: {option: 'lutSize'},
      shaperSize: {option: 'shaperSize'},
      interpolationMode: {option: 'interpolation', values: {trilinear: 0, tetrahedral: 1}}
    }
  },
  passes: [{kind: 'filter', module, output: 'previous'}],
  variants: {
    option: 'mode',
    values: {
      shaper: {passes: [{kind: 'filter', module: moduleShaperOnly, output: 'previous'}]},
      'shaper-cube': {passes: [{kind: 'filter', module: moduleWithShaper, output: 'previous'}]}
    }
  }
} as const satisfies ConfigurableEffectDefinition<LutColorGradingProps, never>;
