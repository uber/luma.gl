// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import {
  getGPUVectorWGSLLayout,
  type GPUVectorWGSLFormat as GPUExpressionNumericFormat
} from '@luma.gl/graph/gpu-data';
import {getGPUExpressionCastWGSL, GPU_EXPRESSION_CAST_WGSL} from '../gpu-core/gpu-expression-cast';
import type {GPUTypeMap} from '@luma.gl/graph/gpu-tables';
import type {GPUDataFrame} from './gpu-data-frame';
import type {GPUDataFrameDerivedColumn} from './gpu-data-frame-query';
import {isGPUScalarFunction, type GPUExpressionUnaryOperator} from './gpu-expression';
import type {
  GPUExpression,
  GPUExpressionBinaryOperator,
  GPUExpressionNode,
  GPUExpressionValue
} from './gpu-expression';

const MINIMUM_SINT32 = -0x80000000;
const MAXIMUM_SINT32 = 0x7fffffff;
const MAXIMUM_UINT32 = 0xffffffff;

/** Portable scalar memory formats accepted by generated dataframe filter kernels. @internal */
export type GPUQueryScalarFormat = 'float32' | 'sint32' | 'uint32';

/** One deduplicated source vector and optional validity sidecar consumed by a predicate. @internal */
export type GPUQueryExpressionColumn = {
  name: string;
  format: GPUExpressionNumericFormat;
  nullable: boolean;
  index: number;
};

/** One fixed-size literal or caller-controlled parameter stored outside shader source. @internal */
export type GPUQueryExpressionControl = {
  name?: string;
  /** Selects native saturation or SQL checked conversion for integer controls. */
  convertInteger?: 'saturate' | 'checked';
  value: GPUExpressionValue;
  format: GPUQueryScalarFormat | 'boolean';
  index: number;
};

/** One selected numeric expression materialized into a source-aligned GPU vector. @internal */
export type GPUQueryExpressionOutput = {
  name: string;
  format: GPUExpressionNumericFormat;
  nullable: boolean;
  value: string;
  valid: string;
  index: number;
  /** Original field for an identity projection, which preserves dictionary semantics. */
  sourceName?: string;
  /** Explicit source metadata for an identity projection. */
  metadata?: ReadonlyMap<string, string>;
};

/** Closed WGSL statements and metadata required by a graph-native dataframe predicate. @internal */
export type GPUQueryExpressionShaderPlan = {
  columns: readonly GPUQueryExpressionColumn[];
  controls: readonly GPUQueryExpressionControl[];
  outputs: readonly GPUQueryExpressionOutput[];
  statements: readonly string[];
  helpers: readonly string[];
  condition: string;
};

/** The WGSL value formats accepted by DataFrame expression lowering. */
type GPUQueryValueFormat = GPUExpressionNumericFormat | 'boolean';

type GPUQueryExpressionShaderValue = {
  format: GPUQueryValueFormat;
  value: string;
  valid: string;
  nullable: boolean;
  /** Row-local checked math error, independent of input nulls. */
  error?: string;
};

type GPUQueryExpressionConstant = {
  format: GPUQueryScalarFormat;
  value: number;
};

/** Lowers immutable expressions without embedding user-controlled identifiers or values in WGSL. */
export function makeGPUQueryExpressionShaderPlan<T extends GPUTypeMap>(
  source: GPUDataFrame<T>,
  predicates: readonly GPUExpression<boolean, string>[],
  derivedColumns: readonly GPUDataFrameDerivedColumn[] = [],
  selectedColumns: readonly string[] = []
): GPUQueryExpressionShaderPlan {
  const planner = new GPUQueryExpressionShaderPlanner(source, derivedColumns);
  const outputs = selectedColumns.flatMap(name => {
    const derived = derivedColumns.find(column => column.name === name);
    if (!derived) {
      return [];
    }
    const expression = planner.emitDerived(derived);
    if (expression.format === 'boolean') {
      throw new Error('GPUDataFrame derived columns require numeric expressions');
    }
    /** A direct alias carries metadata from the actual source schema. */
    const node = derived.expression.node;
    /** Computed projections never borrow a source field's logical type. */
    const original =
      node.kind === 'column'
        ? source.schema.fields.find(field => field.name === node.name)
        : undefined;
    return [
      {
        name,
        format: expression.format,
        nullable: expression.nullable,
        value: expression.value,
        valid: expression.valid,
        index: 0,
        ...(original && {sourceName: original.name, metadata: original.metadata})
      }
    ];
  });
  outputs.forEach((output, index) => {
    output.index = index;
  });
  const conditions = predicates.map(predicate => {
    const expression = planner.emit(predicate.node, 'boolean');
    if (expression.format !== 'boolean') {
      throw new Error('GPUDataFrame filter expressions must produce boolean values');
    }
    return `(${expression.valid} && ${expression.value})`;
  });

  return {
    columns: planner.columns,
    controls: planner.controls,
    outputs,
    statements: planner.statements,
    helpers: planner.helpers,
    condition: conditions.join(' && ') || 'true'
  };
}

