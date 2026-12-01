// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUCommandGraph, type GPUGraphDataView} from '../../src/gpu-core/gpu-command-graph';
import {
  GPURasterGlobalHistogramMerge,
  GPURasterGlobalInitialize,
  GPURasterGlobalPercentile,
  GPURasterGlobalStatisticsMerge,
  GPURasterHistogram,
  GPURasterOtsuThreshold,
  GPURasterStatistics,
  type GPURasterBufferBand,
  type GPURasterGlobalAccumulator
} from '@luma.gl/graph/gpu-raster';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {expect, it} from 'vitest';

type TiledFixture = {
  id: string;
  width: number;
  height: number;
  values: Float32Array;
  validity: Uint32Array;
  noDataValue: number;
  scale: number;
  offset: number;
};

type AccumulatorBuffers = {
  extent: Buffer;
  count: Buffer;
  sum: Buffer;
  histogram: Buffer;
  overflow: Buffer;
};

type GlobalOutputs = {
  extent: number[];
  count: number;
  sum: number;
  histogram: number[];
  overflow: number;
  percentile: number;
  percentileValidity: number;
  threshold: number;
  referenceExtent: number[];
  referenceCount: number;
  referenceSum: number;
  referenceHistogram: number[];
  referenceThreshold: number;
};

const TILED_FIXTURES: readonly TiledFixture[] = [
  {
    id: 'western-observations',
    width: 3,
    height: 2,
    values: Float32Array.from([-999, -6, 2, 5, Number.NaN, 4]),
    validity: Uint32Array.from([1, 1, 1, 0, 1, 1]),
    noDataValue: -999,
    scale: 0.5,
    offset: 1
  },
  {
    id: 'eastern-observations',
    width: 3,
    height: 2,
    values: Float32Array.from([10, -777, 18, 4, Number.POSITIVE_INFINITY, -2]),
    validity: Uint32Array.from([1, 1, 1, 1, 1, 0]),
    noDataValue: -777,
    scale: 0.25,
    offset: -1
  },
  {
    id: 'fully-obscured-observations',
    width: 3,
    height: 2,
    values: Float32Array.from([-222, Number.NaN, Number.POSITIVE_INFINITY, 6, 8, -222]),
    validity: Uint32Array.from([1, 1, 1, 0, 0, 1]),
    noDataValue: -222,
    scale: 3,
    offset: 10
  }
];

it('GPURaster global replay preserves calibrated monolithic statistics and Otsu under tile reordering', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const forward = await runGlobalAnalysis(device, [0, 1, 2]);
  const reverse = await runGlobalAnalysis(device, [2, 1, 0]);

  expect(forward.extent, 'masked calibrated tile extrema share one domain').toEqual([-2, 3.5]);
  expect(forward.count, 'raw nodata, explicit masks, NaN, and infinity never contribute').toBe(6);
  expect(forward.sum, 'distinct per-tile calibrations apply exactly once').toBe(8);
  expect(forward.overflow, 'ordinary tiled populations do not publish overflow').toBe(0);
  expect(
    forward.histogram,
    'replayed local partials merge only after the complete global extent is known'
  ).toEqual(makeExpectedHistogram([-2, 2, 3, 1.5, 3.5, 0], [-2, 3.5], 8));
  expect(forward.extent, 'global extent matches one GPU raster').toEqual(forward.referenceExtent);
  expect(forward.count, 'global count matches one GPU raster').toBe(forward.referenceCount);
  expect(forward.sum, 'global sum matches one GPU raster').toBe(forward.referenceSum);
  expect(forward.histogram, 'global replay matches monolithic GPU histogram bins exactly').toEqual(
    forward.referenceHistogram
  );
  expect(
    forward.threshold,
    'global Otsu consumes the same stable histogram/domain as monolithic analysis'
  ).toBe(forward.referenceThreshold);
  expect(forward.percentileValidity, 'non-overflowed percentiles remain valid').toBe(1);
  expect(
    Boolean(forward.percentile >= forward.extent[0]! && forward.percentile <= forward.extent[1]!),
    'global percentile remains inside its calibrated GPU domain'
  ).toBe(true);
  expect(
    reverse,
    'reverse traversal, all-invalid tiles, and mixed nodata preserve global outputs'
  ).toEqual(forward);
  void 0;
});

