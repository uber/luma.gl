// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuProj.

import type {Device} from '@luma.gl/core/api';
import {fp64arithmetic, type ShaderModule} from '@luma.gl/shaders';
import {nextFloat32} from '../utils/float32';
import {
  GEOSPATIAL_INTEGER_FP64_ARITHMETIC_MODULE,
  getClassicFP64Defines,
  getPlatformFP64Arithmetic
} from '../gpu-geospatial/geospatial-utils';
import {evaluateProjectionPlan, findProjectionPatch, packProjectionPlan} from './projection-plan';
import {getProjectionShaderFunctions} from './projection-shader';
import {getProjectionProgramMetadata, type ProjectionProgramMetadata} from './projection-metadata';
import type {ProjectionCoordinates, ProjectionPlan, ProjectionPrecision} from './types';
import {
  evaluateConic,
  getConicBounds,
  getConicParameters,
  getConicStage,
  CONIC_GEOGRAPHIC_BOUNDS,
  CONIC_SHADER_FUNCTIONS,
  type ConicOperation
} from './projection-conic';
import {
  evaluateLongitudeWrap,
  getLongitudeWrapParameters,
  getLongitudeWrapStage,
  type LongitudeWrapOperation
} from './projection-longitude-wrap';
import {
  evaluateWebMercator,
  getWebMercatorBounds,
  getWebMercatorStage,
  type WebMercatorOperation
} from './projection-web-mercator';
import {
  evaluateTransverseMercator,
  getTransverseMercatorBounds,
  getTransverseMercatorParameters,
  getTransverseMercatorStage,
  TRANSVERSE_MERCATOR_GEOGRAPHIC_BOUNDS,
  TRANSVERSE_MERCATOR_SHADER_FUNCTIONS,
  type TransverseMercatorOperation
} from './projection-transverse-mercator';

/** Explicit operations; adaptive inversion requires a separately validated inverse plan. */
export type ProjectionOperation =
  | {type: 'axis'; order: readonly [0, 1] | readonly [1, 0]}
  | {type: 'unit'; factor: number; inverse?: boolean}
  | {type: 'affine'; scale: ProjectionCoordinates; offset: ProjectionCoordinates; inverse?: boolean}
  | WebMercatorOperation
  | TransverseMercatorOperation
  | ConicOperation
  | LongitudeWrapOperation
  | {type: 'adaptive'; plan: ProjectionPlan; inversePlan?: ProjectionPlan};

/** A two-dimensional operation sequence. Analytic float32 stages must be explicitly opted into. */
export type ProjectionProgram = {
  operations: readonly ProjectionOperation[];
  precision: ProjectionPrecision;
  /** Opt into float32 stages and origin subtraction for local-f32 output. Defaults to double-single. */
  arithmetic?: 'float32' | 'double-single';
  /** Absolute origin subtracted only at the final local-f32 output boundary. Defaults to zero. */
  destinationOrigin?: ProjectionCoordinates;
};

export type ProjectionInputFormat = 'float32x2' | 'float32x4' | 'uint32x4';

/** Caller embeds this source and binds the parameter buffer, retaining submission ownership. */
export type ProjectionShader = {
  source: string;
  modules: ShaderModule[];
  defines: Record<string, boolean>;
  entryPoint: string;
  bindingName: string;
  inputType: 'vec2f' | 'vec4f' | 'vec4u';
  outputType: 'vec2f' | 'vec4f';
};

/** CPU-compiled static shader and packed parameters; owns no GPU resources. */
export class CompiledProjection {
  readonly precision: ProjectionPrecision;
  readonly arithmetic: NonNullable<ProjectionProgram['arithmetic']>;
  readonly inputFormat: ProjectionInputFormat;
  readonly destinationOrigin: ProjectionCoordinates;
  readonly metadata: ProjectionProgramMetadata;
  private readonly parameterWords: Uint32Array;
  private readonly shaderSource: string;