/** Packs validated default or per-encoding values into paired scalar and validity control words. */
export function encodeGPUQueryExpressionControls(
  controls: readonly GPUQueryExpressionControl[],
  parameters: Readonly<Record<string, GPUExpressionValue>>
): Uint32Array {
  const words = new Uint32Array(controls.length * 2);
  const floatingPointWords = new Float32Array(words.buffer);

  for (const control of controls) {
    let value =
      control.name !== undefined && Object.prototype.hasOwnProperty.call(parameters, control.name)
        ? parameters[control.name]
        : control.value;
    const valueIndex = control.index * 2;
    const validityIndex = valueIndex + 1;
    if (value === null) {
      words[validityIndex] = 0;
      continue;
    }

    if (control.format === 'boolean') {
      if (typeof value !== 'boolean') {
        throw new Error('GPUDataFrame boolean parameters require boolean values');
      }
      words[valueIndex] = value ? 1 : 0;
      words[validityIndex] = 1;
      continue;
    }

    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error('GPUDataFrame numeric parameters require finite numeric values');
    }
    if (control.format === 'float32') {
      if (!Number.isFinite(Math.fround(value))) {
        throw new Error('GPUDataFrame numeric parameters must fit their float32 column');
      }
      floatingPointWords[valueIndex] = value;
    } else {
      const minimum = control.format === 'sint32' ? MINIMUM_SINT32 : 0;
      const maximum = control.format === 'sint32' ? MAXIMUM_SINT32 : MAXIMUM_UINT32;
      if (control.convertInteger) value = Math.trunc(value);
      if (control.convertInteger === 'saturate')
        value = Math.min(maximum, Math.max(minimum, value));
      if (control.convertInteger === 'checked' && (value < minimum || value > maximum)) {
        // Status 2 distinguishes a conversion error from status 0 for a genuine null.
        words[validityIndex] = 2;
        continue;
      }
      if (!Number.isInteger(value) || value < minimum || value > maximum) {
        throw new Error('GPUDataFrame numeric parameters must fit their integer column');
      }
      words[valueIndex] = value >>> 0;
    }
    words[validityIndex] = 1;
  }

  return words;
}

/** Stateful closed-AST compiler that assigns only generated numeric WGSL identifiers. */
class GPUQueryExpressionShaderPlanner<T extends GPUTypeMap> {
  readonly columns: GPUQueryExpressionColumn[] = [];
  readonly controls: GPUQueryExpressionControl[] = [];
  readonly statements: string[] = [];
  readonly helpers: string[] = [];

  private readonly source: GPUDataFrame<T>;
  private readonly columnsByName = new Map<string, GPUQueryExpressionColumn>();
  private readonly constantsByName = new Map<string, GPUQueryExpressionConstant>();
  private readonly derivedByName: ReadonlyMap<string, GPUDataFrameDerivedColumn>;
  private readonly derivedValues = new Map<string, GPUQueryExpressionShaderValue>();
  private readonly resolvingDerived = new Set<string>();
  private expressionCount = 0;

  constructor(source: GPUDataFrame<T>, derivedColumns: readonly GPUDataFrameDerivedColumn[]) {
    this.source = source;
    this.derivedByName = new Map(derivedColumns.map(column => [column.name, column]));
  }

  emitDerived(column: GPUDataFrameDerivedColumn): GPUQueryExpressionShaderValue {
    const existing = this.derivedValues.get(column.name);
    if (existing) {
      return existing;
    }
    if (this.resolvingDerived.has(column.name)) {
      throw new Error('GPUDataFrame derived column references a cyclic expression');
    }
    this.resolvingDerived.add(column.name);
    try {
      const inferred = this.inferFormat(column.expression.node);
      if (inferred === 'boolean') {
        throw new Error('GPUDataFrame derived columns require numeric expressions');
      }
      if (column.format && inferred && column.format !== inferred) {
        throw new Error('GPUDataFrame derived column format does not match its expression');
      }
      const expression = this.emit(column.expression.node, column.format ?? inferred ?? 'float32');
      if (
        expression.format === 'boolean' ||
        (column.format && expression.format !== column.format)
      ) {
        throw new Error('GPUDataFrame derived column format does not match its expression');
      }
      this.derivedValues.set(column.name, expression);
      return expression;
    } finally {
      this.resolvingDerived.delete(column.name);
    }
  }

  emit(node: GPUExpressionNode, expected?: GPUQueryValueFormat): GPUQueryExpressionShaderValue {
    switch (node.kind) {
      case 'vector':
        return this.emitVector(node);
      case 'cast':
        return this.emitCast(node);
      case 'column':
        return this.emitColumn(node.name, expected);
      case 'literal':
        return this.emitControl(node.value, undefined, expected);
      case 'parameter':
        return this.emitControl(node.value, node.name, expected);
      case 'conditional': {
        const condition = this.emit(node.condition, 'boolean');
        this.assertBoolean(condition);
        const format =
          this.inferFormat(node) ?? (expected === 'boolean' ? undefined : expected) ?? 'float32';
        const whenTrue = this.emit(node.whenTrue, format);
        const otherwise = this.emit(node.otherwise, format);
        const match = `(${condition.valid} && ${condition.value})`;
        return this.addValue(
          format,
          `select(${otherwise.value}, ${whenTrue.value}, ${match})`,
          `select(${otherwise.valid}, ${whenTrue.valid}, ${match})`,
          whenTrue.nullable || otherwise.nullable,
          combineCheckedErrors(
            condition.error,
            whenTrue.error || otherwise.error
              ? `select(${otherwise.error ?? 'false'}, ${whenTrue.error ?? 'false'}, ${match})`
              : undefined
          )
        );
      }
      case 'unary':
        return this.emitUnary(node.operator, node.operand, expected);
      case 'binary':
        return this.emitBinary(node, expected);
      default:
        throw new Error('GPUDataFrame expression contains an unsupported operation');
    }
  }

  private emitColumn(name: string, expected?: GPUQueryValueFormat): GPUQueryExpressionShaderValue {
    const derived = this.derivedByName.get(name);
    if (derived) {
      const expression = this.emitDerived(derived);
      if (expected && expected !== expression.format && expected !== 'boolean') {
        throw new Error('GPUDataFrame expression combines incompatible scalar column formats');
      }
      return expression;
    }
    const constant = this.getConstant(name);
    if (constant) {
      if (expected && expected !== constant.format && expected !== 'boolean') {
        throw new Error('GPUDataFrame expression combines incompatible scalar column formats');
      }
      return this.emitControl(constant.value, undefined, constant.format);
    }
    const column = this.getColumn(name);
    if (expected && expected !== column.format && expected !== 'boolean') {
      throw new Error('GPUDataFrame expression combines incompatible scalar column formats');
    }
    const value = `readInput${column.index}(index)`;
    const valid = column.nullable
      ? `validity${column.index}[VALIDITY_${column.index}_OFFSET + index] != 0u`
      : 'true';
    return this.addValue(column.format, value, valid, column.nullable);
  }

