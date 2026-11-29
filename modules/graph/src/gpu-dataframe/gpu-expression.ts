// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import {
  getGPUVectorWGSLLayout,
  type GPUVectorWGSLFormat as GPUExpressionNumericFormat
} from '@luma.gl/graph/gpu-data';

/** Numeric values, including fixed-width vectors. */
export type GPUExpressionNumericValue = number | readonly number[] | null;

/** Portable scalar values accepted by GPU-resident dataframe expressions. */
export type GPUExpressionValue = number | boolean | null;

/** Closed unary operations that can be lowered safely into generated WGSL. */
export type GPUExpressionUnaryOperator =
  | 'not'
  | 'is-valid'
  | 'is-null'
  | 'negate'
  | GPUScalarFunction;

const scalarFunctions = [
  'abs',
  'floor',
  'ceiling',
  'round',
  'trunc',
  'sqrt',
  'ln',
  'log10',
  'asin',
  'acos',
  'sin',
  'cos',
  'tan',
  'atan',
  'exp',
  'degrees',
  'radians',
  'sign'
] as const;

/** Numeric functions supported by GPU DataFrame expressions. */
export type GPUScalarFunction = (typeof scalarFunctions)[number];

/** Tests a canonical, lowercase scalar function name. @internal */
export function isGPUScalarFunction(name: unknown): name is GPUScalarFunction {
  return scalarFunctions.some(functionName => functionName === name);
}

/** Applies a supported numeric function while preserving the operand's format and nulls. */
export function scalarFunction<Columns extends string>(
  name: GPUScalarFunction,
  expression: GPUExpression<number | null, Columns>
): GPUExpression<number | null, Columns> {
  return makeUnaryExpression(name, expression);
}

/** Tests a supported two-argument scalar function name. @internal */
export function isGPUBinaryScalarFunction(name: unknown): name is 'atan2' | 'mod' | 'power' {
  return name === 'atan2' || name === 'mod' || name === 'power';
}

/** Closed binary operations that can be lowered safely into generated WGSL. */
export type GPUExpressionBinaryOperator =
  | 'coalesce'
  | 'nullif'
  | 'atan2'
  | 'mod'
  | 'power'
  | 'try'
  | 'add'
  | 'subtract'
  | 'multiply'
  | 'divide'
  | 'equal'
  | 'not-equal'
  | 'greater-than'
  | 'greater-than-or-equal'
  | 'less-than'
  | 'less-than-or-equal'
  | 'and'
  | 'or';

/** Immutable, renderer-independent dataframe expression syntax. */
export type GPUExpressionNode =
  | Readonly<{
      kind: 'vector';
      format: GPUExpressionNumericFormat;
      components: readonly GPUExpressionNode[];
    }>
  | Readonly<{
      kind: 'cast';
      format: GPUExpressionNumericFormat;
      operand: GPUExpressionNode;
      /** Tracks out-of-range SQL conversions for TRY and null propagation. */
      checked?: true;
    }>
  | Readonly<{
      kind: 'conditional';
      condition: GPUExpressionNode;
      whenTrue: GPUExpressionNode;
      otherwise: GPUExpressionNode;
    }>
  | Readonly<{kind: 'column'; name: string}>
  | Readonly<{kind: 'literal'; value: GPUExpressionValue}>
  | Readonly<{kind: 'parameter'; name: string; value: GPUExpressionValue}>
  | Readonly<{
      kind: 'unary';
      operator: GPUExpressionUnaryOperator;
      operand: GPUExpressionNode;
    }>
  | Readonly<{
      kind: 'binary';
      operator: GPUExpressionBinaryOperator;
      /** Enables SQL range checks on ordinary scalar arithmetic. */
      checkedArithmetic?: true;
      left: GPUExpressionNode;
      right: GPUExpressionNode;
    }>;

/**
 * Immutable typed analytical expression that never allocates or submits GPU work.
 *
 * The second generic retains every referenced source-column name so dataframe predicates can be
 * checked against a known schema without interpolating application-provided names into WGSL.
 */
