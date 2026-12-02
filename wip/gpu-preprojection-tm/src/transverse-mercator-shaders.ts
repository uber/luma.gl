// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Spike code. WGSL and GLSL ES 3.00 versions of
// transverse-mercator-double-single.ts. Error-free transformations after Dekker (1971) and
// Knuth (TAOCP 4.2.2); series after Karney (2011). Each rounding step of the error-free
// transformations passes through an integer-OR fence with run-time zero bits, the technique of
// fp64-arithmetic-wgsl.ts in modules/shaders, so fast-math reassociation and FMA contraction
// cannot remove the error terms.

/** Options of the generated shader sources. */
export type TransverseMercatorShaderOptions = {
  /**
   * Fence every rounding step of the error-free transformations with an integer OR (default
   * true). `false` gives the earlier unfenced code, to compare drivers that reassociate.
   */
  fence?: boolean;
};

/** Shared body of the shaders, written in a WGSL / GLSL common subset through macros. */
function getShaderBody(language: 'wgsl' | 'glsl', fence: boolean): string {
  const wgsl = language === 'wgsl';
  const vec2 = wgsl ? 'vec2f' : 'vec2';
  const fn = (name: string, parameters: string, returnType: string): string => {
    if (wgsl) {
      const wgslParameters = parameters
        .split(',')
        .filter(Boolean)
        .map(parameter => {
          const [type, parameterName] = parameter.trim().split(/\s+/);
          return `${parameterName}: ${type === 'float' ? 'f32' : type === 'vec2' ? 'vec2f' : type}`;
        })
        .join(', ');
      return `fn ${name}(${wgslParameters}) -> ${returnType === 'float' ? 'f32' : 'vec2f'}`;
    }
    return `${returnType} ${name}(${parameters})`;
  };
  const constant = wgsl ? 'let' : 'float';
  const vector = wgsl ? 'let' : 'vec2';
  const fenceBody = !fence
    ? 'return value;'
    : wgsl
      ? 'return bitcast<f32>(bitcast<u32>(value) | zeroBits);'
      : 'return uintBitsToFloat(floatBitsToUint(value) | zeroBits);';
  // Every value that an error-free transformation needs as a separately rounded binary32 result
  // passes through fenceFloat. The fence is an integer OR with zeroBits, which is 0 only at run
  // time (bits of the uniform 1.0 XOR 0x3f800000). Fast-math compilers (Metal, FXC, DXC) may
  // reassociate float expressions and contract a * b - c into an FMA; both remove the error
  // terms. They do not see through an integer operation with a runtime operand, so the value
  // must be rounded and stored as binary32 before the next operation.
  return `
${fn('fenceFloat', 'float value', 'float')} {
  ${fenceBody}
}
${fn('twoSum', 'float a, float b', 'vec2')} {
  ${constant} s = fenceFloat(a + b);
  ${constant} bVirtual = fenceFloat(s - a);
  ${constant} aVirtual = fenceFloat(s - bVirtual);
  ${constant} aError = fenceFloat(a - aVirtual);
  ${constant} bError = fenceFloat(b - bVirtual);
  return ${vec2}(s, fenceFloat(aError + bError));
}
${fn('quickTwoSum', 'float a, float b', 'vec2')} {
  ${constant} s = fenceFloat(a + b);
  return ${vec2}(s, fenceFloat(b - fenceFloat(s - a)));
}
${fn('splitFloat', 'float a', 'vec2')} {
  ${constant} scaled = fenceFloat(4097.0 * a);
  ${constant} high = fenceFloat(scaled - fenceFloat(scaled - a));
  return ${vec2}(high, fenceFloat(a - high));
}
${fn('twoProduct', 'float a, float b', 'vec2')} {
  ${constant} p = fenceFloat(a * b);
  ${vector} aSplit = splitFloat(a);
  ${vector} bSplit = splitFloat(b);
  ${constant} highProduct = fenceFloat(aSplit.x * bSplit.x);
  ${constant} crossProduct1 = fenceFloat(aSplit.x * bSplit.y);
  ${constant} crossProduct2 = fenceFloat(aSplit.y * bSplit.x);
  ${constant} lowProduct = fenceFloat(aSplit.y * bSplit.y);
  ${constant} error1 = fenceFloat(highProduct - p);
  ${constant} error2 = fenceFloat(error1 + crossProduct1);
  ${constant} error3 = fenceFloat(error2 + crossProduct2);
  return ${vec2}(p, fenceFloat(error3 + lowProduct));
}
${fn('addDS', 'vec2 a, vec2 b', 'vec2')} {
  ${vector} s = twoSum(a.x, b.x);
  ${vector} t = twoSum(a.y, b.y);
  ${vector} h = quickTwoSum(s.x, fenceFloat(s.y + t.x));
  return quickTwoSum(h.x, fenceFloat(h.y + t.y));
}
${fn('subtractDS', 'vec2 a, vec2 b', 'vec2')} {
  return addDS(a, -b);
}
${fn('addFloat', 'vec2 a, float b', 'vec2')} {
  ${vector} s = twoSum(a.x, b);
  return quickTwoSum(s.x, fenceFloat(s.y + a.y));
}
${fn('multiplyDS', 'vec2 a, vec2 b', 'vec2')} {
  ${vector} p = twoProduct(a.x, b.x);
  ${constant} crossSum = fenceFloat(fenceFloat(a.x * b.y) + fenceFloat(a.y * b.x));
  return quickTwoSum(p.x, fenceFloat(p.y + crossSum));
}
${fn('multiplyFloat', 'vec2 a, float b', 'vec2')} {
  ${vector} p = twoProduct(a.x, b);
  return quickTwoSum(p.x, fenceFloat(p.y + fenceFloat(a.y * b)));
}
${fn('divideDS', 'vec2 a, vec2 b', 'vec2')} {
  // A fast-math divide can be inexact by a few ulp: the two remainder steps correct it.
  ${constant} first = fenceFloat(a.x / b.x);
  ${vector} remainder = subtractDS(a, multiplyFloat(b, first));
  ${constant} second = fenceFloat(remainder.x / b.x);
  ${vector} secondRemainder = subtractDS(remainder, multiplyFloat(b, second));
  ${constant} third = fenceFloat(secondRemainder.x / b.x);
  return addFloat(quickTwoSum(first, second), third);
}
${fn('sineTail', 'float x', 'float')} {
  ${constant} s = x * x;
  return (x * s) * (-1.0 / 6.0 + s * (1.0 / 120.0 + s * (-1.0 / 5040.0 + s * (1.0 / 362880.0))));
}
${fn('cosineTail', 'float x', 'float')} {
  ${constant} s = x * x;
  return (s * s) * (1.0 / 24.0 + s * (-1.0 / 720.0 + s * (1.0 / 40320.0)));
}
${fn('arctangentTail', 'float x', 'float')} {
  ${constant} s = x * x;
  return (x * s) * (-1.0 / 3.0 + s * (1.0 / 5.0 + s * (-1.0 / 7.0 + s * (1.0 / 9.0 - s / 11.0))));
}
${fn('hyperbolicArctangentTail', 'float x', 'float')} {
  ${constant} s = x * x;
  return (x * s) * (1.0 / 3.0 + s * (1.0 / 5.0 + s * (1.0 / 7.0 + s * (1.0 / 9.0 + s / 11.0))));
}
${fn('smallSine', 'float x', 'float')} {
  return x + sineTail(x);
}
${fn('smallHyperbolicSine', 'float x', 'float')} {
  ${constant} s = x * x;
  return x + (x * s) * (1.0 / 6.0 + s * (1.0 / 120.0 + s * (1.0 / 5040.0 + s * (1.0 / 362880.0 + s / 39916800.0))));
}
${fn('smallCosine', 'float x', 'float')} {
  return (1.0 - (x * x) * 0.5) + cosineTail(x);
}
${fn('addAngle', 'float baseCosine, float baseSine, float delta', 'vec2')} {
  ${constant} cosine = smallCosine(delta);
  ${constant} sine = smallSine(delta);
  return ${vec2}(baseCosine * cosine - baseSine * sine, baseSine * cosine + baseCosine * sine);
}
${fn('cosineDS', 'vec2 x', 'vec2')} {
  ${vector} square = multiplyDS(x, x);
  // The runtime 'one', not a literal 1.0: before the fences, SwiftShader dropped the TwoSum
  // error term when one operand was a compile-time constant (cos(1 deg) wrong by 4.4e-8).
  return addFloat(subtractDS(${vec2}(one, 0.0), square * 0.5), cosineTail(x.x));
}
`;
}