  /** Constructs a vector and combines validity across all of its components. */
  private emitVector(
    node: Extract<GPUExpressionNode, {kind: 'vector'}>
  ): GPUQueryExpressionShaderValue {
    const layout = getGPUVectorWGSLLayout(node.format);
    if (layout.components === 1 || node.components.length !== layout.components)
      throw new Error('Vector width must match its format');
    const components = node.components.map(component =>
      this.emitConversion(component, layout.componentType)
    );
    return this.addValue(
      node.format,
      `${layout.shaderType}(${components.map(component => component.value).join(', ')})`,
      components.map(component => component.valid).join(' && '),
      components.some(component => component.nullable),
      combineCheckedErrors(...components.map(component => component.error))
    );
  }

  /** Lowers a width-preserving numeric cast. */
  private emitCast(
    node: Extract<GPUExpressionNode, {kind: 'cast'}>
  ): GPUQueryExpressionShaderValue {
    if (getGPUVectorWGSLLayout(node.format).components > 1) {
      return this.emitConversion(node.operand, node.format);
    }
    const format = node.format;
    if (format !== 'float32' && format !== 'sint32' && format !== 'uint32') {
      throw new Error('GPUDataFrame casts require scalar 32-bit formats');
    }
    /** Encode direct integer operands in their target type before Float32 precision can be lost. */
    const direct = node.operand;
    if (
      node.checked &&
      format !== 'float32' &&
      (direct.kind === 'literal' || direct.kind === 'parameter') &&
      (direct.value === null || typeof direct.value === 'number')
    ) {
      return this.emitControl(
        direct.value,
        direct.kind === 'parameter' ? direct.name : undefined,
        format,
        'checked'
      );
    }
    const operand = this.emit(node.operand, this.inferFormat(node.operand) ?? 'float32');
    if (
      operand.format !== 'float32' &&
      operand.format !== 'uint32' &&
      operand.format !== 'sint32'
    ) {
      throw new Error('GPUDataFrame scalar casts require scalar numeric expressions');
    }
    /** Original shader value before any saturation or validity substitution. */
    const {value} = operand;
    /** Float input needs a finiteness check and possibly integer range validation. */
    const fromFloat = operand.format === 'float32';
    /** Float-to-integer conversion needs the scalar saturation helper. */
    const floatToInteger = fromFloat && format !== 'float32';
    /** WGSL saturates narrowing conversions, while SQL tracks them as row errors. */
    const finite = `((bitcast<u32>(${value}) & 0x7fffffffu) < 0x7f800000u)`;
    /** Domain condition retained separately for TRY error tracking. */
    let domain = floatToInteger ? finite : undefined;
    if (node.checked) {
      if (fromFloat) {
        domain = finite;
        if (format === 'uint32') {
          domain += ` && (${value} > -1.0 && ${value} < 4294967296.0)`;
        } else if (format === 'sint32') {
          domain += ` && (${value} >= -2147483648.0 && ${value} < 2147483648.0)`;
        }
      } else if (operand.format === 'sint32' && format === 'uint32') {
        domain = `(${value} >= 0i)`;
      } else if (operand.format === 'uint32' && format === 'sint32') {
        domain = `(${value} <= 2147483647u)`;
      }
    }
    /** Null values and domain failures both clear the output validity. */
    const valid = domain ? `(${operand.valid} && (${domain}))` : operand.valid;
    /** Avoid converting non-finite float values in the shader. */
    const input = floatToInteger ? `select(0.0, ${value}, ${valid})` : value;
    if (floatToInteger && !this.helpers.includes(GPU_EXPRESSION_CAST_WGSL))
      this.helpers.push(GPU_EXPRESSION_CAST_WGSL);
    return this.addValue(
      format,
      getGPUExpressionCastWGSL(input, operand.format, format, 'truncate'),
      valid,
      operand.nullable || Boolean(domain),
      combineCheckedErrors(
        operand.error,
        node.checked && domain ? `(${operand.valid} && !(${domain}))` : undefined
      )
    );
  }

  /** Encodes integer controls directly and lowers other conversions into WGSL. */
  private emitConversion(
    node: GPUExpressionNode,
    target: GPUExpressionNumericFormat
  ): GPUQueryExpressionShaderValue {
    if (
      (target === 'sint32' || target === 'uint32') &&
      (node.kind === 'literal' || node.kind === 'parameter') &&
      (node.value === null || typeof node.value === 'number')
    ) {
      // Convert controls before upload to retain values above f32 integer precision.
      return this.emitControl(
        node.value,
        node.kind === 'parameter' ? node.name : undefined,
        target,
        'saturate'
      );
    }
    return this.convertValue(this.emit(node, this.inferFormat(node) ?? 'float32'), target);
  }