  constructor(program: ProjectionProgram, inputFormat: ProjectionInputFormat = 'float32x2') {
    this.precision = program.precision;
    this.arithmetic = program.arithmetic ?? 'double-single';
    this.inputFormat = inputFormat;
    this.destinationOrigin = [...(program.destinationOrigin ?? [0, 0])];
    const compiled = compileProgram(program, inputFormat);
    this.parameterWords = compiled.parameters;
    this.shaderSource = compiled.source;
    this.metadata = getProjectionProgramMetadata(program, inputFormat);
  }

  /** Returns a copy so callers cannot mutate this compiled program's parameter snapshot. */
  packParameters(): Uint32Array {
    return this.parameterWords.slice();
  }

  /** Namespace permits several independent transformations in one consumer shader. */
  getShader(
    options: {
      namespace?: string;
      parameterOffset?: number;
      /**
       * fp64 arithmetic for the returned modules and defines. Default `integer`, which needs no
       * uniforms. `classic` uses the full fp64arithmetic module: the consumer must bind its
       * uniform block and upload `ONE` and `SPLIT` before dispatching.
       */
      fp64Arithmetic?: 'integer' | 'classic';
      /**
       * Selects the platform arithmetic when no explicit mode is supplied and retains fp64
       * uniform metadata for render models that reflect every WGSL uniform declaration.
       */
      device?: Device;
    } = {}
  ): ProjectionShader {
    const namespace = options.namespace ?? 'projection';
    const parameterOffset = options.parameterOffset ?? 0;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(namespace) || namespace.includes('__')) {
      throw new Error('projection namespace must be a simple identifier');
    }
    if (
      !Number.isSafeInteger(parameterOffset) ||
      parameterOffset < 0 ||
      parameterOffset + this.parameterWords.length > 0x100000000
    ) {
      throw new Error('projection parameter offset must be a uint32 word offset');
    }
    const {device} = options;
    const arithmetic =
      options.fp64Arithmetic ?? (device ? getPlatformFP64Arithmetic(device) : 'integer');
    const prefix = `projection_${namespace}`;
    const float32 = this.arithmetic === 'float32';
    // Packed binary64 input needs only integer decoding to round once to float32.
    const decodeBinary64 = float32 && this.inputFormat === 'uint32x4';
    return {
      source: this.shaderSource.replace(/PROGRAM|PARAMETER_OFFSET/g, token =>
        token === 'PROGRAM' ? prefix : `${parameterOffset}u`
      ),
      // Integer-controlled arithmetic needs no uniforms. Classic double-single uses the full
      // module, whose uniforms the consumer binds, and every fp64 workaround define.
      modules: float32
        ? decodeBinary64
          ? [GEOSPATIAL_INTEGER_FP64_ARITHMETIC_MODULE]
          : []
        : [
            device || arithmetic === 'classic'
              ? (fp64arithmetic as ShaderModule)
              : GEOSPATIAL_INTEGER_FP64_ARITHMETIC_MODULE
          ],
      defines: float32
        ? decodeBinary64
          ? {LUMA_FP64_INTEGER_ARITHMETIC: true, LUMA_FP64_PREDICATE_ONLY: true}
          : {}
        : arithmetic === 'classic'
          ? getClassicFP64Defines(device?.info.gpu ?? 'unknown')
          : {LUMA_FP64_INTEGER_ARITHMETIC: true},
      entryPoint: `${prefix}_project`,
      bindingName: `${prefix}_parameters`,
      inputType:
        this.inputFormat === 'uint32x4'
          ? 'vec4u'
          : this.inputFormat === 'float32x4'
            ? 'vec4f'
            : 'vec2f',
      outputType: this.precision === 'double-single' ? 'vec4f' : 'vec2f'
    };
  }

  /** Only numeric parameters may change without recompiling consumers. */
  isCompatible(other: CompiledProjection): boolean {
    return (
      this.shaderSource === other.shaderSource &&
      this.parameterWords.length === other.parameterWords.length
    );
  }
}

export function compileProjectionProgram(
  program: ProjectionProgram,
  options: {inputFormat?: ProjectionInputFormat} = {}
): CompiledProjection {
  return new CompiledProjection(program, options.inputFormat);
}

