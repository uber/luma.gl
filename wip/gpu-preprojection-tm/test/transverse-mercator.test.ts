// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// Spike tests. Run with: node --test test/*.test.ts

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  divideDoubleSingle,
  fromDoubleSingle,
  multiplyDoubleSingle,
  toDoubleSingle,
  twoProduct,
  twoSum
} from '../src/double-single.ts';
import {
  FULL_PRECISION_PLAN,
  getTransverseMercatorOrigin,
  projectTransverseMercatorDoubleSingle
} from '../src/transverse-mercator-double-single.ts';
import {
  DEGREES_TO_RADIANS,
  getConformalLatitude,
  getExactConformalLatitude,
  getTransverseMercatorConstants,
  getUTMParameters,
  projectTransverseMercator
} from '../src/transverse-mercator-reference.ts';
import {
  TRANSVERSE_MERCATOR_GLSL_VERTEX,
  TRANSVERSE_MERCATOR_WGSL
} from '../src/transverse-mercator-shaders.ts';

/** PROJ 9.9.0 (pyproj 3.8.0) EPSG:4326 -> EPSG:326zz values: zone, lon, lat, easting, northing. */
const PROJ_REFERENCE: [number, number, number, number, number][] = [
  [20, -64.0, 18.0, 394133.00126403355, 1990471.0523737199],
  [20, -69.0, 15.0, -146074.85776832257, 1667104.7723105142],
  [20, -57.0, 21.0, 1124426.819832717, 2333894.302043038],
  [20, -63.123456789, 17.987654321, 486929.62336254236, 1988824.0135510701],
  [32, 6.0, 61.0, 337781.7791312609, 6766502.990171133],
  [32, 3.0, 64.0, 206857.65964903997, 7110827.152795633],
  [32, 15.0, 58.0, 854370.4682146369, 6444468.053663436]
];

const ORIGINS: Record<number, [number, number]> = {20: [-64, 18], 32: [6, 61]};

test('conformal latitude series matches the exact formula', () => {
  const constants = getTransverseMercatorConstants(getUTMParameters(20));
  let maximum = 0;
  for (let degrees = -85; degrees <= 85; degrees += 0.25) {
    const latitude = degrees * DEGREES_TO_RADIANS;
    maximum = Math.max(
      maximum,
      Math.abs(
        getConformalLatitude(latitude, constants) - getExactConformalLatitude(latitude, constants)
      )
    );
  }
  assert.ok(maximum < 1e-14, `max difference ${maximum} rad`);
});

test('binary64 series matches PROJ to a nanometre scale', () => {
  for (const [zone, longitude, latitude, easting, northing] of PROJ_REFERENCE) {
    const [x, y] = projectTransverseMercator(longitude, latitude, getUTMParameters(zone));
    assert.ok(Math.abs(x - easting) < 1e-8, `easting ${x} vs ${easting}`);
    assert.ok(Math.abs(y - northing) < 1e-8, `northing ${y} vs ${northing}`);
  }
});

test('double-single primitives are exact or near exact', () => {
  const a = Math.fround(1.2345678);
  const b = Math.fround(3.3333333e-5);
  assert.equal(fromDoubleSingle(twoSum(a, b)), a + b);
  assert.equal(fromDoubleSingle(twoProduct(a, b)), a * b);
  const x = toDoubleSingle(Math.PI);
  const y = toDoubleSingle(Math.E);
  const quotient = fromDoubleSingle(divideDoubleSingle(x, y));
  const product = fromDoubleSingle(multiplyDoubleSingle(x, y));
  const exactX = fromDoubleSingle(x);
  const exactY = fromDoubleSingle(y);
  assert.ok(Math.abs(quotient / (exactX / exactY) - 1) < 1e-13, `quotient ${quotient}`);
  assert.ok(Math.abs(product / (exactX * exactY) - 1) < 1e-13, `product ${product}`);
});

test('origin of the double-single kernel matches PROJ', () => {
  for (const [zone, longitude, latitude, easting, northing] of PROJ_REFERENCE) {
    if (ORIGINS[zone][0] !== longitude || ORIGINS[zone][1] !== latitude) continue;
    const origin = getTransverseMercatorOrigin(getUTMParameters(zone), longitude, latitude);
    assert.ok(Math.abs(origin.easting - easting) < 1e-8);
    assert.ok(Math.abs(origin.northing - northing) < 1e-8);
    const output = projectTransverseMercatorDoubleSingle(
      ...toDoubleSingle(longitude),
      ...toDoubleSingle(latitude),
      origin.uniforms
    );
    // Only the f32 tails of the series contribute at the origin: far below a micrometre.
    assert.ok(Math.hypot(output[0] + output[1], output[2] + output[3]) < 1e-5, `${output}`);
  }
});

test('double-single kernel matches PROJ within 1 mm, up to 3 degrees outside the zone', () => {
  for (const [zone, longitude, latitude, easting, northing] of PROJ_REFERENCE) {
    const origin = getTransverseMercatorOrigin(getUTMParameters(zone), ...ORIGINS[zone]);
    const output = projectTransverseMercatorDoubleSingle(
      ...toDoubleSingle(longitude),
      ...toDoubleSingle(latitude),
      origin.uniforms
    );
    const eastingError = origin.easting + output[0] + output[1] - easting;
    const northingError = origin.northing + output[2] + output[3] - northing;
    assert.ok(
      Math.hypot(eastingError, northingError) < 1e-3,
      `error ${eastingError}, ${northingError}`
    );
    // The f32 high parts alone are the offsets a CPU-preprojection shader consumes.
    const offsetError = Math.hypot(
      output[0] - (easting - origin.easting),
      output[2] - (northing - origin.northing)
    );
    const offsetUlp = 2 ** (Math.floor(Math.log2(Math.hypot(output[0], output[2]) || 1)) - 23);
    assert.ok(offsetError <= offsetUlp + 1e-3, `offset error ${offsetError}`);
  }
});

test('f32 input differences lose decimetres (the inputs need double-single)', () => {
  const parameters = getUTMParameters(20);
  const origin = getTransverseMercatorOrigin(parameters, ...ORIGINS[20]);
  let fullError = 0;
  let float32Error = 0;
  for (let longitude = -69; longitude <= -57; longitude += 0.37) {
    for (let latitude = 15; latitude <= 21; latitude += 0.29) {
      const [easting, northing] = projectTransverseMercator(longitude, latitude, parameters);
      for (const [plan, isFull] of [
        [FULL_PRECISION_PLAN, true],
        [{...FULL_PRECISION_PLAN, inputDifference: false}, false]
      ] as const) {
        const output = projectTransverseMercatorDoubleSingle(
          ...toDoubleSingle(longitude),
          ...toDoubleSingle(latitude),
          origin.uniforms,
          plan
        );
        const error = Math.hypot(
          origin.easting + output[0] + output[1] - easting,
          origin.northing + output[2] + output[3] - northing
        );
        if (isFull) fullError = Math.max(fullError, error);
        else float32Error = Math.max(float32Error, error);
      }
    }
  }
  assert.ok(fullError < 1e-3, `double-single error ${fullError}`);
  assert.ok(float32Error > 0.1, `f32 input error ${float32Error}`);
});

test('shader sources are fully expanded', () => {
  for (const source of [TRANSVERSE_MERCATOR_WGSL, TRANSVERSE_MERCATOR_GLSL_VERTEX]) {
    assert.ok(!source.includes('${'));
    assert.ok(source.includes('divideDS(rotatedY, rotatedX)'));
  }
});