export class GPUExpression<Value = unknown, Columns extends string = string> {
  /** Closed, immutable expression tree consumed by the GPU command-graph compiler. */
  readonly node: GPUExpressionNode;

  /** Phantom metadata preserves exact expression values and referenced columns for TypeScript. */
  declare readonly expressionValue: Value;
  declare readonly expressionColumns: Columns;

  constructor(node: GPUExpressionNode) {
    this.node = cloneFrozenGPUExpressionNode(node);
    Object.freeze(this);
  }

  /** Adds two numeric expressions while propagating null values. */
  add<OtherColumns extends string>(
    this: GPUExpression<number | null, Columns>,
    expression: GPUExpression<number | null, OtherColumns>
  ): GPUExpression<number | null, Columns | OtherColumns>;
  add<OtherColumns extends string>(
    this: GPUExpression<readonly number[] | null, Columns>,
    expression: GPUExpression<readonly number[] | null, OtherColumns>
  ): GPUExpression<readonly number[] | null, Columns | OtherColumns>;
  add<OtherColumns extends string>(
    this: GPUExpression<GPUExpressionNumericValue, Columns>,
    expression: GPUExpression<GPUExpressionNumericValue, OtherColumns>
  ): GPUExpression<GPUExpressionNumericValue, Columns | OtherColumns> {
    return makeBinaryExpression('add', this, expression);
  }

  /** Subtracts two numeric expressions while propagating null values. */
  subtract<OtherColumns extends string>(
    this: GPUExpression<number | null, Columns>,
    expression: GPUExpression<number | null, OtherColumns>
  ): GPUExpression<number | null, Columns | OtherColumns>;
  subtract<OtherColumns extends string>(
    this: GPUExpression<readonly number[] | null, Columns>,
    expression: GPUExpression<readonly number[] | null, OtherColumns>
  ): GPUExpression<readonly number[] | null, Columns | OtherColumns>;
  subtract<OtherColumns extends string>(
    this: GPUExpression<GPUExpressionNumericValue, Columns>,
    expression: GPUExpression<GPUExpressionNumericValue, OtherColumns>
  ): GPUExpression<GPUExpressionNumericValue, Columns | OtherColumns> {
    return makeBinaryExpression('subtract', this, expression);
  }

  /** Multiplies two numeric expressions while propagating null values. */
  multiply<OtherColumns extends string>(
    this: GPUExpression<number | null, Columns>,
    expression: GPUExpression<number | null, OtherColumns>
  ): GPUExpression<number | null, Columns | OtherColumns>;
  multiply<OtherColumns extends string>(
    this: GPUExpression<readonly number[] | null, Columns>,
    expression: GPUExpression<readonly number[] | null, OtherColumns>
  ): GPUExpression<readonly number[] | null, Columns | OtherColumns>;
  multiply<OtherColumns extends string>(
    this: GPUExpression<GPUExpressionNumericValue, Columns>,
    expression: GPUExpression<GPUExpressionNumericValue, OtherColumns>
  ): GPUExpression<GPUExpressionNumericValue, Columns | OtherColumns> {
    return makeBinaryExpression('multiply', this, expression);
  }

  /** Divides two numeric expressions while propagating null values. */
  divide<OtherColumns extends string>(
    this: GPUExpression<number | null, Columns>,
    expression: GPUExpression<number | null, OtherColumns>
  ): GPUExpression<number | null, Columns | OtherColumns>;
  divide<OtherColumns extends string>(
    this: GPUExpression<readonly number[] | null, Columns>,
    expression: GPUExpression<readonly number[] | null, OtherColumns>
  ): GPUExpression<readonly number[] | null, Columns | OtherColumns>;
  divide<OtherColumns extends string>(
    this: GPUExpression<GPUExpressionNumericValue, Columns>,
    expression: GPUExpression<GPUExpressionNumericValue, OtherColumns>
  ): GPUExpression<GPUExpressionNumericValue, Columns | OtherColumns> {
    return makeBinaryExpression('divide', this, expression);
  }

  /** Negates one numeric expression while propagating null values. */
  negate(this: GPUExpression<number | null, Columns>): GPUExpression<number | null, Columns> {
    return makeUnaryExpression('negate', this);
  }