  /** Converts each component while preserving width and row validity. */
  private convertValue(
    source: GPUQueryExpressionShaderValue,
    target: GPUExpressionNumericFormat
  ): GPUQueryExpressionShaderValue {
    if (source.format === 'boolean') throw new Error('Numeric casts require numeric inputs');
    const sourceLayout = getGPUVectorWGSLLayout(source.format);
    const targetLayout = getGPUVectorWGSLLayout(target);
    if (sourceLayout.components !== targetLayout.components)
      throw new Error('Numeric casts must preserve width');
    if (source.format === target) return source;
    if (!this.helpers.includes(GPU_EXPRESSION_CAST_WGSL))
      this.helpers.push(GPU_EXPRESSION_CAST_WGSL);
    const components = Array.from({length: sourceLayout.components}, (_, index) => {
      const value = sourceLayout.components === 1 ? source.value : `${source.value}[${index}]`;
      return getGPUExpressionCastWGSL(
        value,
        sourceLayout.componentType,
        targetLayout.componentType,
        'truncate'
      );
    });
    // Float NaN/Inf has no portable integer value: mark the entire row invalid.
    const finite =
      sourceLayout.componentType === 'float32' && targetLayout.componentType !== 'float32';
    const valid = finite
      ? `${source.valid} && ${sourceLayout.components === 1 ? `abs(${source.value}) <= 3.4028234663852886e38f` : `all(abs(${source.value}) <= ${sourceLayout.shaderType}(3.4028234663852886e38f))`}`
      : source.valid;
    return this.addValue(
      target,
      targetLayout.components === 1
        ? components[0]
        : `${targetLayout.shaderType}(${components.join(', ')})`,
      valid,
      source.nullable || finite,
      source.error
    );
  }

  private emitControl(
    value: GPUExpressionValue,
    name: string | undefined,
    expected?: GPUQueryValueFormat,
    convertInteger?: GPUQueryExpressionControl['convertInteger']
  ): GPUQueryExpressionShaderValue {
    const inferred = typeof value === 'boolean' ? 'boolean' : (expected ?? 'float32');
    if (inferred !== 'boolean' && getGPUVectorWGSLLayout(inferred).components !== 1)
      throw new Error('Scalar literals cannot broadcast to vectors');
    if (value !== null && (typeof value === 'boolean') !== (inferred === 'boolean')) {
      throw new Error('GPUDataFrame expression combines incompatible literal and column formats');
    }
    const control: GPUQueryExpressionControl = {
      ...(name !== undefined ? {name} : {}),
      value,
      ...(convertInteger ? {convertInteger} : {}),
      format: inferred as GPUQueryScalarFormat | 'boolean',
      index: this.controls.length
    };
    this.controls.push(control);
    const valueWord = `queryControls[CONTROL_OFFSET + ${control.index * 2}u]`;
    /** Null, value, and conversion error are encoded as 0, 1, and 2 respectively. */
    const status = `queryControls[CONTROL_OFFSET + ${control.index * 2 + 1}u]`;
    const validity = `${status} == 1u`;
    const decoded =
      inferred === 'float32'
        ? `bitcast<f32>(${valueWord})`
        : inferred === 'sint32'
          ? `bitcast<i32>(${valueWord})`
          : inferred === 'boolean'
            ? `${valueWord} != 0u`
            : valueWord;
    return this.addValue(
      inferred,
      decoded,
      validity,
      value === null || name !== undefined || convertInteger === 'checked',
      convertInteger === 'checked' ? `${status} == 2u` : undefined
    );
  }

  private emitUnary(
    operator: GPUExpressionUnaryOperator,
    operandNode: GPUExpressionNode,
    expected?: GPUQueryValueFormat
  ): GPUQueryExpressionShaderValue {
    switch (operator) {
      case 'not': {
        const operand = this.emit(operandNode, 'boolean');
        this.assertBoolean(operand);
        return this.addValue(
          'boolean',
          `!${operand.value}`,
          operand.valid,
          operand.nullable,
          operand.error
        );
      }
      case 'is-valid': {
        const operand = this.emit(operandNode, this.inferFormat(operandNode));
        return this.addValue('boolean', operand.valid, 'true', false, operand.error);
      }
      case 'is-null': {
        const operand = this.emit(operandNode, this.inferFormat(operandNode));
        return this.addValue('boolean', `!${operand.valid}`, 'true', false, operand.error);
      }
      case 'sqrt':
      case 'ln':
      case 'log10':
      case 'asin':
      case 'acos':
      case 'sin':
      case 'cos':
      case 'tan':
      case 'atan':
      case 'exp':
      case 'degrees':
      case 'radians': {
        const operand = this.emit(operandNode, this.inferFormat(operandNode) ?? 'float32');
        if (operand.format !== 'float32') {
          throw new Error('GPUDataFrame transcendental functions require Float32 input');
        }
        const value = operand.value;
        let domain = 'true';
        switch (operator) {
          case 'sqrt':
            domain = `${value} >= 0.0`;
            break;
          case 'ln':
          case 'log10':
            domain = `${value} > 0.0`;
            break;
          case 'asin':
          case 'acos':
            domain = `abs(${value}) <= 1.0`;
            break;
          case 'exp':
            // This Float32 input is above log(maxFloat32).
            domain = `${value} < 88.72283935546875`;
            break;
          case 'degrees':
            // This Float32 magnitude times the conversion factor exceeds maxFloat32.
            domain = `abs(${value}) < 5.939047643243774e36`;
            break;
        }
        const valid = `(${operand.valid} && (bitcast<u32>(${value}) & 0x7fffffffu) < 0x7f800000u && (${domain}))`;
        const input = `select(1.0, ${value}, ${valid})`;
        const result =
          operator === 'log10'
            ? `(log2(${input}) / log2(10.0))`
            : `${operator === 'ln' ? 'log' : operator}(${input})`;
        return this.addValue(
          'float32',
          result,
          valid,
          true,
          `(${operand.error ?? 'false'} || (${operand.valid} && !${valid}))`
        );
      }
      case 'abs':
      case 'floor':
      case 'ceiling':
      case 'round':
      case 'trunc':
      case 'sign': {
        const format = this.inferFormat(operandNode) ?? 'float32';
        if (
          (format !== 'float32' && format !== 'sint32' && format !== 'uint32') ||
          (operator === 'abs' && format === 'sint32')
        ) {
          throw new Error('GPUDataFrame scalar function requires a supported numeric format');
        }
        const operand = this.emit(operandNode, format);
        if (operator === 'sign' && format === 'uint32') {
          return this.addValue(
            format,
            `select(0u, 1u, ${operand.value} != 0u)`,
            operand.valid,
            operand.nullable,
            operand.error
          );
        }
        if (format !== 'float32' && operator !== 'sign') {
          return operand;
        }
        const value = operand.value;
        const functionName = operator === 'ceiling' ? 'ceil' : operator;
        const rounded = `trunc(${value})`;
        const result =
          operator === 'round'
            ? `(${rounded} + select(0.0, sign(${value}), abs(${value} - ${rounded}) >= 0.5))`
            : `${functionName}(${value})`;
        return this.addValue(format, result, operand.valid, operand.nullable, operand.error);
      }
      case 'negate': {
        const format = this.inferFormat(operandNode) ?? expected ?? 'float32';
        if (format === 'boolean' || getGPUVectorWGSLLayout(format).componentType === 'uint32') {
          throw new Error('GPUDataFrame negation requires a signed numeric expression');
        }
        const operand = this.emit(operandNode, format);
        return this.addValue(
          format,
          `-${operand.value}`,
          operand.valid,
          operand.nullable,
          operand.error
        );
      }
      default:
        throw new Error('GPUDataFrame expression contains an unsupported unary operation');
    }
  }