it('GPURaster merge-only re-encoding retains global history and saturates sticky overflow safely', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const buffers = makeAccumulatorBuffers(device, 'persistent-accumulator', 4);
  const initializer = new GPUCommandGraph(device, {id: 'explicit-global-reset'});
  new GPURasterGlobalInitialize({
    id: 'reset-global-accumulator',
    accumulator: importAccumulator(initializer, buffers)
  }).addToGraph(initializer);
  const compiledInitializer = initializer.compile();
  submitGraph(device, compiledInitializer, 'initialize-persistent-accumulator');

  const replay = new GPUCommandGraph(device, {id: 'replay-without-implicit-clear'});
  const ownedBuffers: Buffer[] = [];
  const accumulator = importAccumulator(replay, buffers);
  const source = makeBand(replay, device, ownedBuffers, {
    id: 'replayed-tile',
    width: 3,
    height: 1,
    values: Float32Array.from([2, 2, 2]),
    validity: Uint32Array.from([1, 1, 1]),
    noDataValue: -999,
    scale: 1,
    offset: 0
  });
  new GPURasterGlobalStatisticsMerge({
    id: 'merge-replayed-tile-statistics',
    width: 3,
    height: 1,
    input: source,
    accumulator
  }).addToGraph(replay);
  new GPURasterGlobalHistogramMerge({
    id: 'merge-replayed-tile-histogram',
    width: 3,
    height: 1,
    input: source,
    accumulator
  }).addToGraph(replay);
  const percentile = makeOutputView(
    replay,
    device,
    ownedBuffers,
    'replayed-percentile',
    'float32',
    1
  );
  const percentileValidity = makeOutputView(
    replay,
    device,
    ownedBuffers,
    'replayed-percentile-validity',
    'uint32',
    1
  );
  new GPURasterGlobalPercentile({
    id: 'reject-overflowed-percentile',
    accumulator,
    percentile: 0.5,
    output: percentile,
    outputValidity: percentileValidity
  }).addToGraph(replay);
  const compiledReplay = replay.compile();

  submitGraph(device, compiledReplay, 'first-replay');
  expect((await readUnsigned(buffers.count))[0], 'first replay publishes three samples').toBe(3);
  expect(
    await readUnsigned(buffers.histogram),
    'equal-valued samples occupy the first stable-domain bin'
  ).toEqual([3, 0, 0, 0]);

  submitGraph(device, compiledReplay, 'second-replay');
  expect(
    (await readUnsigned(buffers.count))[0],
    're-encoding a merge-only graph retains previously merged population'
  ).toBe(6);
  expect(
    await readUnsigned(buffers.histogram),
    'only per-tile scratch is cleared; persistent histogram bins remain cumulative'
  ).toEqual([6, 0, 0, 0]);

  buffers.count.write(Uint32Array.from([0xfffffffe]));
  buffers.histogram.write(Uint32Array.from([0xfffffffe, 0, 0, 0]));
  buffers.overflow.write(Uint32Array.from([0]));
  submitGraph(device, compiledReplay, 'overflowing-replay');

  expect(
    (await readUnsigned(buffers.count))[0],
    'global population saturates instead of wrapping beyond uint32'
  ).toBe(0xffffffff);
  expect(
    (await readUnsigned(buffers.histogram))[0],
    'global histogram bins saturate instead of silently wrapping'
  ).toBe(0xffffffff);
  expect(
    (await readUnsigned(buffers.overflow))[0]! & 0b11,
    'count and histogram saturation publish independently sticky overflow bits'
  ).toBe(0b11);
  expect(
    (await readViewUnsigned(percentileValidity, ownedBuffers))[0],
    'overflowed global populations cannot produce a falsely precise percentile'
  ).toBe(0);
  expect(
    Boolean(Number.isNaN((await readViewFloat(percentile, ownedBuffers))[0])),
    'overflowed percentile values publish an explicit invalid floating result'
  ).toBe(true);

  submitGraph(device, compiledInitializer, 'explicit-global-reinitialization');
  expect((await readUnsigned(buffers.count))[0], 'only explicit reset clears totals').toBe(0);
  expect(
    await readUnsigned(buffers.histogram),
    'explicit reset clears all caller-owned global histogram bins'
  ).toEqual([0, 0, 0, 0]);
  expect((await readUnsigned(buffers.overflow))[0], 'explicit reset clears sticky flags').toBe(0);

  compiledReplay.destroy();
  compiledInitializer.destroy();
  for (const buffer of [...Object.values(buffers), ...ownedBuffers]) {
    expect(Boolean(buffer.destroyed), 'compiled graphs never own borrowed persistent storage').toBe(
      false
    );
    buffer.destroy();
  }
  void 0;
});