  /** Compares two expressions for equality using explicit nullable semantics. */
  equal<OtherValue, OtherColumns extends string>(
    expression: GPUExpression<OtherValue, OtherColumns>
  ): GPUExpression<boolean, Columns | OtherColumns> {
    return makeBinaryExpression('equal', this, expression);
  }

  /** Compares two expressions for inequality using explicit nullable semantics. */
  notEqual<OtherValue, OtherColumns extends string>(
    expression: GPUExpression<OtherValue, OtherColumns>
  ): GPUExpression<boolean, Columns | OtherColumns> {
    return makeBinaryExpression('not-equal', this, expression);
  }

  /** Tests whether the left numeric expression exceeds the right expression. */
  greaterThan<OtherColumns extends string>(
    this: GPUExpression<number | null, Columns>,
    expression: GPUExpression<number | null, OtherColumns>
  ): GPUExpression<boolean, Columns | OtherColumns> {
    return makeBinaryExpression('greater-than', this, expression);
  }

  /** Tests whether the left numeric expression is at least the right expression. */
  greaterThanOrEqual<OtherColumns extends string>(
    this: GPUExpression<number | null, Columns>,
    expression: GPUExpression<number | null, OtherColumns>
  ): GPUExpression<boolean, Columns | OtherColumns> {
    return makeBinaryExpression('greater-than-or-equal', this, expression);
  }

  /** Tests whether the left numeric expression is less than the right expression. */
  lessThan<OtherColumns extends string>(
    this: GPUExpression<number | null, Columns>,
    expression: GPUExpression<number | null, OtherColumns>
  ): GPUExpression<boolean, Columns | OtherColumns> {
    return makeBinaryExpression('less-than', this, expression);
  }

  /** Tests whether the left numeric expression is at most the right expression. */
  lessThanOrEqual<OtherColumns extends string>(
    this: GPUExpression<number | null, Columns>,
    expression: GPUExpression<number | null, OtherColumns>
  ): GPUExpression<boolean, Columns | OtherColumns> {
    return makeBinaryExpression('less-than-or-equal', this, expression);
  }

  /** Combines boolean expressions using SQL-compatible three-valued conjunction. */
  and<OtherColumns extends string>(
    this: GPUExpression<boolean, Columns>,
    expression: GPUExpression<boolean, OtherColumns>
  ): GPUExpression<boolean, Columns | OtherColumns> {
    return makeBinaryExpression('and', this, expression);
  }

  /** Combines boolean expressions using SQL-compatible three-valued disjunction. */
  or<OtherColumns extends string>(
    this: GPUExpression<boolean, Columns>,
    expression: GPUExpression<boolean, OtherColumns>
  ): GPUExpression<boolean, Columns | OtherColumns> {
    return makeBinaryExpression('or', this, expression);
  }

  /** Negates a boolean expression without converting null to a valid value. */
  not(this: GPUExpression<boolean, Columns>): GPUExpression<boolean, Columns> {
    return makeUnaryExpression('not', this);
  }

  /** Returns a non-null boolean indicating whether this expression has a valid value. */
  isValid(): GPUExpression<boolean, Columns> {
    return makeUnaryExpression('is-valid', this);
  }

  /** Returns a non-null boolean indicating whether this expression is null. */
  isNull(): GPUExpression<boolean, Columns> {
    return makeUnaryExpression('is-null', this);
  }
}

/** References a named source column without accessing GPU storage. */
export function column<Name extends string>(name: Name): GPUExpression<number | null, Name> {
  return new GPUExpression(makeColumnNode(name));
}

/** References a packed vector column. The query planner resolves its format from the schema. */
export function vectorColumn<Name extends string>(
  name: Name
): GPUExpression<readonly number[] | null, Name> {
  return new GPUExpression(makeColumnNode(name));
}

function makeColumnNode(name: string): GPUExpressionNode {
  if (typeof name !== 'string' || name.length === 0) {
    throw new Error('GPUDataFrame expression columns require a nonempty name');
  }
  return {kind: 'column', name};
}