  private emitBinary(
    node: Extract<GPUExpressionNode, {kind: 'binary'}>,
    expected?: GPUQueryValueFormat
  ): GPUQueryExpressionShaderValue {
    /** Carries SQL-specific range semantics through to the scalar shader. */
    const {operator, left: leftNode, right: rightNode, checkedArithmetic} = node;
    if (operator === 'and' || operator === 'or') {
      const left = this.emit(leftNode, 'boolean');
      const right = this.emit(rightNode, 'boolean');
      this.assertBoolean(left);
      this.assertBoolean(right);
      const value =
        operator === 'and'
          ? `(${left.value} && ${right.value})`
          : `(${left.value} || ${right.value})`;
      const decisiveLeft = operator === 'and' ? `!${left.value}` : left.value;
      const decisiveRight = operator === 'and' ? `!${right.value}` : right.value;
      const valid = `(${left.valid} && ${right.valid}) || (${left.valid} && ${decisiveLeft}) || (${right.valid} && ${decisiveRight})`;
      return this.addValue(
        'boolean',
        value,
        valid,
        left.nullable || right.nullable,
        combineCheckedErrors(
          left.error,
          right.error ? `(!(${left.valid} && ${decisiveLeft}) && ${right.error})` : undefined
        )
      );
    }

    const leftFormat = this.inferFormat(leftNode);
    const rightFormat = this.inferFormat(rightNode);
    if (leftFormat && rightFormat && leftFormat !== rightFormat) {
      throw new Error('GPUDataFrame expression combines incompatible scalar column formats');
    }
    const arithmetic =
      operator === 'add' ||
      operator === 'subtract' ||
      operator === 'multiply' ||
      operator === 'divide';
    const format =
      leftFormat ??
      rightFormat ??
      (operator !== 'atan2' && operator !== 'power' && expected !== 'boolean'
        ? expected
        : undefined) ??
      'float32';
    if (
      format === 'boolean' &&
      (arithmetic || (operator !== 'equal' && operator !== 'not-equal' && operator !== 'try'))
    ) {
      throw new Error('GPUDataFrame comparison requires numeric expressions');
    }
    const left = this.emit(leftNode, format);
    const right = this.emit(rightNode, format);
    if (operator === 'try') {
      /** Select the fallback only for a tracked error, leaving a genuine null intact. */
      const failure = left.error ?? 'false';
      return this.addValue(
        format,
        `select(${left.value}, ${right.value}, ${failure})`,
        `select(${left.valid}, ${right.valid}, ${failure})`,
        left.nullable || right.nullable,
        right.error ? `(${failure} && ${right.error})` : undefined
      );
    }
    if (
      (operator === 'divide' ||
        (checkedArithmetic &&
          (operator === 'add' || operator === 'subtract' || operator === 'multiply'))) &&
      (format === 'float32' || format === 'sint32' || format === 'uint32')
    ) {
      /** Avoid evaluating division by zero or the unrepresentable Int32 quotient. */
      let divisor = right.value;
      /** Domain failure for the original operands. */
      let invalid = 'false';
      if (operator === 'divide') {
        /** Detects zero in the input format, including negative Float32 zero. */
        const zero =
          format === 'float32'
            ? `((bitcast<u32>(${right.value}) & 0x7fffffffu) == 0u)`
            : `(${right.value} == ${format === 'sint32' ? '0i' : '0u'})`;
        invalid =
          format === 'sint32'
            ? `(${zero} || (${left.value} == bitcast<i32>(0x80000000u) && ${right.value} == -1i))`
            : zero;
        /** Safe replacement divisor for rows that cannot produce a quotient. */
        const unit = format === 'float32' ? '1.0' : format === 'sint32' ? '1i' : '1u';
        divisor = `select(${right.value}, ${unit}, ${invalid} || !${right.valid})`;
      }
      /** Typed arithmetic result before the validity and error checks. */
      const result = this.addValue(
        format,
        `(${left.value} ${getGPUQueryBinaryOperator(operator)} ${divisor})`,
        'true'
      ).value;
      /** A nonfinite result is an overflow only when both Float32 operands were finite. */
      const overflow =
        format === 'float32'
          ? `((bitcast<u32>(${left.value}) & 0x7fffffffu) < 0x7f800000u && (bitcast<u32>(${right.value}) & 0x7fffffffu) < 0x7f800000u && (bitcast<u32>(${result}) & 0x7fffffffu) >= 0x7f800000u)`
          : getGPUIntegerArithmeticOverflow(operator, format, left.value, right.value, result);
      /** SQL nulls remain null even when the other operand would cause an error. */
      const validOperands = `(${left.valid} && ${right.valid})`;
      /** Combines domain and representable-range failures. */
      const failed = `(${invalid} || ${overflow})`;
      return this.addValue(
        format,
        result,
        `(${validOperands} && !${failed})`,
        true,
        combineCheckedErrors(left.error, right.error, `(${validOperands} && ${failed})`)
      );
    }
    if (operator === 'power') {
      if (format !== 'float32') throw new Error('GPUDataFrame POWER requires Float32 arguments');
      /** Finite arguments with a real-valued result. */
      const domain = `((bitcast<u32>(${left.value}) & 0x7fffffffu) < 0x7f800000u && (bitcast<u32>(${right.value}) & 0x7fffffffu) < 0x7f800000u && (${left.value} != 0.0 || ${right.value} >= 0.0) && (${left.value} >= 0.0 || trunc(${right.value}) == ${right.value}))`;
      /** Use a safe magnitude for zero and invalid rows before evaluating log2. */
      const magnitude = `select(1.0, abs(${left.value}), ${domain} && ${left.value} != 0.0)`;
      /** Bound the multiplication even for huge positive or negative exponents. */
      const logarithm = this.addValue(
        'float32',
        `log2(${magnitude}) * clamp(select(0.0, ${right.value}, ${domain}), -4294967296.0, 4294967296.0)`,
        'true'
      ).value;
      /** Exponent one preserves even the highest finite Float32 value. */
      const valid = `(${left.valid} && ${right.valid} && ${domain} && (${logarithm} < 128.0 || ${right.value} == 1.0))`;
      /** Recover odd-exponent signs, including the sign of negative zero. */
      const negative = `((bitcast<u32>(${left.value}) & 0x80000000u) != 0u && (abs(${right.value}) % 2.0) == 1.0)`;
      /** Zero raised to a positive power has zero magnitude. */
      const absolute = `select(exp2(clamp(${logarithm}, -150.0, 127.99999)), 0.0, ${left.value} == 0.0 && ${right.value} > 0.0)`;
      return this.addValue(
        format,
        `select(select(${absolute}, -${absolute}, ${negative}), ${left.value}, ${right.value} == 1.0)`,
        valid,
        true,
        `(${left.error ?? 'false'} || ${right.error ?? 'false'} || (${left.valid} && ${right.valid} && !${valid}))`
      );
    }
    if (operator === 'atan2') {
      if (format !== 'float32') {
        throw new Error('GPUDataFrame ATAN2 requires Float32 arguments');
      }
      /** WGSL expression for the first argument, y. */
      const vertical = left.value;
      /** WGSL expression for the second argument, x. */
      const horizontal = right.value;
      /** WGSL predicate for two finite arguments away from the origin. */
      const valid = `(${left.valid} && ${right.valid} && (bitcast<u32>(${vertical}) & 0x7fffffffu) < 0x7f800000u && (bitcast<u32>(${horizontal}) & 0x7fffffffu) < 0x7f800000u && (${vertical} != 0.0 || ${horizontal} != 0.0))`;
      /** WGSL predicate for angles that need the atan2 builtin. */
      const offAxes = `(${valid} && ${vertical} != 0.0 && ${horizontal} != 0.0)`;
      /** WGSL atan2 call with harmless inputs for rows handled outside the builtin. */
      const angle = `atan2(select(1.0, ${vertical}, ${offAxes}), select(1.0, ${horizontal}, ${offAxes}))`;
      /** Unsigned angle for points on either coordinate axis. */
      const axis = `select(1.5707963267948966, select(0.0, 3.141592653589793, ${horizontal} < 0.0), ${vertical} == 0.0)`;
      /** Sign of the first argument, including negative zero. */
      const negative = `(bitcast<u32>(${vertical}) & 0x80000000u) != 0u`;
      return this.addValue(
        format,
        `select(select(${axis}, -${axis}, ${negative}), ${angle}, ${offAxes})`,
        valid,
        true,
        combineCheckedErrors(left.error, right.error)
      );
    }
    if (operator === 'mod') {
      if (format === 'float32') {
        if (!this.helpers.includes(GPU_EXPRESSION_FLOAT_MOD_WGSL))
          this.helpers.push(GPU_EXPRESSION_FLOAT_MOD_WGSL);
        /** Bit pattern of the dividend, preserving its sign and subnormal values. */
        const dividend = `bitcast<u32>(${left.value})`;
        /** Absolute divisor bit pattern for the nonzero and finite checks. */
        const divisor = `(bitcast<u32>(${right.value}) & 0x7fffffffu)`;
        /** Null, nonfinite, and zero-divisor rows use a harmless substitute divisor. */
        const valid = `(${left.valid} && ${right.valid} && (${dividend} & 0x7fffffffu) < 0x7f800000u && ${divisor} != 0u && ${divisor} < 0x7f800000u)`;
        return this.addValue(
          format,
          `gpuDataFrameFloatMod(select(0u, ${dividend}, ${valid}), select(0x3f800000u, ${divisor}, ${valid}))`,
          valid,
          true,
          combineCheckedErrors(
            left.error,
            right.error,
            `(${left.valid} && ${right.valid} && ${divisor} == 0u)`
          )
        );
      }
      if (format !== 'sint32' && format !== 'uint32') {
        throw new Error('GPUDataFrame MOD requires matching Float32, Int32, or Uint32 arguments');
      }
      /** WGSL integer literal suffix for the shared argument format. */
      const suffix = format === 'uint32' ? 'u' : 'i';
      /** WGSL predicate for a present, nonzero divisor. */
      const nonzero = `(${right.valid} && ${right.value} != 0${suffix})`;
      /** WGSL predicate for a divisor safe to use directly. Replacing -1 with 1 preserves the remainder. */
      const safe = format === 'sint32' ? `(${nonzero} && ${right.value} != -1i)` : nonzero;
      return this.addValue(
        format,
        `(${left.value} % select(1${suffix}, ${right.value}, ${safe}))`,
        `(${left.valid} && ${nonzero})`,
        true,
        combineCheckedErrors(
          left.error,
          right.error,
          `(${left.valid} && ${right.valid} && ${right.value} == 0${suffix})`
        )
      );
    }
    if (operator === 'coalesce') {
      return this.addValue(
        format,
        `select(${right.value}, ${left.value}, ${left.valid})`,
        `(${left.valid} || ${right.valid})`,
        left.nullable && right.nullable,
        combineCheckedErrors(
          left.error,
          right.error ? `(!${left.valid} && ${right.error})` : undefined
        )
      );
    }
    const vector = format !== 'boolean' && getGPUVectorWGSLLayout(format).components > 1;
    if (operator === 'nullif') {
      const equals = `(${left.value} == ${right.value})`;
      return this.addValue(
        format,
        left.value,
        `(${left.valid} && !(${right.valid} && ${vector ? `all(${equals})` : equals}))`,
        true,
        combineCheckedErrors(left.error, right.error)
      );
    }
    const symbol = getGPUQueryBinaryOperator(operator);
    let value = `(${left.value} ${symbol} ${right.value})`;
    if (vector && !arithmetic) {
      if (operator !== 'equal' && operator !== 'not-equal')
        throw new Error('Vector ordering is unsupported');
      value = `${operator === 'equal' ? 'all' : 'any'}(${value})`;
    }
    const valid = `${left.valid} && ${right.valid}`;
    return this.addValue(
      arithmetic ? format : 'boolean',
      value,
      valid,
      left.nullable || right.nullable,
      combineCheckedErrors(left.error, right.error)
    );
  }