async function runGlobalAnalysis(device: Device, order: readonly number[]): Promise<GlobalOutputs> {
  const graph = new GPUCommandGraph(device, {id: `global-order-${order.join('-')}`});
  const ownedBuffers: Buffer[] = [];
  const accumulatorBuffers = makeAccumulatorBuffers(device, `global-${order.join('-')}`, 8);
  const accumulator = importAccumulator(graph, accumulatorBuffers);
  new GPURasterGlobalInitialize({id: 'initialize-global-analysis', accumulator}).addToGraph(graph);

  const sources = order.map(index => {
    const fixture = TILED_FIXTURES[index]!;
    return {fixture, band: makeBand(graph, device, ownedBuffers, fixture)};
  });

  for (const {fixture, band} of sources) {
    new GPURasterGlobalStatisticsMerge({
      id: `${fixture.id}-global-statistics`,
      width: fixture.width,
      height: fixture.height,
      input: band,
      accumulator
    }).addToGraph(graph);
  }
  for (const {fixture, band} of sources) {
    new GPURasterGlobalHistogramMerge({
      id: `${fixture.id}-global-histogram`,
      width: fixture.width,
      height: fixture.height,
      input: band,
      accumulator
    }).addToGraph(graph);
  }

  const percentile = makeOutputView(graph, device, ownedBuffers, 'global-percentile', 'float32', 1);
  const percentileValidity = makeOutputView(
    graph,
    device,
    ownedBuffers,
    'global-percentile-validity',
    'uint32',
    1
  );
  new GPURasterGlobalPercentile({
    id: 'global-median',
    accumulator,
    percentile: 0.5,
    output: percentile,
    outputValidity: percentileValidity
  }).addToGraph(graph);

  const threshold = makeOutputView(graph, device, ownedBuffers, 'global-otsu', 'float32', 1);
  new GPURasterOtsuThreshold({
    id: 'global-otsu-selection',
    histogram: accumulator.histogram,
    domain: accumulator.extent,
    output: threshold
  }).addToGraph(graph);

  const reference = makeMonolithicReference(graph, device, ownedBuffers);
  const compiled = graph.compile();
  submitGraph(device, compiled, `submit-global-order-${order.join('-')}`);

  const result: GlobalOutputs = {
    extent: await readFloat(accumulatorBuffers.extent),
    count: (await readUnsigned(accumulatorBuffers.count))[0]!,
    sum: (await readFloat(accumulatorBuffers.sum))[0]!,
    histogram: await readUnsigned(accumulatorBuffers.histogram),
    overflow: (await readUnsigned(accumulatorBuffers.overflow))[0]!,
    percentile: (await readViewFloat(percentile, ownedBuffers))[0]!,
    percentileValidity: (await readViewUnsigned(percentileValidity, ownedBuffers))[0]!,
    threshold: (await readViewFloat(threshold, ownedBuffers))[0]!,
    referenceExtent: await readViewFloat(reference.extent, ownedBuffers),
    referenceCount: (await readViewUnsigned(reference.count, ownedBuffers))[0]!,
    referenceSum: (await readViewFloat(reference.sum, ownedBuffers))[0]!,
    referenceHistogram: await readViewUnsigned(reference.histogram, ownedBuffers),
    referenceThreshold: (await readViewFloat(reference.threshold, ownedBuffers))[0]!
  };

  compiled.destroy();
  for (const buffer of [...Object.values(accumulatorBuffers), ...ownedBuffers]) buffer.destroy();
  return result;
}