/** Reverses stage order; an adaptive polynomial is never assumed to be its own inverse. */
export function invertProjectionProgram(
  program: ProjectionProgram,
  options: {destinationOrigin?: ProjectionCoordinates} = {}
): ProjectionProgram {
  return {
    precision: program.precision,
    ...(program.arithmetic && {arithmetic: program.arithmetic}),
    destinationOrigin: options.destinationOrigin ?? [0, 0],
    operations: [...program.operations].reverse().map(operation => {
      switch (operation.type) {
        case 'longitude-wrap':
          throw new Error('longitude normalization discards turns and has no automatic inverse');
        case 'axis':
          return {...operation, order: [...operation.order]};
        case 'unit':
          return {...operation, inverse: !operation.inverse};
        case 'affine':
        case 'web-mercator':
        case 'transverse-mercator':
        case 'lambert-conformal-conic':
        case 'albers-equal-area':
          return {...operation, inverse: !operation.inverse};
        case 'adaptive':
          if (!operation.inversePlan) {
            throw new Error('adaptive inversion requires an inverse projection plan');
          }
          return {type: 'adaptive', plan: operation.inversePlan, inversePlan: operation.plan};
      }
    })
  };
}

/** Binary64 reference, returning absolute coordinates. This is not a GPU rounding simulator. */
export function evaluateProjectionProgram(
  program: ProjectionProgram,
  coordinates: ProjectionCoordinates
): {position: ProjectionCoordinates; valid: boolean} {
  let position: ProjectionCoordinates = coordinates;
  for (const operation of program.operations) {
    if (!position.every(Number.isFinite)) {
      return {position: [0, 0], valid: false};
    }
    switch (operation.type) {
      case 'longitude-wrap': {
        const longitude = evaluateLongitudeWrap(operation, position[0]);
        if (longitude === null) return {position: [0, 0], valid: false};
        position = [longitude, position[1]];
        break;
      }
      case 'axis':
        position = [position[operation.order[0]], position[operation.order[1]]];
        break;
      case 'unit':
        position = operation.inverse
          ? [position[0] / operation.factor, position[1] / operation.factor]
          : [position[0] * operation.factor, position[1] * operation.factor];
        break;
      case 'affine':
        position = operation.inverse
          ? [
              (position[0] - operation.offset[0]) / operation.scale[0],
              (position[1] - operation.offset[1]) / operation.scale[1]
            ]
          : [
              position[0] * operation.scale[0] + operation.offset[0],
              position[1] * operation.scale[1] + operation.offset[1]
            ];
        break;
      case 'web-mercator':
      case 'transverse-mercator':
      case 'lambert-conformal-conic':
      case 'albers-equal-area': {
        const bounds =
          operation.type === 'web-mercator'
            ? getWebMercatorBounds(operation)
            : operation.type === 'transverse-mercator'
              ? getTransverseMercatorBounds(operation)
              : getConicBounds(operation);
        if (position.some((value, axis) => value < bounds[axis] || value > bounds[axis + 2])) {
          return {position: [0, 0], valid: false};
        }
        const projected =
          operation.type === 'web-mercator'
            ? evaluateWebMercator(operation, position)
            : operation.type === 'transverse-mercator'
              ? evaluateTransverseMercator(operation, position)
              : evaluateConic(operation, position);
        if (!projected) return {position: [0, 0], valid: false};
        position = projected;
        break;
      }
      case 'adaptive':
        if (findProjectionPatch(operation.plan, position) < 0) {
          return {position: [0, 0], valid: false};
        }
        position = evaluateProjectionPlan(operation.plan, position);
        break;
    }
  }
  return position.every(Number.isFinite)
    ? {position, valid: true}
    : {position: [0, 0], valid: false};
}