  private inferFormat(node: GPUExpressionNode): GPUQueryValueFormat | undefined {
    switch (node.kind) {
      case 'vector':
      case 'cast':
        return node.format;
      case 'column':
        return this.derivedByName.has(node.name)
          ? this.emitDerived(this.derivedByName.get(node.name)!).format
          : (this.getConstant(node.name)?.format ?? this.getColumn(node.name).format);
      case 'literal':
      case 'parameter':
        return typeof node.value === 'boolean' ? 'boolean' : undefined;
      case 'conditional': {
        const whenTrue = this.inferFormat(node.whenTrue);
        const otherwise = this.inferFormat(node.otherwise);
        if (
          whenTrue === 'boolean' ||
          otherwise === 'boolean' ||
          (whenTrue && otherwise && whenTrue !== otherwise)
        ) {
          throw new Error('GPUDataFrame CASE branches require matching numeric formats');
        }
        return whenTrue ?? otherwise;
      }
      case 'unary':
        if (isGPUScalarFunction(node.operator)) {
          return this.inferFormat(node.operand) ?? 'float32';
        }
        return node.operator === 'negate' ? this.inferFormat(node.operand) : 'boolean';
      case 'binary':
        if (node.operator === 'atan2' || node.operator === 'power') return 'float32';
        if (
          node.operator === 'mod' ||
          node.operator === 'try' ||
          node.operator === 'coalesce' ||
          node.operator === 'nullif' ||
          node.operator === 'add' ||
          node.operator === 'subtract' ||
          node.operator === 'multiply' ||
          node.operator === 'divide'
        ) {
          const left = this.inferFormat(node.left);
          const right = this.inferFormat(node.right);
          if (left && right && left !== right) {
            throw new Error('GPUDataFrame expression combines incompatible scalar column formats');
          }
          return left ?? right;
        }
        return 'boolean';
      default:
        throw new Error('GPUDataFrame expression contains an unsupported operation');
    }
  }

