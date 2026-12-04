// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// Spike: accuracy of the emulated double-single kernel against PROJ, per-stage precision
// ablation, and CPU timings. Usage: node scripts/analyze-accuracy.ts <data-directory>

import {readFileSync, writeFileSync} from 'node:fs';
import {projectionEngine} from '@math.gl/geospatial/projection';
import {toDoubleSingle} from '../src/double-single.ts';
import {
  FULL_PRECISION_PLAN,
  getTransverseMercatorOrigin,
  type PrecisionPlan,
  projectTransverseMercatorDoubleSingle,
  projectTransverseMercatorFloat32
} from '../src/transverse-mercator-double-single.ts';
import {
  getTransverseMercatorConstants,
  getUTMParameters,
  projectTransverseMercator
} from '../src/transverse-mercator-reference.ts';

/** One test case from manifest.json. */
type ReferenceCase = {
  /** Case name, also the data file name. */
  name: string;
  /** UTM zone (north). */
  zone: number;
  /** Origin longitude in degrees. */
  originLongitude: number;
  /** Origin latitude in degrees. */
  originLatitude: number;
  /** PROJ easting of the origin in metres. */
  originEasting: number;
  /** PROJ northing of the origin in metres. */
  originNorthing: number;
  /** Number of leading points that cluster near the origin. */
  nearCount: number;
};

/** Maximum and 99th percentile of a list of errors in metres. */
type ErrorStatistics = {max: number; p99: number};

const dataDirectory = process.argv[2] ?? 'data';
const manifest = JSON.parse(readFileSync(`${dataDirectory}/manifest.json`, 'utf8'));
const results: Record<string, unknown> = {proj: manifest.proj, count: manifest.count, cases: {}};

/** Returns max and p99 of the absolute values. */
function getStatistics(errors: Float64Array): ErrorStatistics {
  const sorted = Float64Array.from(errors).sort();
  return {
    max: sorted[sorted.length - 1],
    p99: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))]
  };
}

/** Formats an error in metres for a table. */
function formatMetres(value: number): string {
  return value >= 0.01 ? value.toFixed(3) : value.toExponential(2);
}

const ABLATIONS: [string, Partial<PrecisionPlan>][] = [
  ['all stages double-single', {}],
  ['f32 input difference', {inputDifference: false}],
  ['f32 conformal latitude', {conformalLatitude: false}],
  ['f32 sin/cos latitude', {latitudeTrigonometry: false}],
  ['f32 sin/cos longitude', {longitudeTrigonometry: false}],
  ["f32 xi' offset", {sphericalNorthing: false}],
  ["f32 eta' offset", {sphericalEasting: false}],
  ['direct f32 Krueger sum', {seriesDifference: 'direct'}],
  ['f32 final k0 A scale', {finalScale: false}]
];