/** Creates one immutable portable scalar literal without embedding it in generated WGSL. */
export function literal<Value extends GPUExpressionValue>(
  value: Value
): GPUExpression<Value, never> {
  assertValidExpressionValue(value, 'literal');
  return new GPUExpression({kind: 'literal', value});
}

/** Creates one reusable, caller-controlled scalar parameter with an explicit default value. */
export function parameter<Value extends GPUExpressionValue>(
  name: string,
  value: Value
): GPUExpression<Value, never> {
  if (typeof name !== 'string' || name.length === 0) {
    throw new Error('GPUDataFrame expression parameters require a nonempty name');
  }
  assertValidExpressionValue(value, 'parameter');
  return new GPUExpression({kind: 'parameter', name, value});
}

/** Combines boolean expressions using SQL-compatible three-valued conjunction. */
export function and<LeftColumns extends string, RightColumns extends string>(
  left: GPUExpression<boolean, LeftColumns>,
  right: GPUExpression<boolean, RightColumns>
): GPUExpression<boolean, LeftColumns | RightColumns> {
  return makeBinaryExpression('and', left, right);
}

/** Combines boolean expressions using SQL-compatible three-valued disjunction. */
export function or<LeftColumns extends string, RightColumns extends string>(
  left: GPUExpression<boolean, LeftColumns>,
  right: GPUExpression<boolean, RightColumns>
): GPUExpression<boolean, LeftColumns | RightColumns> {
  return makeBinaryExpression('or', left, right);
}

/** Negates one boolean expression without converting null to a valid value. */
export function not<Columns extends string>(
  expression: GPUExpression<boolean, Columns>
): GPUExpression<boolean, Columns> {
  return makeUnaryExpression('not', expression);
}

/** Collects exact source-column references for CPU-only query validation. @internal */
export function getGPUExpressionColumnNames(expression: GPUExpression<any, string>): string[] {
  const columnNames = new Set<string>();
  collectGPUExpressionColumnNames(expression.node, columnNames);
  return Array.from(columnNames);
}

/** Resolves format constraints from result-producing nodes. @internal */
export function getGPUExpressionResultFormats(
  node: GPUExpressionNode,
  columns: ReadonlyMap<string, string | undefined>,
  formats = new Set<string | undefined>()
): Set<string | undefined> {
  switch (node.kind) {
    case 'column':
      formats.add(columns.get(node.name));
      break;
    case 'vector':
    case 'cast':
      formats.add(node.format);
      break;
    case 'unary':
      if (isGPUScalarFunction(node.operator)) {
        const input = getGPUExpressionResultFormats(node.operand, columns);
        for (const format of input.size ? input : ['float32']) formats.add(format);
      } else {
        getGPUExpressionResultFormats(node.operand, columns, formats);
      }
      break;
    case 'binary':
      if (node.operator === 'atan2' || node.operator === 'power') {
        formats.add('float32');
        break;
      }
      getGPUExpressionResultFormats(node.left, columns, formats);
      getGPUExpressionResultFormats(node.right, columns, formats);
      break;
    case 'conditional':
      getGPUExpressionResultFormats(node.whenTrue, columns, formats);
      getGPUExpressionResultFormats(node.otherwise, columns, formats);
      break;
  }
  return formats;
}

/** Clones every closed node so caller-owned child objects cannot alter an immutable query plan. */
function cloneFrozenGPUExpressionNode(node: GPUExpressionNode): GPUExpressionNode {
  switch (node.kind) {
    case 'vector':
      return Object.freeze({
        kind: 'vector',
        format: node.format,
        components: Object.freeze(node.components.map(cloneFrozenGPUExpressionNode))
      });
    case 'cast':
      return Object.freeze({
        kind: 'cast',
        format: node.format,
        ...(node.checked ? {checked: true as const} : {}),
        operand: cloneFrozenGPUExpressionNode(node.operand)
      });
    case 'conditional':
      return Object.freeze({
        kind: 'conditional',
        condition: cloneFrozenGPUExpressionNode(node.condition),
        whenTrue: cloneFrozenGPUExpressionNode(node.whenTrue),
        otherwise: cloneFrozenGPUExpressionNode(node.otherwise)
      });
    case 'column':
      return Object.freeze({kind: 'column', name: node.name});
    case 'literal':
      return Object.freeze({kind: 'literal', value: node.value});
    case 'parameter':
      return Object.freeze({kind: 'parameter', name: node.name, value: node.value});
    case 'unary':
      return Object.freeze({
        kind: 'unary',
        operator: node.operator,
        operand: cloneFrozenGPUExpressionNode(node.operand)
      });
    case 'binary':
      return Object.freeze({
        kind: 'binary',
        operator: node.operator,
        ...(node.checkedArithmetic ? {checkedArithmetic: true as const} : {}),
        left: cloneFrozenGPUExpressionNode(node.left),
        right: cloneFrozenGPUExpressionNode(node.right)
      });
    default:
      throw new Error('GPUDataFrame expression contains an unsupported operation');
  }
}

