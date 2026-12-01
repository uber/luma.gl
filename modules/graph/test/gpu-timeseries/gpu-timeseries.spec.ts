// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {expect, test} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {gpuExpression} from '../../src/gpu-core/gpu-expression-operation';
import {
  gpuTimeSeriesEnvelope,
  type GPUTimeSeriesEnvelopeResult
} from '@luma.gl/graph/gpu-timeseries';
import {calculateEnvelope, createFixture} from './test-utils';

const scenarios = [
  {
    name: 'spikes, ties, missing and chunk boundaries',
    chunks: [[3, -4, 9], [], [9, NaN, 2, Infinity], [0, -4, 8]],
    bins: 3
  },
  {name: 'more bins than samples', chunks: [[2], [8]], bins: 7},
  {name: 'empty source', chunks: [[], []], bins: 4},
  {name: 'all invalid', chunks: [[NaN, Infinity, -Infinity]], bins: 2},
  {name: 'masked source', chunks: [[4, 8], [], [2, 7]], masks: [[1, 0], [], [0, 1]], bins: 2},
  {
    name: 'parallel workgroup reduction',
    chunks: [Array.from({length: 2001}, (_, index) => ((index * 13) % 111) - 50)],
    bins: 5
  }
];
for (const scenario of scenarios) {
  test(`gpuTimeSeriesEnvelope command contribution: ${scenario.name}`, async context => {
    const device = await getWebGPUTestDevice();
    if (!device) {
      context.skip();
      return;
    }
    const fixture = createFixture(device, scenario.chunks, scenario.bins, scenario.masks);
    const graph = new GPUCommandGraph(device);
    const destination = graph.importGPUVector('summary-destination', fixture.output.vector).data[0];
    const values = graph.importGPUVector('values', fixture.series.values);
    const validity =
      fixture.series.validity && graph.importGPUVector('validity', fixture.series.validity);
    graph.add(gpuTimeSeriesEnvelope, {
      id: 'summary',
      values,
      validity,
      range: graph.importGPUVector('range', fixture.range.vector).data[0],
      bins: scenario.bins,
      sourceIds: graph.importGPUVector('ids', fixture.sourceIds.vector).data[0],
      counts: graph.importGPUVector('counts', fixture.counts.vector).data[0]
    });
    const {output} = graph.getContribution<GPUTimeSeriesEnvelopeResult>('summary');
    graph.addCopyPass({
      id: 'consume-summary',
      resources: [
        {buffer: output, usage: 'copy-source'},
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) =>
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(output),
            sourceOffset: output.byteOffset,
            destinationBuffer: getBuffer(destination),
            destinationOffset: destination.byteOffset,
            size: scenario.bins * 16
          })
      })
    });
    const compiled = graph.compile();
    try {
      for (const [first, last] of [
        [0, fixture.series.length],
        [1, 4],
        [99999, 999999],
        [4, 1],
        [0, fixture.series.length]
      ]) {
        fixture.range.buffer.write(new Uint32Array([first, last]), 4);
        const encoder = device.createCommandEncoder();
        compiled.encode(encoder, {parameters: undefined});
        device.submit(encoder.finish());
        const expected = calculateEnvelope(
          scenario.chunks.flat(),
          scenario.bins,
          first,
          last,
          scenario.masks?.flat()
        );
        const [output, sourceIds, counts] = await Promise.all([
          fixture.output.buffer.readAsync(4, scenario.bins * 16),
          fixture.sourceIds.buffer.readAsync(4, scenario.bins * 16),
          fixture.counts.buffer.readAsync(4, scenario.bins * 8)
        ]);
        expect(
          Array.from(new Float32Array(output.buffer, output.byteOffset, output.byteLength / 4))
        ).toEqual(expected.output);
        expect(
          Array.from(
            new Uint32Array(sourceIds.buffer, sourceIds.byteOffset, sourceIds.byteLength / 4)
          )
        ).toEqual(expected.sourceIds);
        expect(
          Array.from(new Uint32Array(counts.buffer, counts.byteOffset, counts.byteLength / 4))
        ).toEqual(expected.counts);
      }
      compiled.destroy();
      expect(fixture.buffers.every(buffer => !buffer.destroyed)).toBe(true);
    } finally {
      compiled.destroy();
      fixture.destroy();
    }
  });
}

test('named time-series envelope feeds a downstream span expression and retains source IDs', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const chunks = [[2, 5], [], [1, 8]];
  const flags = [[1, 0], [], [1, 1]];
  const bins = 2;
  const fixture = createFixture(device, chunks, bins, flags);
  const graph = new GPUGraph();
  graph.addInput('samples', {type: 'vector', format: 'float32'});
  graph.addInput('valid', {type: 'vector', format: 'uint32'});
  graph.addInput('window', {type: 'vector', format: 'uint32x2'});
  graph
    .add(gpuTimeSeriesEnvelope, {
      values: 'samples',
      validity: 'valid',
      range: 'window',
      bins,
      output: 'envelope',
      sourceIds: 'sampleIds',
      counts: 'coverage'
    })
    .add(gpuExpression, {output: 'span', expression: 'envelope.y - envelope.x'});
  const compiled = graph.compile(device, {
    outputs: {
      span: {type: 'vector', format: 'float32'},
      sampleIds: {type: 'vector', format: 'uint32x4'},
      coverage: {type: 'vector', format: 'uint32x2'}
    }
  });
  try {
    fixture.range.buffer.write(Uint32Array.of(0, 4), 4);
    const outputs = await compiled.run({
      inputs: {
        samples: fixture.series.values,
        valid: fixture.series.validity!,
        window: fixture.range.vector
      }
    });
    try {
      expect(Object.keys(outputs)).toEqual(['span', 'sampleIds', 'coverage']);
      const read = async (buffer: Buffer | {buffer: Buffer}) =>
        (buffer instanceof Buffer ? buffer : buffer.buffer).readAsync();
      const [span, ids, counts] = await Promise.all([
        read(outputs.span.data[0].buffer),
        read(outputs.sampleIds.data[0].buffer),
        read(outputs.coverage.data[0].buffer)
      ]);
      const expected = calculateEnvelope(chunks.flat(), bins, 0, 4, flags.flat());
      expect(Array.from(new Float32Array(span.buffer, span.byteOffset, bins))).toEqual([0, 7]);
      expect(Array.from(new Uint32Array(ids.buffer, ids.byteOffset, bins * 4))).toEqual(
        expected.sourceIds
      );
      expect(Array.from(new Uint32Array(counts.buffer, counts.byteOffset, bins * 2))).toEqual(
        expected.counts
      );
    } finally {
      for (const vector of Object.values(outputs)) vector.destroy();
    }
  } finally {
    compiled.destroy();
    fixture.destroy();
  }
});