function compileProgram(
  program: ProjectionProgram,
  inputFormat: ProjectionInputFormat
): {source: string; parameters: Uint32Array} {
  if (
    !['local-f32', 'double-single'].includes(program.precision) ||
    !['float32x2', 'float32x4', 'uint32x4'].includes(inputFormat)
  ) {
    throw new Error('unsupported projection precision or input format');
  }
  const float32 = program.arithmetic === 'float32';
  if (float32 && program.precision !== 'local-f32') {
    throw new Error('float32 projection arithmetic requires local-f32 output');
  }
  const words: number[] = [];
  const appendNumber = (value: number): void => {
    const high = Math.fround(value);
    const low = Math.fround(value - high);
    if (!Number.isFinite(value) || !Number.isFinite(high) || (value !== 0 && high === 0)) {
      throw new Error('projection parameters must fit the double-single exponent range');
    }
    words.push(...new Uint32Array(Float32Array.of(high, low).buffer));
  };
  const appendBounds = (bounds: readonly number[]): void => {
    for (const [boundIndex, value] of bounds.entries()) {
      const high = Math.fround(value);
      let low = Math.fround(value - high);
      // Round bounds inward: a rounded split must never expand the exact binary64 domain.
      const rounded = high + low;
      if ((boundIndex < 2 && rounded < value) || (boundIndex >= 2 && rounded > value)) {
        low = nextFloat32(low, boundIndex < 2);
      }
      words.push(...new Uint32Array(Float32Array.of(high, low).buffer));
    }
  };
  for (const value of program.destinationOrigin ?? [0, 0]) {
    appendNumber(value);
  }
  const functions: string[] = [];
  const stages: string[] = [];
  for (const [index, operation] of program.operations.entries()) {
    const offset = words.length;
    const scalar = (wordOffset: number): string => `PROGRAM_scalar(${wordOffset}u)`;
    if (float32 && !['axis', 'unit', 'affine', 'web-mercator'].includes(operation.type)) {
      throw new Error(`float32 projection arithmetic does not support ${operation.type}`);
    }
    switch (operation.type) {
      case 'longitude-wrap': {
        const {minimum, period, seamTolerance, inputBounds} = getLongitudeWrapParameters(operation);
        for (const value of [minimum, period, seamTolerance]) appendNumber(value);
        appendBounds([inputBounds[0], 0, inputBounds[2], 0]);
        stages.push(getLongitudeWrapStage(offset));
        break;
      }
      case 'axis':
        if (
          !(
            (operation.order[0] === 0 && operation.order[1] === 1) ||
            (operation.order[0] === 1 && operation.order[1] === 0)
          )
        ) {
          throw new Error('projection axes must be a permutation');
        }
        stages.push(
          `value = ${operation.order[0] === 0 ? 'value' : float32 ? 'value.yx' : 'value.zwxy'};`
        );
        break;
      case 'unit':
      case 'affine': {
        const scale: ProjectionCoordinates =
          operation.type === 'unit' ? [operation.factor, operation.factor] : operation.scale;
        const translation: ProjectionCoordinates =
          operation.type === 'unit' ? [0, 0] : operation.offset;
        if (scale.some(value => value === 0)) {
          throw new Error('projection scale must be invertible');
        }
        for (const value of [...scale, ...translation]) {
          appendNumber(value);
        }
        const transform = (coordinate: string, axis: number): string =>
          operation.inverse
            ? `div_fp64(sub_fp64(${coordinate}, ${scalar(offset + 4 + axis * 2)}), ${scalar(offset + axis * 2)})`
            : `sum_fp64(mul_fp64(${coordinate}, ${scalar(offset + axis * 2)}), ${scalar(offset + 4 + axis * 2)})`;
        if (float32) {
          const factors = `vec2f(${scalar(offset)}, ${scalar(offset + 2)})`;
          const origin = `vec2f(${scalar(offset + 4)}, ${scalar(offset + 6)})`;
          stages.push(
            operation.inverse
              ? `value = (value - ${origin}) / ${factors};`
              : `value = value * ${factors} + ${origin};`
          );
        } else {
          stages.push(`value = vec4f(${transform('value.xy', 0)}, ${transform('value.zw', 1)});`);
        }
        break;
      }
      case 'web-mercator':
        stages.push(getWebMercatorStage(operation, offset, float32));
        appendNumber(operation.radius);
        appendBounds(getWebMercatorBounds(operation));
        break;
      case 'transverse-mercator':
        for (const value of getTransverseMercatorParameters(operation)) appendNumber(value);
        appendBounds(getTransverseMercatorBounds(operation));
        appendBounds(TRANSVERSE_MERCATOR_GEOGRAPHIC_BOUNDS);
        if (!functions.includes(TRANSVERSE_MERCATOR_SHADER_FUNCTIONS))
          functions.push(TRANSVERSE_MERCATOR_SHADER_FUNCTIONS);
        stages.push(getTransverseMercatorStage(operation, offset));
        break;
      case 'lambert-conformal-conic':
      case 'albers-equal-area':
        for (const value of getConicParameters(operation)) appendNumber(value);
        appendBounds(getConicBounds(operation));
        appendBounds(CONIC_GEOGRAPHIC_BOUNDS);
        if (!functions.includes(CONIC_SHADER_FUNCTIONS)) functions.push(CONIC_SHADER_FUNCTIONS);
        stages.push(getConicStage(operation, offset));
        break;
      case 'adaptive': {
        if (operation.plan.precision !== 'double-single' || operation.plan.patches.length === 0) {
          throw new Error('program adaptive stages require double-single projection plans');
        }
        for (const word of packProjectionPlan(operation.plan)) {
          words.push(word);
        }
        const boundsOffset = words.length;
        appendBounds(operation.plan.bounds);
        const rawInput = index === 0 && inputFormat === 'uint32x4';
        let source = getProjectionShaderFunctions({
          precise: rawInput,
          doubleSingle: true,
          doubleSingleInput: !rawInput,
          patchCount: operation.plan.patches.length,
          routingNodeCount: operation.plan.routingIndex?.length,
          strictDomains: operation.plan.strictDomains,
          planOffset: offset,
          inputBoundsOffset: boundsOffset
        });
        // Namespace declared symbols, leaving arithmetic dependencies shared across all stages.
        const symbols = [
          ...source.matchAll(/\b(?:fn|struct|const)\s+([A-Za-z_][A-Za-z0-9_]*)/g)
        ].map(match => match[1]);
        const names = new Set(symbols);
        source = source.replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, name =>
          names.has(name) ? `PROGRAM_stage${index}_${name}` : name
        );
        source = source.replace(
          '@group(0) @binding(auto) var<storage, read> projectionPlans: array<u32>;',
          ''
        );
        source = source.replace(
          /projectionPlans\[([^\]]+)\]/g,
          'PROGRAM_parameters[PARAMETER_OFFSET + $1]'
        );
        functions.push(source);
        const argument = rawInput
          ? `PROGRAM_stage${index}_makeRawPoint(position.x, position.y, position.z, position.w)`
          : 'value';
        stages.push(`let stage${index} = PROGRAM_stage${index}_project(${argument}, 0xffffffffu);
  if (stage${index}.valid == 0u) { return invalid; }
  value = stage${index}.position;`);
        break;
      }
      default:
        throw new Error('unsupported projection operation');
    }
    stages.push('if (!PROGRAM_finite(value)) { return invalid; }');
  }
  const inputType =
    inputFormat === 'uint32x4' ? 'vec4u' : inputFormat === 'float32x4' ? 'vec4f' : 'vec2f';
  const outputType = program.precision === 'double-single' ? 'vec4f' : 'vec2f';
  if (float32) {
    const initial =
      inputFormat === 'uint32x4'
        ? 'bitcast<vec2f>(vec2u(PROGRAM_narrowBits(position.yx), PROGRAM_narrowBits(position.wz)))'
        : inputFormat === 'float32x4'
          ? 'vec2f(position.x + position.y, position.z + position.w)'
          : 'position';
    const decodeBinary64 =
      inputFormat === 'uint32x4'
        ? `
fn PROGRAM_narrowBits(words: vec2u) -> u32 {
  let decoded = fp64_decode_bits(words);
  if (decoded.isInf || decoded.isNan) { return 0x7fc00000u; }
  return fp64_make_f32_bits_from_u64(decoded.sign, decoded.significand, decoded.exponent - 52);
}`
        : '';
    const source = `
@group(0) @binding(auto) var<storage, read> PROGRAM_parameters: array<u32>;
struct PROGRAM_Result { position: vec2f, valid: u32 }
fn PROGRAM_scalar(offset: u32) -> f32 {
  return bitcast<f32>(PROGRAM_parameters[PARAMETER_OFFSET + offset]);
}
fn PROGRAM_finite(value: vec2f) -> bool {
  return all((bitcast<vec2u>(value) & vec2u(0x7f800000u)) != vec2u(0x7f800000u));
}
${decodeBinary64}
fn PROGRAM_project(position: ${inputType}, inputValidity: u32) -> PROGRAM_Result {
  let invalid = PROGRAM_Result(vec2f(0.0), 0u);
  if (inputValidity == 0u) { return invalid; }
  var value = ${initial};
  if (!PROGRAM_finite(value)) { return invalid; }
  ${stages.join('\n  ')}
  let local = value - vec2f(PROGRAM_scalar(0u), PROGRAM_scalar(2u));
  if (!PROGRAM_finite(local)) { return invalid; }
  return PROGRAM_Result(local, 1u);
}`;
    return {source, parameters: Uint32Array.from(words)};
  }
  const initial =
    inputFormat === 'uint32x4'
      ? 'vec4f(sub_fp64u32_to_fp64(position.yx, vec2u(0u)), sub_fp64u32_to_fp64(position.wz, vec2u(0u)))'
      : inputFormat === 'float32x4'
        ? 'vec4f(normalize_fp64(position.xy), normalize_fp64(position.zw))'
        : 'vec4f(position.x, 0.0, position.y, 0.0)';
  const rawAdaptive = inputFormat === 'uint32x4' && program.operations[0]?.type === 'adaptive';
  // Retain the parameter binding in inferred GPU layouts even when no scalar is read.
  const parameterGuard =
    words.length === 4 && program.precision === 'double-single'
      ? 'if (arrayLength(&PROGRAM_parameters) <= PARAMETER_OFFSET + 3u) { return invalid; }'
      : '';
  const source = `
@group(0) @binding(auto) var<storage, read> PROGRAM_parameters: array<u32>;
struct PROGRAM_Result { position: ${outputType}, valid: u32 }
fn PROGRAM_scalar(offset: u32) -> vec2f {
  return vec2f(bitcast<f32>(PROGRAM_parameters[PARAMETER_OFFSET + offset]), bitcast<f32>(PROGRAM_parameters[PARAMETER_OFFSET + offset + 1u]));
}
fn PROGRAM_finite(value: vec4f) -> bool { return is_finite_fp64(value.xy) && is_finite_fp64(value.zw); }
${functions.join('\n')}
fn PROGRAM_project(position: ${inputType}, inputValidity: u32) -> PROGRAM_Result {
  let invalid = PROGRAM_Result(${outputType}(0.0), 0u);
  if (inputValidity == 0u) { return invalid; }
  ${parameterGuard}
  var value = ${rawAdaptive ? 'vec4f(0.0)' : initial};
  if (!PROGRAM_finite(value)) { return invalid; }
  ${stages.join('\n  ')}
  ${
    program.precision === 'double-single'
      ? 'return PROGRAM_Result(value, 1u);'
      : `let localX = sub_fp64(value.xy, PROGRAM_scalar(0u));
  let localY = sub_fp64(value.zw, PROGRAM_scalar(2u));
  let local = vec2f(localX.x + localX.y, localY.x + localY.y);
  if (!PROGRAM_finite(vec4f(local.x, 0.0, local.y, 0.0))) { return invalid; }
  return PROGRAM_Result(local, 1u);`
  }
}`;
  return {source, parameters: Uint32Array.from(words)};
}