/** Per-point projection body shared by both languages; reads the `values` uniform array. */
function getProjectBody(language: 'wgsl' | 'glsl'): string {
  const wgsl = language === 'wgsl';
  const constant = wgsl ? 'let' : 'float';
  const vector = wgsl ? 'let' : 'vec2';
  const mutable = wgsl ? 'var' : 'float';
  const loop = (body: string): string =>
    wgsl
      ? `for (var index = 0u; index < 6u; index++) {\n    let harmonic = f32(index + 1u);\n${body}\n  }`
      : `for (int index = 0; index < 6; index++) {\n    float harmonic = float(index + 1);\n${body}\n  }`;
  const coefficient = (base: number): string =>
    wgsl
      ? `values[(${base}u + index) / 4u][(${base}u + index) % 4u]`
      : `values[(${base} + index) / 4][(${base} + index) % 4]`;
  return `
  ${vector} degreesToRadians = values[1].xy;
  ${vector} latitudeOffset = multiplyDS(subtractDS(position.zw, values[0].zw), degreesToRadians);
  ${vector} longitude = multiplyDS(subtractDS(position.xy, values[0].xy), degreesToRadians);

  // Builtin sin/cos are avoided: WGSL allows 2^-11 absolute error and SwiftShader shows 1e-4.
  ${constant} offset = latitudeOffset.x;
  ${constant} baseCosine = addAngle(values[9].x, values[9].y, offset).x;
  ${constant} twiceBaseCosine = 2.0 * baseCosine;
  ${mutable} cosine = baseCosine;
  ${mutable} previousCosine = 1.0;
  ${mutable} conformalCorrection = 0.0;
  ${loop(`    ${constant} difference = harmonic * offset;
    conformalCorrection = conformalCorrection + (2.0 * ${coefficient(20)}) * (cosine * smallSine(difference));
    ${constant} nextCosine = twiceBaseCosine * cosine - previousCosine;
    previousCosine = cosine;
    cosine = nextCosine;`)}
  ${vector} conformalOffset = addFloat(latitudeOffset, conformalCorrection);

  ${vector} sineOffset = addFloat(conformalOffset, sineTail(conformalOffset.x));
  ${vector} cosineOffset = cosineDS(conformalOffset);
  ${vector} sineOrigin = values[2].xy;
  ${vector} cosineOrigin = values[2].zw;
  ${vector} sineConformal = addDS(multiplyDS(sineOrigin, cosineOffset), multiplyDS(cosineOrigin, sineOffset));
  ${vector} cosineConformal = subtractDS(multiplyDS(cosineOrigin, cosineOffset), multiplyDS(sineOrigin, sineOffset));

  ${vector} sineLongitude = addFloat(longitude, sineTail(longitude.x));
  ${vector} cosineLongitude = cosineDS(longitude);

  ${vector} x = multiplyDS(cosineConformal, cosineLongitude);
  ${vector} sineRotation = values[3].xy;
  ${vector} cosineRotation = values[3].zw;
  ${vector} rotatedX = addDS(multiplyDS(x, cosineRotation), multiplyDS(sineConformal, sineRotation));
  ${vector} rotatedY = subtractDS(multiplyDS(sineConformal, cosineRotation), multiplyDS(x, sineRotation));
  ${vector} tangent = divideDS(rotatedY, rotatedX);
  ${vector} northingOffset = addFloat(tangent, arctangentTail(tangent.x));

  ${vector} argument = multiplyDS(cosineConformal, sineLongitude);
  ${vector} easting = addFloat(argument, hyperbolicArctangentTail(argument.x));
  ${vector} eastingOffset = subtractDS(easting, values[4].xy);

  ${constant} originEasting = values[4].x + values[4].y;
  ${vector} seriesBase = addAngle(values[9].z, values[9].w, northingOffset.x);
  ${constant} baseImaginary = 2.0 * originEasting + eastingOffset.x;
  ${constant} twiceSeriesCosine = 2.0 * seriesBase.x;
  ${constant} twiceHyperbolicCosine = 2.0 * cosh(baseImaginary);
  ${mutable} seriesCosine = seriesBase.x;
  ${mutable} seriesSine = seriesBase.y;
  ${mutable} hyperbolicCosine = cosh(baseImaginary);
  ${mutable} hyperbolicSine = smallHyperbolicSine(baseImaginary);
  ${mutable} previousSeriesCosine = 1.0;
  ${mutable} previousSeriesSine = 0.0;
  ${mutable} previousHyperbolicCosine = 1.0;
  ${mutable} previousHyperbolicSine = 0.0;
  ${mutable} seriesReal = 0.0;
  ${mutable} seriesImaginary = 0.0;
  ${loop(`    ${constant} coefficient = 2.0 * ${coefficient(28)};
    ${constant} differenceReal = harmonic * northingOffset.x;
    ${constant} differenceImaginary = harmonic * eastingOffset.x;
    ${constant} cosineReal = seriesCosine * hyperbolicCosine;
    ${constant} cosineImaginary = -(seriesSine * hyperbolicSine);
    ${constant} sineReal = smallSine(differenceReal) * cosh(differenceImaginary);
    ${constant} sineImaginary = smallCosine(differenceReal) * smallHyperbolicSine(differenceImaginary);
    seriesReal = seriesReal + coefficient * (cosineReal * sineReal - cosineImaginary * sineImaginary);
    seriesImaginary = seriesImaginary + coefficient * (cosineReal * sineImaginary + cosineImaginary * sineReal);
    ${constant} nextSeriesCosine = twiceSeriesCosine * seriesCosine - previousSeriesCosine;
    ${constant} nextSeriesSine = twiceSeriesCosine * seriesSine - previousSeriesSine;
    ${constant} nextHyperbolicCosine = twiceHyperbolicCosine * hyperbolicCosine - previousHyperbolicCosine;
    ${constant} nextHyperbolicSine = twiceHyperbolicCosine * hyperbolicSine - previousHyperbolicSine;
    previousSeriesCosine = seriesCosine;
    previousSeriesSine = seriesSine;
    previousHyperbolicCosine = hyperbolicCosine;
    previousHyperbolicSine = hyperbolicSine;
    seriesCosine = nextSeriesCosine;
    seriesSine = nextSeriesSine;
    hyperbolicCosine = nextHyperbolicCosine;
    hyperbolicSine = nextHyperbolicSine;`)}
  ${vector} totalNorthing = addFloat(northingOffset, seriesReal);
  ${vector} totalEasting = addFloat(eastingOffset, seriesImaginary);

  ${vector} scale = values[1].zw;
  ${vector} eastingMetres = multiplyDS(scale, totalEasting);
  ${vector} northingMetres = multiplyDS(scale, totalNorthing);
`;
}