for (const referenceCase of manifest.cases as ReferenceCase[]) {
  const data = new Float64Array(readFileSync(`${dataDirectory}/${referenceCase.name}.bin`).buffer);
  const count = data.length / 4;
  const longitudes = data.subarray(0, count);
  const latitudes = data.subarray(count, 2 * count);
  const eastings = data.subarray(2 * count, 3 * count);
  const northings = data.subarray(3 * count, 4 * count);
  const parameters = getUTMParameters(referenceCase.zone);
  const constants = getTransverseMercatorConstants(parameters);
  const origin = getTransverseMercatorOrigin(
    parameters,
    referenceCase.originLongitude,
    referenceCase.originLatitude,
    constants
  );
  const caseResult: Record<string, unknown> = {
    originError: Math.hypot(
      origin.easting - referenceCase.originEasting,
      origin.northing - referenceCase.originNorthing
    )
  };
  (results.cases as Record<string, unknown>)[referenceCase.name] = caseResult;
  const nearCount = referenceCase.nearCount;

  // Split inputs into f32 high and low parts once.
  const inputs = new Float32Array(4 * count);
  for (let index = 0; index < count; index++) {
    const [longitudeHigh, longitudeLow] = toDoubleSingle(longitudes[index]);
    const [latitudeHigh, latitudeLow] = toDoubleSingle(latitudes[index]);
    inputs.set([longitudeHigh, longitudeLow, latitudeHigh, latitudeLow], 4 * index);
  }

  // Binary64 series against PROJ.
  const errors = new Float64Array(count);
  const point: [number, number] = [0, 0];
  for (let index = 0; index < count; index++) {
    projectTransverseMercator(longitudes[index], latitudes[index], parameters, constants, point);
    errors[index] = Math.hypot(point[0] - eastings[index], point[1] - northings[index]);
  }
  caseResult['binary64 series'] = getStatistics(errors);

  // Naive f32 baseline.
  const offsets = new Float64Array(2);
  for (let index = 0; index < count; index++) {
    projectTransverseMercatorFloat32(
      longitudes[index],
      latitudes[index],
      parameters,
      constants,
      origin,
      offsets
    );
    errors[index] = Math.hypot(
      offsets[0] - (eastings[index] - origin.easting),
      offsets[1] - (northings[index] - origin.northing)
    );
  }
  caseResult['naive f32 (absolute series, then minus origin)'] = {
    offset: getStatistics(errors),
    offsetNear: getStatistics(errors.subarray(0, nearCount))
  };

  // Double-single kernel and the per-stage ablation.
  const output = new Float64Array(4);
  const offsetErrors = new Float64Array(count);
  for (const [name, overrides] of ABLATIONS) {
    const plan = {...FULL_PRECISION_PLAN, ...overrides};
    for (let index = 0; index < count; index++) {
      projectTransverseMercatorDoubleSingle(
        inputs[4 * index],
        inputs[4 * index + 1],
        inputs[4 * index + 2],
        inputs[4 * index + 3],
        origin.uniforms,
        plan,
        output
      );
      const referenceEasting = eastings[index] - origin.easting;
      const referenceNorthing = northings[index] - origin.northing;
      errors[index] = Math.hypot(
        output[0] + output[1] - referenceEasting,
        output[2] + output[3] - referenceNorthing
      );
      offsetErrors[index] = Math.hypot(output[0] - referenceEasting, output[2] - referenceNorthing);
    }
    caseResult[name] = {
      absolute: getStatistics(errors),
      offset: getStatistics(offsetErrors),
      absoluteNear: getStatistics(errors.subarray(0, nearCount)),
      offsetNear: getStatistics(offsetErrors.subarray(0, nearCount))
    };
  }

  // CPU timings: the same series in binary64 JS, and math.gl (proj4-style engine).
  const timings: Record<string, number> = {};
  const target = new Float64Array(2 * count);
  for (const repeat of [1, 10]) {
    const start = performance.now();
    for (let pass = 0; pass < repeat; pass++) {
      for (let index = 0; index < count; index++) {
        projectTransverseMercator(
          longitudes[index],
          latitudes[index],
          parameters,
          constants,
          point
        );
        target[2 * index] = point[0];
        target[2 * index + 1] = point[1];
      }
    }
    timings[`js binary64 series ${repeat}M ms`] = performance.now() - start;
  }
  const projection = projectionEngine.createProjection({
    from: '+proj=longlat +datum=WGS84 +no_defs',
    to: `+proj=utm +zone=${referenceCase.zone} +datum=WGS84 +units=m +no_defs`
  });
  for (const repeat of [1, 10]) {
    const start = performance.now();
    let mathGLError = 0;
    for (let pass = 0; pass < repeat; pass++) {
      for (let index = 0; index < count; index++) {
        const projected = projection.projectSync([longitudes[index], latitudes[index]]);
        if (pass === 0 && index % 1000 === 0) {
          mathGLError = Math.max(
            mathGLError,
            Math.hypot(projected[0] - eastings[index], projected[1] - northings[index])
          );
        }
      }
    }
    timings[`math.gl projectSync ${repeat}M ms`] = performance.now() - start;
    caseResult['math.gl max error (1 in 1000 sample)'] = mathGLError;
  }
  for (const repeat of [1]) {
    const start = performance.now();
    for (let pass = 0; pass < repeat; pass++) {
      for (let index = 0; index < count; index++) {
        projectTransverseMercatorDoubleSingle(
          inputs[4 * index],
          inputs[4 * index + 1],
          inputs[4 * index + 2],
          inputs[4 * index + 3],
          origin.uniforms,
          FULL_PRECISION_PLAN,
          output
        );
      }
    }
    timings[`js double-single emulation ${repeat}M ms`] = performance.now() - start;
  }
  caseResult.timings = timings;
}

writeFileSync(`${dataDirectory}/accuracy.json`, JSON.stringify(results, null, 2));

/** Writes one line to standard output. */
function print(...values: unknown[]): void {
  process.stdout.write(
    `${values.map(value => (typeof value === 'string' ? value : JSON.stringify(value))).join(' ')}\n`
  );
}

// Print a compact Markdown table.
/** Statistics of one variant, as stored in results. */
type VariantResult = Partial<ErrorStatistics> & {
  absolute?: ErrorStatistics;
  offset: ErrorStatistics;
  offsetNear: ErrorStatistics;
};

for (const [name, caseResult] of Object.entries(
  results.cases as Record<string, Record<string, unknown> & {originError: number}>
)) {
  print(`\n## ${name} (origin error ${formatMetres(caseResult.originError)} m)`);
  print('| variant | abs max | abs p99 | f32 offset max | f32 offset p99 | near f32 offset max |');
  print('|---|---|---|---|---|---|');
  for (const [variant, value] of Object.entries(caseResult)) {
    if (typeof value !== 'object' || variant === 'timings') continue;
    const statistics = value as VariantResult;
    if (statistics.max !== undefined && statistics.p99 !== undefined) {
      print(
        `| ${variant} | ${formatMetres(statistics.max)} | ${formatMetres(statistics.p99)} | | | |`
      );
    } else {
      print(
        `| ${variant} | ${statistics.absolute ? formatMetres(statistics.absolute.max) : ''} | ${statistics.absolute ? formatMetres(statistics.absolute.p99) : ''} | ${formatMetres(statistics.offset.max)} | ${formatMetres(statistics.offset.p99)} | ${formatMetres(statistics.offsetNear.max)} |`
      );
    }
  }
  print(`math.gl sampled max error ${caseResult['math.gl max error (1 in 1000 sample)']}`);
  print(caseResult.timings);
}