  /** Resolves trusted table-wide scalar values without creating source-vector bindings. */
  private getConstant(name: string): GPUQueryExpressionConstant | undefined {
    const existing = this.constantsByName.get(name);
    if (existing) {
      return existing;
    }
    const constant = this.source.table.gpuConstants[name];
    if (!constant) {
      return undefined;
    }
    const format = constant.format;
    if (format !== 'float32' && format !== 'sint32' && format !== 'uint32') {
      throw new Error(`GPUDataFrame constant column "${name}" requires a 32-bit scalar format`);
    }
    const value = constant.value[0];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`GPUDataFrame constant column "${name}" requires a finite scalar value`);
    }
    const resolved = {format, value};
    this.constantsByName.set(name, resolved);
    return resolved;
  }

  private getColumn(name: string): GPUQueryExpressionColumn {
    const existing = this.columnsByName.get(name);
    if (existing) {
      return existing;
    }

    const field = this.source.schema.fields.find(candidate => candidate.name === name);
    const vector = this.source.table.gpuVectors[name];
    if (
      !field ||
      (!vector &&
        (this.source.batches.length > 0 || this.source.table.gpuConstants[name] !== undefined))
    ) {
      throw new Error(`GPUDataFrame expression column "${name}" is not a GPU vector`);
    }
    const format = vector?.format ?? field.format;
    const layout = getGPUVectorWGSLLayout(format as GPUExpressionNumericFormat);
    if (
      vector?.data.some(
        chunk =>
          chunk.byteStride !== layout.packedByteStride ||
          chunk.rowByteLength !== layout.byteLength ||
          chunk.byteOffset % 4 !== 0
      )
    ) {
      throw new Error('GPUDataFrame expressions require packed, 32-bit-aligned numeric columns');
    }
    const nullable = field.nullable === true;
    if (nullable && this.source.numRows > 0 && !this.source.validity[name as keyof T & string]) {
      throw new Error(`GPUDataFrame nullable column "${name}" requires an explicit validity mask`);
    }
    const column = {
      name,
      format: format as GPUExpressionNumericFormat,
      nullable,
      index: this.columns.length
    };
    this.columns.push(column);
    this.columnsByName.set(name, column);
    return column;
  }

  private addValue(
    format: GPUQueryValueFormat,
    source: string,
    validity: string,
    nullable = false,
    error?: string
  ): GPUQueryExpressionShaderValue {
    const index = this.expressionCount++;
    const value = `expression${index}Value`;
    const valid = `expression${index}Valid`;
    const type = getGPUQueryShaderType(format);
    this.statements.push(`let ${value}: ${type} = ${source};`);
    this.statements.push(`let ${valid}: bool = ${validity};`);
    /** Emit a reusable predicate only for operations with a checked failure. */
    const failure = error ? `expression${index}Error` : undefined;
    if (failure) this.statements.push(`let ${failure}: bool = ${error};`);
    return {format, value, valid, nullable, error: failure};
  }

  private assertBoolean(expression: GPUQueryExpressionShaderValue): void {
    if (expression.format !== 'boolean') {
      throw new Error('GPUDataFrame boolean operations require boolean expressions');
    }
  }
}

