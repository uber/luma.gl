// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// Spike tests for the error-free-transform fences and the GPU self-test.
// Run with: node --test test/*.test.ts

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  getSelfTestPoints,
  measureSelfTestErrors,
  SELF_TEST_TOLERANCE_METRES,
  SELF_TEST_ZONE
} from '../src/self-test.ts';
import {
  projectTransverseMercatorDoubleSingle,
  projectTransverseMercatorFloat32
} from '../src/transverse-mercator-double-single.ts';
import {
  getTransverseMercatorConstants,
  getUTMParameters
} from '../src/transverse-mercator-reference.ts';
import {
  getTransverseMercatorShaders,
  TRANSVERSE_MERCATOR_GLSL_VERTEX,
  TRANSVERSE_MERCATOR_WGSL
} from '../src/transverse-mercator-shaders.ts';

/** Functions whose binary float operations must each be rounded separately. */
const ERROR_FREE_FUNCTIONS = [
  'twoSum',
  'quickTwoSum',
  'splitFloat',
  'twoProduct',
  'addDS',
  'addFloat',
  'multiplyDS',
  'multiplyFloat',
  'divideDS'
];

/** Returns the body of one generated shader function. */
function getFunctionBody(source: string, name: string): string {
  const match = new RegExp(`(?:fn |vec2 |float )${name}\\([^{]*\\{([\\s\\S]*?)\\n\\}`).exec(source);
  assert.ok(match, `function ${name} not found`);
  return match[1];
}

/** Counts the space-delimited binary operators + - * / of a source line. */
function countBinaryOperators(line: string): number {
  return (line.match(/ [-+*/] /g) ?? []).length;
}

const SOURCES = {wgsl: TRANSVERSE_MERCATOR_WGSL, glsl: TRANSVERSE_MERCATOR_GLSL_VERTEX};

test('every float operation of the error-free transformations is fenced', () => {
  for (const [language, source] of Object.entries(SOURCES)) {
    for (const name of ERROR_FREE_FUNCTIONS) {
      let operators = 0;
      for (const line of getFunctionBody(source, name).split('\n')) {
        if (line.trim().startsWith('//')) continue;
        const lineOperators = countBinaryOperators(line);
        const fences = (line.match(/fenceFloat\(/g) ?? []).length;
        operators += lineOperators;
        assert.ok(
          fences >= lineOperators,
          `${language} ${name}: ${lineOperators} operations, ${fences} fences in '${line.trim()}'`
        );
      }
      // Each listed function computes something: no operators means a parse error.
      assert.ok(operators > 0, `${language} ${name}: no operations found`);
    }
  }
});

test('the fence is an integer OR with zero bits derived from the runtime one', () => {
  const wgslFence = getFunctionBody(TRANSVERSE_MERCATOR_WGSL, 'fenceFloat');
  const glslFence = getFunctionBody(TRANSVERSE_MERCATOR_GLSL_VERTEX, 'fenceFloat');
  assert.match(wgslFence, /bitcast<f32>\(bitcast<u32>\(value\) \| zeroBits\)/);
  assert.match(glslFence, /uintBitsToFloat\(floatBitsToUint\(value\) \| zeroBits\)/);
  assert.match(TRANSVERSE_MERCATOR_WGSL, /zeroBits = bitcast<u32>\(one\) \^ 0x3f800000u;/);
  assert.match(
    TRANSVERSE_MERCATOR_GLSL_VERTEX,
    /zeroBits = floatBitsToUint\(one\) \^ 0x3f800000u;/
  );

  // With the uniform one = 1.0, zeroBits is 0 and the fence returns every value bit for bit.
  const word = new Uint32Array(1);
  const float = new Float32Array(word.buffer);
  float[0] = 1;
  const zeroBits = word[0] ^ 0x3f800000;
  assert.equal(zeroBits, 0);
  for (const value of [Math.fround(-1.2345678e-9), Math.fround(6.6e5), -0, 2 ** -140]) {
    float[0] = value;
    word[0] |= zeroBits;
    assert.ok(Object.is(float[0], value), `${value}`);
  }
});

test('the unfenced variant keeps the same kernel without fences', () => {
  const unfenced = getTransverseMercatorShaders({fence: false});
  assert.equal(getFunctionBody(unfenced.wgsl, 'fenceFloat').trim(), 'return value;');
  assert.equal(getFunctionBody(unfenced.glslVertex, 'fenceFloat').trim(), 'return value;');
  assert.equal(
    unfenced.wgsl.replace(/fn fenceFloat[\s\S]*?\n\}/, ''),
    TRANSVERSE_MERCATOR_WGSL.replace(/fn fenceFloat[\s\S]*?\n\}/, '')
  );
});

test('self-test accepts the double-single emulator output', () => {
  const points = getSelfTestPoints();
  const count = points.longitudes.length;
  assert.equal(count, 16);
  const offsets = new Float64Array(4 * count);
  for (let index = 0; index < count; index++) {
    const output = projectTransverseMercatorDoubleSingle(
      points.inputs[4 * index],
      points.inputs[4 * index + 1],
      points.inputs[4 * index + 2],
      points.inputs[4 * index + 3],
      points.origin.uniforms
    );
    offsets.set(output, 4 * index);
  }
  const errors = measureSelfTestErrors(points, offsets);
  assert.ok(errors.maxErrorMetres < 1e-3, `emulator error ${errors.maxErrorMetres}`);
  // The far points are ~650 km from the origin: the f32 high parts alone round to centimetres.
  assert.ok(errors.maxOffsetErrorMetres < 0.04, `offset error ${errors.maxOffsetErrorMetres}`);
  assert.equal(errors.nonFinite, 0);
  assert.equal(errors.passed, true);
});

test('self-test rejects float32-only output (collapsed low parts) and non-finite output', () => {
  const points = getSelfTestPoints();
  const count = points.longitudes.length;
  const parameters = getUTMParameters(SELF_TEST_ZONE);
  const constants = getTransverseMercatorConstants(parameters);
  const offsets = new Float64Array(4 * count);
  const naive = new Float64Array(2);
  for (let index = 0; index < count; index++) {
    projectTransverseMercatorFloat32(
      points.longitudes[index],
      points.latitudes[index],
      parameters,
      constants,
      points.origin,
      naive
    );
    offsets.set([naive[0], 0, naive[1], 0], 4 * index);
  }
  const errors = measureSelfTestErrors(points, offsets);
  assert.ok(errors.maxErrorMetres > 10 * SELF_TEST_TOLERANCE_METRES, `${errors.maxErrorMetres}`);
  assert.equal(errors.passed, false);

  offsets.fill(0);
  offsets[5] = Number.NaN;
  const nonFinite = measureSelfTestErrors(points, offsets);
  assert.equal(nonFinite.nonFinite, 1);
  assert.equal(nonFinite.passed, false);
});