/** Generated shader sources of the transverse Mercator kernel. */
export type TransverseMercatorShaders = {
  /** WGSL compute shader: one invocation per point, workgroup size 256. */
  wgsl: string;
  /** GLSL ES 3.00 transform-feedback vertex shader: one vertex per point, output `offsets`. */
  glslVertex: string;
};

/** Builds the WGSL and GLSL sources; `fence: false` removes the error-free-transform fences. */
export function getTransverseMercatorShaders(
  options: TransverseMercatorShaderOptions = {}
): TransverseMercatorShaders {
  const fence = options.fence ?? true;
  const wgsl = /* wgsl */ `\
struct TransverseMercatorUniforms {
  values: array<vec4f, 10>,
};

@group(0) @binding(0) var<uniform> uniforms: TransverseMercatorUniforms;
@group(0) @binding(1) var<storage, read> positions: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> offsets: array<vec4f>;

var<private> one: f32;
var<private> zeroBits: u32;
var<private> values: array<vec4f, 10>;
${getShaderBody('wgsl', fence)}
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pointIndex = id.x;
  if (pointIndex >= arrayLength(&positions)) {
    return;
  }
  values = uniforms.values;
  one = values[6].z;
  zeroBits = bitcast<u32>(one) ^ 0x3f800000u;
  let position = positions[pointIndex];
${getProjectBody('wgsl')}
  offsets[pointIndex] = vec4f(eastingMetres, northingMetres);
}
`;
  const glslVertex = /* glsl */ `\
#version 300 es
precision highp float;
precision highp int;

uniform vec4 values[10];
in vec4 position;
out vec4 offsets;

float one;
uint zeroBits;
${getShaderBody('glsl', fence)}
void main() {
  one = values[6].z;
  zeroBits = floatBitsToUint(one) ^ 0x3f800000u;
${getProjectBody('glsl')}
  offsets = vec4(eastingMetres, northingMetres);
  gl_Position = vec4(0.0);
}
`;
  return {wgsl, glslVertex};
}

/** Default (fenced) sources, built once at module load. */
const FENCED_SHADERS = getTransverseMercatorShaders();

/** WGSL compute shader with fenced error-free transformations. */
export const TRANSVERSE_MERCATOR_WGSL = FENCED_SHADERS.wgsl;

/** GLSL ES 3.00 transform-feedback vertex shader with fenced error-free transformations. */
export const TRANSVERSE_MERCATOR_GLSL_VERTEX = FENCED_SHADERS.glslVertex;

/** Trivial fragment shader required to link the transform-feedback program. */
export const TRANSVERSE_MERCATOR_GLSL_FRAGMENT = /* glsl */ `\
#version 300 es
precision highp float;
out vec4 color;
void main() {
  color = vec4(0.0);
}
`;