function makeMonolithicReference(
  graph: GPUCommandGraph,
  device: Device,
  ownedBuffers: Buffer[]
): {
  extent: GPUGraphDataView<'float32'>;
  count: GPUGraphDataView<'uint32'>;
  sum: GPUGraphDataView<'float32'>;
  histogram: GPUGraphDataView<'uint32'>;
  threshold: GPUGraphDataView<'float32'>;
} {
  const values: number[] = [];
  const validity: number[] = [];
  for (const fixture of TILED_FIXTURES) {
    for (let index = 0; index < fixture.values.length; index++) {
      const sample = fixture.values[index]!;
      const valid =
        fixture.validity[index] !== 0 && sample !== fixture.noDataValue && Number.isFinite(sample);
      values.push(valid ? sample * fixture.scale + fixture.offset : 0);
      validity.push(Number(valid));
    }
  }
  const source = makeBand(graph, device, ownedBuffers, {
    id: 'monolithic-calibrated-reference',
    width: values.length,
    height: 1,
    values: Float32Array.from(values),
    validity: Uint32Array.from(validity),
    noDataValue: -999999,
    scale: 1,
    offset: 0
  });
  const count = makeOutputView(graph, device, ownedBuffers, 'reference-count', 'uint32', 1);
  const sum = makeOutputView(graph, device, ownedBuffers, 'reference-sum', 'float32', 1);
  const mean = makeOutputView(graph, device, ownedBuffers, 'reference-mean', 'float32', 1);
  const extent = makeOutputView(graph, device, ownedBuffers, 'reference-extent', 'float32', 2);
  const histogram = makeOutputView(graph, device, ownedBuffers, 'reference-histogram', 'uint32', 8);
  const threshold = makeOutputView(graph, device, ownedBuffers, 'reference-otsu', 'float32', 1);

  new GPURasterStatistics({
    id: 'monolithic-reference-statistics',
    width: values.length,
    height: 1,
    input: source,
    count,
    sum,
    mean,
    extent
  }).addToGraph(graph);
  new GPURasterHistogram({
    id: 'monolithic-reference-histogram',
    input: source,
    output: histogram,
    domain: extent
  }).addToGraph(graph);
  new GPURasterOtsuThreshold({
    id: 'monolithic-reference-otsu',
    histogram,
    domain: extent,
    output: threshold
  }).addToGraph(graph);

  return {extent, count, sum, histogram, threshold};
}

function makeBand(
  graph: GPUCommandGraph,
  device: Device,
  ownedBuffers: Buffer[],
  fixture: TiledFixture
): GPURasterBufferBand<'float32'> {
  return {
    id: fixture.id,
    format: 'float32',
    storage: {
      kind: 'buffer',
      values: makeInputView(
        graph,
        device,
        ownedBuffers,
        `${fixture.id}-values`,
        'float32',
        fixture.values
      )
    },
    validity: makeInputView(
      graph,
      device,
      ownedBuffers,
      `${fixture.id}-validity`,
      'uint32',
      fixture.validity
    ),
    noDataValue: fixture.noDataValue,
    scale: fixture.scale,
    offset: fixture.offset
  };
}

function makeAccumulatorBuffers(device: Device, id: string, binCount: number): AccumulatorBuffers {
  return {
    extent: makePersistentBuffer(device, `${id}-extent`, 2),
    count: makePersistentBuffer(device, `${id}-count`, 1),
    sum: makePersistentBuffer(device, `${id}-sum`, 1),
    histogram: makePersistentBuffer(device, `${id}-histogram`, binCount),
    overflow: makePersistentBuffer(device, `${id}-overflow`, 1)
  };
}

