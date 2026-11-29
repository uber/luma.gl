// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {compareUTF8} from '@math.gl/core/utf8';
import type {Expression} from '@math.gl/sql/expressions';
import type {GPUExpressionBinaryOperator, GPUExpressionNode} from '../gpu-dataframe/gpu-expression';

/** Bound SQL text column and its immutable lexical codebook. @internal */
export type GPUSQLTextOperand = Readonly<{
  /** Projected or gathered GPU column holding lexical codes. */
  column: GPUExpressionNode;
  /** Labels in the byte order used by math.gl SQL. */
  labels: readonly string[];
}>;

/** SQL comparison spelling paired with its GPU equivalent and reversed equivalent. */
const COMPARISONS = {
  '==': ['equal', 'equal'],
  '===': ['equal', 'equal'],
  '!=': ['not-equal', 'not-equal'],
  '!==': ['not-equal', 'not-equal'],
  '<': ['less-than', 'greater-than'],
  '<=': ['less-than-or-equal', 'greater-than-or-equal'],
  '>': ['greater-than', 'less-than'],
  '>=': ['greater-than-or-equal', 'less-than-or-equal']
} as const;

/** Maps text predicates to lexical code comparisons while preserving SQL nulls. @internal */
export function lowerGPUSQLTextPredicate(
  expression: Expression,
  bind: (operand: Expression) => GPUSQLTextOperand | undefined
): GPUExpressionNode | undefined {
  if (expression.type === 'BinaryExpression' && Object.hasOwn(COMPARISONS, expression.operator)) {
    /** Comparison operators in expression order and reversed order. */
    const [forward, reverse] = COMPARISONS[expression.operator as keyof typeof COMPARISONS];
    /** Resolve both sides if the AST names two codebook-backed text columns. */
    const left = bind(expression.left as Expression);
    /** Optional textual comparison field on the right side. */
    const right = bind(expression.right as Expression);
    if (left && right) {
      if (
        left.labels !== right.labels &&
        (left.labels.length !== right.labels.length ||
          left.labels.some((label, index) => label !== right.labels[index]))
      )
        throw new Error('GPUSQL text comparisons require the same lexical codebook');
      return {kind: 'binary', operator: forward, left: left.column, right: right.column};
    }
    if (left) return compareTextLiteral(left, forward, expression.right as Expression);
    if (right) return compareTextLiteral(right, reverse, expression.left as Expression);
  }

  if (
    expression.type === 'CallExpression' &&
    expression.callee.type === 'Identifier' &&
    expression.callee['name'] === 'in' &&
    expression.arguments.length > 0
  ) {
    /** Shared parser represents IN as one subject followed by candidates. */
    const [subject, ...candidates] = expression.arguments as Expression[];
    /** Bind only when this is a normalized text-key comparison. */
    const text = bind(subject);
    if (!text) return undefined;
    if (!candidates.length || candidates.length > 64)
      throw new Error('GPUSQL text IN requires one to 64 candidates');
    return candidates
      .map(candidate => compareTextLiteral(text, 'equal', candidate))
      .reduce((left, right) => ({kind: 'binary', operator: 'or', left, right}));
  }

  return undefined;
}

/** Binds a text literal to an exact code or to an insertion point in the lexical codebook. */
function compareTextLiteral(
  {column, labels}: GPUSQLTextOperand,
  operator: GPUExpressionBinaryOperator,
  literal: Expression
): GPUExpressionNode {
  if (literal.type !== 'Literal' || (typeof literal.value !== 'string' && literal.value !== null)) {
    throw new Error('GPUSQL text comparisons require a text or null literal');
  }
  if (literal.value === null) {
    return {kind: 'binary', operator, left: column, right: {kind: 'literal', value: null}};
  }
  /** Rank is a lower bound, also valid when the literal is absent. */
  const rank = getTextLowerBound(labels, literal.value);
  /** Codebook labels contain exact logical values. */
  const found = labels[rank] === literal.value;
  if (operator === 'equal' || operator === 'not-equal') {
    return found
      ? {kind: 'binary', operator, left: column, right: {kind: 'literal', value: rank}}
      : {
          kind: 'binary',
          operator: operator === 'equal' ? 'not-equal' : 'equal',
          left: column,
          right: column
        };
  }
  /** Convert inclusive/exclusive comparison to a single half-open rank boundary. */
  const ceiling =
    rank + Number(found && (operator === 'less-than-or-equal' || operator === 'greater-than'));
  /** Codes below the boundary match the two lower-side operators. */
  const lowerSide = operator === 'less-than' || operator === 'less-than-or-equal';
  if (ceiling === labels.length) {
    // Self-comparison makes an out-of-range boundary constant only on non-null rows.
    return {
      kind: 'binary',
      operator: lowerSide ? 'equal' : 'not-equal',
      left: column,
      right: column
    };
  }
  return {
    kind: 'binary',
    operator: lowerSide ? 'less-than' : 'greater-than-or-equal',
    left: column,
    right: {kind: 'literal', value: ceiling}
  };
}

/** Finds the first code whose UTF-8 bytes compare greater than or equal to the literal. */
function getTextLowerBound(labels: readonly string[], text: string): number {
  /** Byte comparison uses the same collation as Arrow SQL ordering. */
  const encoder = new TextEncoder();
  /** Encode the search term once. */
  const target = encoder.encode(text);
  /** Inclusive lower bound for the remaining search. */
  let first = 0;
  /** Exclusive upper bound for the remaining search. */
  let last = labels.length;
  while (first < last) {
    /** Midpoint remains exact even for large supported codebooks. */
    const middle = Math.floor((first + last) / 2);
    /** Encode only labels actually probed by binary search. */
    const bytes = encoder.encode(labels[middle]);
    if (compareUTF8(bytes, 0, bytes.length, target, 0, target.length) < 0) {
      first = middle + 1;
    } else {
      last = middle;
    }
  }
  return first;
}