/** Combines failures only when an input can carry a checked row error. */
function combineCheckedErrors(...errors: (string | undefined)[]): string | undefined {
  const present = errors.filter(Boolean);
  return present.length ? `(${present.join(' || ')})` : undefined;
}

/** Computes a Float32 remainder with integer significands, including subnormals. */
const GPU_EXPRESSION_FLOAT_MOD_WGSL = /* wgsl */ `
fn gpuDataFrameFloatMod(dividendBits: u32, divisor: u32) -> f32 {
  let signBit = dividendBits & 0x80000000u;
  let dividend = dividendBits & 0x7fffffffu;
  if (dividend < divisor) {
    return bitcast<f32>(dividendBits);
  }

  let dividendExponent = dividend >> 23u;
  let divisorExponent = divisor >> 23u;
  let dividendSignificand =
    (dividend & 0x7fffffu) | select(0u, 0x800000u, dividendExponent != 0u);
  let divisorSignificand =
    (divisor & 0x7fffffu) | select(0u, 0x800000u, divisorExponent != 0u);
  let exponent = max(1u, divisorExponent);
  let exponentDifference = max(1u, dividendExponent) - exponent;

  // Align the significands one binary digit at a time, without forming a float quotient.
  var remainder = dividendSignificand % divisorSignificand;
  for (var step = 0u; step < exponentDifference && remainder != 0u; step++) {
    remainder <<= 1u;
    remainder = select(remainder, remainder - divisorSignificand, remainder >= divisorSignificand);
  }
  if (remainder == 0u) {
    return bitcast<f32>(signBit);
  }

  // Normalize the remainder as far as its exponent permits. At exponent 1,
  // an unnormalized significand is already the bit representation of a subnormal.
  let shift = min(countLeadingZeros(remainder) - 8u, exponent - 1u);
  let significand = remainder << shift;
  let exponentBits = select(0u, (exponent - shift) << 23u, significand >= 0x800000u);
  return bitcast<f32>(signBit | exponentBits | (significand & 0x7fffffu));
}
`;

/** Converts a closed scalar format to the corresponding native WGSL scalar type. @internal */
export function getGPUQueryShaderType(format: GPUQueryValueFormat): string {
  return format === 'boolean' ? 'bool' : getGPUVectorWGSLLayout(format).shaderType;
}

/** Checks 32-bit integer arithmetic without requiring 64-bit storage or WGSL integers. */
function getGPUIntegerArithmeticOverflow(
  operator: 'add' | 'subtract' | 'multiply' | 'divide',
  format: 'sint32' | 'uint32',
  left: string,
  right: string,
  result: string
): string {
  if (operator === 'divide') return 'false';
  if (format === 'uint32') {
    if (operator === 'add') return `(${result} < ${left})`;
    if (operator === 'subtract') return `(${left} < ${right})`;
    return `(${left} > 0xffffffffu / max(1u, ${right}))`;
  }
  if (operator === 'add') {
    return `((${right} > 0i && ${result} < ${left}) || (${right} < 0i && ${result} > ${left}))`;
  }
  if (operator === 'subtract') {
    return `((${right} > 0i && ${result} > ${left}) || (${right} < 0i && ${result} < ${left}))`;
  }
  /** Unsigned magnitudes can represent abs(Int32 minimum) exactly. */
  const leftBits = `bitcast<u32>(${left})`;
  /** Reinterprets the right operand without a saturating conversion. */
  const rightBits = `bitcast<u32>(${right})`;
  /** Computes the left magnitude in Uint32, including the Int32 minimum. */
  const leftMagnitude = `select(${leftBits}, 0u - ${leftBits}, ${left} < 0i)`;
  /** Computes the right magnitude in Uint32 for the safe division bound. */
  const rightMagnitude = `select(${rightBits}, 0u - ${rightBits}, ${right} < 0i)`;
  /** A negative product may have magnitude 2^31, one more than a positive product. */
  const maximum = `select(0x7fffffffu, 0x80000000u, (${left} < 0i) != (${right} < 0i))`;
  return `(${right} != 0i && ${leftMagnitude} > ${maximum} / max(1u, ${rightMagnitude}))`;
}

/** Maps only known discriminants to WGSL operators without accepting application shader text. */
function getGPUQueryBinaryOperator(operator: GPUExpressionBinaryOperator): string {
  switch (operator) {
    case 'add':
      return '+';
    case 'subtract':
      return '-';
    case 'multiply':
      return '*';
    case 'divide':
      return '/';
    case 'equal':
      return '==';
    case 'not-equal':
      return '!=';
    case 'greater-than':
      return '>';
    case 'greater-than-or-equal':
      return '>=';
    case 'less-than':
      return '<';
    case 'less-than-or-equal':
      return '<=';
    default:
      throw new Error('GPUDataFrame expression contains an unsupported binary operation');
  }
}