function makePersistentBuffer(device: Device, id: string, length: number): Buffer {
  return device.createBuffer({
    id,
    byteLength: length * Uint32Array.BYTES_PER_ELEMENT,
    usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
  });
}

function importAccumulator(
  graph: GPUCommandGraph,
  buffers: AccumulatorBuffers
): GPURasterGlobalAccumulator {
  return {
    extent: importBuffer(graph, buffers.extent, 'float32', 2),
    count: importBuffer(graph, buffers.count, 'uint32', 1),
    sum: importBuffer(graph, buffers.sum, 'float32', 1),
    histogram: importBuffer(
      graph,
      buffers.histogram,
      'uint32',
      buffers.histogram.byteLength / Uint32Array.BYTES_PER_ELEMENT
    ),
    overflow: importBuffer(graph, buffers.overflow, 'uint32', 1)
  };
}

function makeInputView<Format extends 'float32' | 'uint32'>(
  graph: GPUCommandGraph,
  device: Device,
  ownedBuffers: Buffer[],
  id: string,
  format: Format,
  data: Float32Array | Uint32Array
): GPUGraphDataView<Format> {
  const buffer = device.createBuffer({id, data, usage: Buffer.STORAGE | Buffer.COPY_DST});
  ownedBuffers.push(buffer);
  return importBuffer(graph, buffer, format, data.length);
}

function makeOutputView<Format extends 'float32' | 'uint32'>(
  graph: GPUCommandGraph,
  device: Device,
  ownedBuffers: Buffer[],
  id: string,
  format: Format,
  length: number
): GPUGraphDataView<Format> {
  const buffer = makePersistentBuffer(device, id, length);
  ownedBuffers.push(buffer);
  return importBuffer(graph, buffer, format, length);
}

function importBuffer<Format extends 'float32' | 'uint32'>(
  graph: GPUCommandGraph,
  buffer: Buffer,
  format: Format,
  length: number
): GPUGraphDataView<Format> {
  const handle = graph.importBuffer(
    {id: buffer.id, byteLength: buffer.byteLength, usage: buffer.usage},
    buffer
  );
  return graph.createDataView(handle, {format, length});
}

async function readUnsigned(buffer: Buffer): Promise<number[]> {
  const bytes = await buffer.readAsync();
  return Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
}

async function readFloat(buffer: Buffer): Promise<number[]> {
  const bytes = await buffer.readAsync();
  return Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
}

async function readViewUnsigned(
  view: GPUGraphDataView<'uint32'>,
  buffers: readonly Buffer[]
): Promise<number[]> {
  const buffer = buffers.find(candidate => candidate.id === view.buffer.id);
  if (!buffer) throw new Error(`Missing caller-owned global count ${view.buffer.id}`);
  return await readUnsigned(buffer);
}

async function readViewFloat(
  view: GPUGraphDataView<'float32'>,
  buffers: readonly Buffer[]
): Promise<number[]> {
  const buffer = buffers.find(candidate => candidate.id === view.buffer.id);
  if (!buffer) throw new Error(`Missing caller-owned global value ${view.buffer.id}`);
  return await readFloat(buffer);
}

function submitGraph(
  device: Device,
  graph: ReturnType<GPUCommandGraph['compile']>,
  id: string
): void {
  const encoder = device.createCommandEncoder({id});
  graph.encode(encoder, {parameters: undefined});
  device.submit(encoder.finish());
}

function makeExpectedHistogram(
  values: readonly number[],
  domain: readonly [number, number],
  binCount: number
): number[] {
  const bins = Array.from({length: binCount}, () => 0);
  for (const value of values) {
    const index =
      domain[0] === domain[1]
        ? 0
        : Math.min(
            Math.floor(((value - domain[0]) / (domain[1] - domain[0])) * binCount),
            binCount - 1
          );
    bins[index] = bins[index]! + 1;
  }
  return bins;
}