function collectGPUExpressionColumnNames(node: GPUExpressionNode, columnNames: Set<string>): void {
  switch (node.kind) {
    case 'vector':
      for (const component of node.components)
        collectGPUExpressionColumnNames(component, columnNames);
      break;
    case 'cast':
      collectGPUExpressionColumnNames(node.operand, columnNames);
      break;
    case 'conditional':
      collectGPUExpressionColumnNames(node.condition, columnNames);
      collectGPUExpressionColumnNames(node.whenTrue, columnNames);
      collectGPUExpressionColumnNames(node.otherwise, columnNames);
      break;
    case 'column':
      columnNames.add(node.name);
      break;
    case 'literal':
    case 'parameter':
      break;
    case 'unary':
      collectGPUExpressionColumnNames(node.operand, columnNames);
      break;
    case 'binary':
      collectGPUExpressionColumnNames(node.left, columnNames);
      collectGPUExpressionColumnNames(node.right, columnNames);
      break;
    default:
      throw new Error('GPUDataFrame expression contains an unsupported operation');
  }
}

function makeUnaryExpression<Value, Columns extends string>(
  operator: GPUExpressionUnaryOperator,
  expression: GPUExpression<any, Columns>
): GPUExpression<Value, Columns> {
  return new GPUExpression({kind: 'unary', operator, operand: expression.node});
}

function makeBinaryExpression<Value, LeftColumns extends string, RightColumns extends string>(
  operator: GPUExpressionBinaryOperator,
  left: GPUExpression<any, LeftColumns>,
  right: GPUExpression<any, RightColumns>
): GPUExpression<Value, LeftColumns | RightColumns> {
  return new GPUExpression({kind: 'binary', operator, left: left.node, right: right.node});
}

function assertValidExpressionValue(
  value: GPUExpressionValue,
  kind: 'literal' | 'parameter'
): void {
  if (
    value !== null &&
    typeof value !== 'boolean' &&
    (typeof value !== 'number' || !Number.isFinite(value))
  ) {
    throw new Error(`GPUDataFrame ${kind} values must be finite numbers, booleans, or null`);
  }
}

/**
 * Constructs a fixed-width numeric vector. A null component makes the whole row null.
 *
 * @example
 * ```ts
 * const position = vector('float32x3', [column('x'), column('y'), column('z')]);
 * ```
 */
export function vector<Columns extends string>(
  format: GPUExpressionNumericFormat,
  components: readonly GPUExpression<number | null, Columns>[]
): GPUExpression<readonly number[] | null, Columns> {
  const width = getGPUVectorWGSLLayout(format).components;
  if (![2, 3, 4].includes(width) || components.length !== width)
    throw new Error('Vector width must match its format');
  return new GPUExpression({
    kind: 'vector',
    format,
    components: components.map(component => component.node)
  });
}

/**
 * Converts a numeric expression to the requested format while preserving its width.
 *
 * @example
 * ```ts
 * const position = vector('sint32x2', [column('x'), column('y')]);
 * const floatPosition = cast(position, 'float32x2');
 * ```
 */
export function cast<
  Value extends GPUExpressionNumericValue,
  Columns extends string,
  Format extends GPUExpressionNumericFormat
