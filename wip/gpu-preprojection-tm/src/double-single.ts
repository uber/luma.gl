// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Spike code. Double-single ("float-float") arithmetic emulated with
// Math.fround. Error-free transformations after T. J. Dekker, "A floating-point technique
// for extending the available precision", Numer. Math. 18 (1971) 224-242, and
// D. E. Knuth, TAOCP vol. 2, sec. 4.2.2 (TwoSum). The same operations appear in the WGSL
// and GLSL shaders of this spike, so the emulator predicts GPU results on IEEE-754 f32 hardware.
// Each `f(...)` rounding here has a `fenceFloat(...)` in the shaders, in the same order, so a
// fast-math driver compiler cannot fuse or reassociate it.

const f = Math.fround;

/** Dekker splitter for binary32: 2^12 + 1. */
const SPLITTER = 4097;

/** An unevaluated sum high + low of two binary32 values, |low| <= ulp(high) / 2. */
export type DoubleSingle = [high: number, low: number];

/** Splits a binary64 value into the nearest double-single value. */
export function toDoubleSingle(value: number): DoubleSingle {
  const high = f(value);
  return [high, f(value - high)];
}

/** Returns the binary64 value of a double-single pair. */
export function fromDoubleSingle(value: DoubleSingle): number {
  return value[0] + value[1];
}

/** Knuth TwoSum: exact sum of two binary32 values. */
export function twoSum(a: number, b: number): DoubleSingle {
  const sum = f(a + b);
  const bVirtual = f(sum - a);
  const aVirtual = f(sum - bVirtual);
  return [sum, f(f(a - aVirtual) + f(b - bVirtual))];
}

/** Dekker FastTwoSum, requires |a| >= |b|. */
export function quickTwoSum(a: number, b: number): DoubleSingle {
  const sum = f(a + b);
  return [sum, f(b - f(sum - a))];
}

/** Dekker split of a binary32 value into two 12-bit halves. */
function split(a: number): DoubleSingle {
  const scaled = f(SPLITTER * a);
  const high = f(scaled - f(scaled - a));
  return [high, f(a - high)];
}

/** Dekker TwoProduct: exact product of two binary32 values without FMA. */
export function twoProduct(a: number, b: number): DoubleSingle {
  const product = f(a * b);
  const [aHigh, aLow] = split(a);
  const [bHigh, bLow] = split(b);
  const error = f(
    f(f(f(f(aHigh * bHigh) - product) + f(aHigh * bLow)) + f(aLow * bHigh)) + f(aLow * bLow)
  );
  return [product, error];
}

/** Double-single addition. */
export function addDoubleSingle(a: DoubleSingle, b: DoubleSingle): DoubleSingle {
  const [sum, sumError] = twoSum(a[0], b[0]);
  const [lowSum, lowError] = twoSum(a[1], b[1]);
  const [high, low] = quickTwoSum(sum, f(sumError + lowSum));
  return quickTwoSum(high, f(low + lowError));
}

/** Double-single subtraction. */
export function subtractDoubleSingle(a: DoubleSingle, b: DoubleSingle): DoubleSingle {
  return addDoubleSingle(a, [-b[0], -b[1]]);
}

/** Adds a binary32 value to a double-single value. */
export function addFloat(a: DoubleSingle, b: number): DoubleSingle {
  const [sum, error] = twoSum(a[0], b);
  return quickTwoSum(sum, f(error + a[1]));
}

/** Double-single multiplication. */
export function multiplyDoubleSingle(a: DoubleSingle, b: DoubleSingle): DoubleSingle {
  const [product, error] = twoProduct(a[0], b[0]);
  return quickTwoSum(product, f(error + f(f(a[0] * b[1]) + f(a[1] * b[0]))));
}

/** Multiplies a double-single value by a binary32 value. */
export function multiplyFloat(a: DoubleSingle, b: number): DoubleSingle {
  const [product, error] = twoProduct(a[0], b);
  return quickTwoSum(product, f(error + f(a[1] * b)));
}

/** Double-single division with two remainder corrections; tolerates an inexact f32 divide. */
export function divideDoubleSingle(a: DoubleSingle, b: DoubleSingle): DoubleSingle {
  const first = f(a[0] / b[0]);
  const remainder = subtractDoubleSingle(a, multiplyFloat(b, first));
  const second = f(remainder[0] / b[0]);
  const secondRemainder = subtractDoubleSingle(remainder, multiplyFloat(b, second));
  const third = f(secondRemainder[0] / b[0]);
  return addFloat(quickTwoSum(first, second), third);
}
