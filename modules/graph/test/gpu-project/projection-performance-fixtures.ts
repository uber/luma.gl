// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {projectionEngine} from '@math.gl/geospatial/projection';
import {planCRSProjection} from '@luma.gl/graph/gpu-project-crs';
import {createCRSProjectionCPUBenchmarks} from '@luma.gl/graph/gpu-project/benchmarks';
import type {ProjectionBounds, ProjectionCoordinates} from '@luma.gl/graph/gpu-project';
import type {ProjectionProgramBenchmarkOptions} from '@luma.gl/graph/gpu-project/benchmarks';
import {
  geographicCRS,
  makeTransverseMercatorCRS,
  makeConicCRS,
  getConicOracleDefinition
} from './projection-crs-fixtures';

export const performanceFixtures = [
  {
    id: 'utm-local',
    bounds: [-122.5, 37.7, -122.3, 37.9],
    definition: makeTransverseMercatorCRS(10),
    serialized: '+proj=utm +zone=10 +datum=WGS84'
  },
  {
    id: 'utm-regional',
    bounds: [-123, 37.3, -122, 38.3],
    definition: makeTransverseMercatorCRS(10),
    serialized: '+proj=utm +zone=10 +datum=WGS84'
  },
  {
    id: 'albers-regional',
    bounds: [-72, 41.3, -71, 42.3],
    definition: makeConicCRS('albers'),
    serialized: getConicOracleDefinition('albers')
  }
] satisfies {
  id: string;
  bounds: ProjectionBounds;
  definition: ReturnType<typeof makeTransverseMercatorCRS> | ReturnType<typeof makeConicCRS>;
  serialized: string;
}[];

/** Strict opt-in controls: never silently run an empty or malformed measurement matrix. */
export function parsePerformanceSweep(value: string | undefined, defaults: number[]): number[] {
  if (value === undefined) return defaults;
  const values = value.split(',').map(Number);
  if (
    !values.length ||
    values.some(number => !Number.isSafeInteger(number) || number < 1) ||
    new Set(values).size !== values.length
  )
    throw new Error('expected unique positive integer sweep values');
  return values;
}

export function makePerformanceCoordinates(
  bounds: ProjectionBounds,
  rowCount: number
): ProjectionCoordinates[] {
  const [minimumX, minimumY, maximumX, maximumY] = bounds;
  const middleX = (minimumX + maximumX) / 2;
  const middleY = (minimumY + maximumY) / 2;
  return [
    ...Array.from(
      {length: rowCount},
      (_value, index): ProjectionCoordinates => [
        minimumX + (maximumX - minimumX) * ((index + 0.5) / rowCount),
        minimumY + (maximumY - minimumY) * (((index + 1) * 0.6180339887498949) % 1)
      ]
    ),
    // Probe outer boundaries and the first subdivision seams as well as ordinary rows.
    [minimumX, minimumY],
    [minimumX, maximumY],
    [maximumX, minimumY],
    [maximumX, maximumY],
    [middleX, minimumY],
    [middleX, maximumY],
    [minimumX, middleY],
    [maximumX, middleY],
    [middleX, middleY],
    [maximumX + 1, middleY],
    [NaN, 0]
  ];
}

/** Flat allocation keeps million-row table sweeps from creating millions of temporary arrays. */
export function makePerformancePositions(bounds: ProjectionBounds, rowCount: number): Float64Array {
  const [minimumX, minimumY, maximumX, maximumY] = bounds;
  const probes = makePerformanceCoordinates(bounds, 0);
  const positions = new Float64Array((rowCount + probes.length) * 2);
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
    positions[rowIndex * 2] = minimumX + (maximumX - minimumX) * ((rowIndex + 0.5) / rowCount);
    positions[rowIndex * 2 + 1] =
      minimumY + (maximumY - minimumY) * (((rowIndex + 1) * 0.6180339887498949) % 1);
  }
  positions.set(probes.flat(), rowCount * 2);
  return positions;
}

export function makePerformanceOptions(
  fixture: (typeof performanceFixtures)[number],
  rowCount: number,
  consumerCount: number
): ProjectionProgramBenchmarkOptions {
  const preparationStart = performance.now();
  const provider = projectionEngine.createProjection({from: 'EPSG:4326', to: fixture.serialized});
  const cpuProviderPreparationTimeMilliseconds = performance.now() - preparationStart;
  const bounds = fixture.bounds;
  const isValid = (position: ProjectionCoordinates) =>
    position.every(Number.isFinite) &&
    position[0] >= bounds[0] &&
    position[1] >= bounds[1] &&
    position[0] <= bounds[2] &&
    position[1] <= bounds[3];
  const providerLabel = '@math.gl/geospatial/projection 5.0.3 TypeScript';
  return {
    coordinates: makePerformanceCoordinates(bounds, rowCount),
    consumerCount,
    oracleLabel: providerLabel,
    cpuProviderPreparationTimeMilliseconds,
    cpuVariants: createCRSProjectionCPUBenchmarks({
      projection: provider,
      provider: providerLabel,
      isValid
    }),
    oracle: position => {
      const valid = isValid(position);
      if (!valid) return {position: [0, 0], valid: false};
      const projected = provider.project([...position]);
      return {position: [projected[0], projected[1]], valid: true};
    },
    variants: ([2, 3] as const).map(degree => ({
      id: `adaptive-degree-${degree}`,
      maximumError: 0.001,
      createProgram: () => {
        const result = planCRSProjection({
          from: geographicCRS,
          to: fixture.definition,
          bounds,
          degree,
          tolerance: 0.0005,
          precision: 'double-single'
        });
        if (result.status !== 'ready') throw new Error(JSON.stringify(result.reasons));
        return result.program;
      }
    }))
  };
}