>(
  expression: GPUExpression<Value, Columns>,
  format: Format
): GPUExpression<Value, Columns> & {
  readonly node: {readonly kind: 'cast'; readonly format: Format};
} {
  const result = new GPUExpression<Value, Columns>(makeGPUCastNode(expression.node, format));
  return result as GPUExpression<Value, Columns> & {
    readonly node: {readonly kind: 'cast'; readonly format: Format};
  };
}

export function makeGPUCastNode<Format extends GPUExpressionNumericFormat>(
  operand: GPUExpressionNode,
  format: Format
): {kind: 'cast'; format: Format; operand: GPUExpressionNode} {
  const width = getGPUVectorWGSLLayout(format).components;
  const operandWidth = getKnownExpressionWidth(operand);
  if (operandWidth !== undefined && operandWidth !== width) {
    throw new Error('Numeric casts must preserve width');
  }
  return {kind: 'cast', format, operand};
}

function getKnownExpressionWidth(node: GPUExpressionNode): number | undefined {
  switch (node.kind) {
    case 'vector':
    case 'cast':
      return getGPUVectorWGSLLayout(node.format).components;
    case 'conditional':
      return 1;
    case 'literal':
    case 'parameter':
      return node.value === null ? undefined : 1;
    case 'unary':
      return node.operator === 'negate' ? getKnownExpressionWidth(node.operand) : 1;
    case 'binary': {
      if (isBooleanExpressionNode(node)) {
        return 1;
      }
      const leftWidth = getKnownExpressionWidth(node.left);
      const rightWidth = getKnownExpressionWidth(node.right);
      if (leftWidth !== undefined && rightWidth !== undefined && leftWidth !== rightWidth) {
        throw new Error('Numeric arithmetic requires matching widths');
      }
      return leftWidth ?? rightWidth;
    }
    case 'column':
      return undefined;
  }
}

/** Selects a scalar value when the condition is true. A null condition selects the fallback. */
export function caseWhen<
  ConditionColumns extends string,
  TrueColumns extends string,
  OtherwiseColumns extends string
>(
  condition: GPUExpression<boolean | null, ConditionColumns>,
  whenTrue: GPUExpression<number | null, TrueColumns>,
  otherwise: GPUExpression<number | null, OtherwiseColumns>
): GPUExpression<number | null, ConditionColumns | TrueColumns | OtherwiseColumns> {
  return new GPUExpression({
    kind: 'conditional',
    condition: condition.node,
    whenTrue: whenTrue.node,
    otherwise: otherwise.node
  });
}

/** Returns the first valid scalar value, falling back when the first input is null. */
export function coalesce<LeftColumns extends string, RightColumns extends string>(
  value: GPUExpression<number | null, LeftColumns>,
  fallback: GPUExpression<number | null, RightColumns>
): GPUExpression<number | null, LeftColumns | RightColumns> {
  return makeBinaryExpression('coalesce', value, fallback);
}

/** Returns null when two valid scalar values compare equal. */
export function nullIf<LeftColumns extends string, RightColumns extends string>(
  value: GPUExpression<number | null, LeftColumns>,
  sentinel: GPUExpression<number | null, RightColumns>
): GPUExpression<number | null, LeftColumns | RightColumns> {
  return makeBinaryExpression('nullif', value, sentinel);
}

/** Checks whether the expression produces a boolean result. */
export function isBooleanExpressionNode(node: GPUExpressionNode): boolean {
  switch (node.kind) {
    case 'column':
      return false;
    case 'literal':
    case 'parameter':
      return typeof node.value === 'boolean';
    case 'unary':
      return node.operator === 'not' || node.operator === 'is-valid' || node.operator === 'is-null';
    case 'binary':
      if (node.operator === 'try')
        return isBooleanExpressionNode(node.left) || isBooleanExpressionNode(node.right);
      return (
        node.operator === 'equal' ||
        node.operator === 'not-equal' ||
        node.operator === 'greater-than' ||
        node.operator === 'greater-than-or-equal' ||
        node.operator === 'less-than' ||
        node.operator === 'less-than-or-equal' ||
        node.operator === 'and' ||
        node.operator === 'or'
      );
    default:
      return false;
  }
}
