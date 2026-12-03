// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it, vi} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {
  compileProjectionProgram,
  gpuProjectTable,
  type GPUProjectTableResult
} from '@luma.gl/graph/gpu-project';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  makeSourceBatches,
  makeTableTransform,
  uploadSourceTable
} from './projection-table-fixtures';

it('contributes projected columns to a downstream pass in one submission', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const roundedLongitude = 7 + 2 ** -22;
  const roundedLatitude = 8 + 3 * 2 ** -22;
  const batches = [
    {positions: Float64Array.of(3, 4, 5, 6), inputValidity: Uint32Array.of(1, 0)},
    {positions: new Float64Array(0)},
    {positions: Float64Array.of(roundedLongitude, roundedLatitude)}
  ];
  using source = uploadSourceTable(device, batches);
  const sourceBuffer = source.batches[0].gpuData['coordinates'].buffer;
  using graph = new GPUCommandGraph(device);
  const readback = device.createBuffer({byteLength: 36, usage: Buffer.MAP_READ | Buffer.COPY_DST});
  const submit = vi.spyOn(device, 'submit');
  try {
    const projection = compileProjectionProgram(
      {operations: [], precision: 'local-f32', arithmetic: 'float32'},
      {inputFormat: 'uint32x4'}
    );
    expect(
      graph.add(gpuProjectTable, {
        id: 'projected',
        table: source,
        positions: 'coordinates',
        inputValidity: 'selected',
        projection
      })
    ).toBe(graph);
    const projected = graph.getContribution<GPUProjectTableResult>('projected');
    expect(projected.positions.data.map(view => view.length)).toEqual([2, 0, 1]);
    expect(projected.validity.data.map(view => view.length)).toEqual([2, 0, 1]);
    expect(projected.table.batches.map(batch => batch.numRows)).toEqual([2, 0, 1]);
    const outputBuffers = projected.table.batches.flatMap(batch =>
      Object.values(batch.gpuData).map(data => data.buffer)
    );
    const destination = graph.importBuffer(
      {id: 'readback', byteLength: readback.byteLength, usage: readback.usage},
      readback
    );
    const copies = [
      ...projected.positions.data.map(view => ({view, rowBytes: 8})),
      ...projected.validity.data.map(view => ({view, rowBytes: 4}))
    ].filter(({view}) => view.length);
    graph.addCopyPass({
      id: 'consume-projected-rows',
      resources: [
        ...copies.map(({view}) => ({buffer: view, usage: 'copy-source' as const})),
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) => {
          let destinationOffset = 0;
          for (const {view, rowBytes} of copies) {
            const size = view.length * rowBytes;
            commandEncoder.copyBufferToBuffer({
              sourceBuffer: getBuffer(view),
              sourceOffset: view.byteOffset,
              destinationBuffer: getBuffer(destination),
              destinationOffset,
              size
            });
            destinationOffset += size;
          }
        }
      })
    });
    using compiled = graph.compile();
    const encoder = device.createCommandEncoder();
    try {
      compiled.encode(encoder, {parameters: undefined});
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      expect(submit).toHaveBeenCalledOnce();
    } finally {
      encoder.destroy();
    }
    const bytes = await readback.readAsync();
    expect(Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, 6))).toEqual([
      3,
      4,
      0,
      0,
      Math.fround(roundedLongitude),
      Math.fround(roundedLatitude)
    ]);
    expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset + 24, 3))).toEqual([1, 0, 1]);
    compiled.destroy();
    expect(outputBuffers.every(buffer => buffer.destroyed)).toBe(true);
    expect(sourceBuffer.destroyed).toBe(false);
  } finally {
    submit.mockRestore();
    readback.destroy();
  }
});

for (const precision of ['double-single', 'local-f32'] as const) {
  it(`projects a preserved UTM table with explicit ${precision} output and caller submission`, async context => {
    const device = await getWebGPUTestDevice();
    if (!device) return context.skip();
    // Raw binary64/double-single arithmetic is qualified on hardware separately from software CI.
    if (device.info.gpu === 'software' || device.info.gpuType === 'cpu' || device.info.fallback)
      return context.skip();
    const transform = makeTableTransform(precision);
    const batches = makeSourceBatches();
    const expected = [...transform.projectBatches(batches)];
    const source = uploadSourceTable(device, batches);
    const graph = new GPUCommandGraph(device);
    let compiled: ReturnType<GPUCommandGraph['compile']> | undefined;
    const submit = vi.spyOn(device, 'submit');
    const result = transform.createGPUProjectionTable(device, {
      id: `utm-${precision}`,
      table: source,
      positions: 'coordinates',
      inputValidity: 'selected'
    });
    try {
      const readbacks = source.batches.map(batch =>
        vi.spyOn(
          batch.gpuData.coordinates.buffer instanceof Buffer
            ? batch.gpuData.coordinates.buffer
            : batch.gpuData.coordinates.buffer.buffer,
          'readAsync'
        )
      );
      result.addToGraph(graph);
      compiled = graph.compile();
      expect(submit).not.toHaveBeenCalled();
      for (const readback of readbacks) {
        expect(readback).not.toHaveBeenCalled();
        readback.mockRestore();
      }
      submit.mockRestore();
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {parameters: undefined});
      device.submit(encoder.finish());
      const decoded: number[][] = [];
      for (const [index, batch] of result.table.batches.entries()) {
        expect(batch.sourceInfo).toEqual(batches[index].sourceInfo);
        expect(batch.schema.metadata).toEqual(batches[index].metadata);
        if (!batch.numRows) {
          decoded.push([]);
          continue;
        }
        const data = batch.gpuData.positions;
        const buffer = data.buffer instanceof Buffer ? data.buffer : data.buffer.buffer;
        const validityData = batch.gpuData.validity;
        const validityBuffer =
          validityData.buffer instanceof Buffer ? validityData.buffer : validityData.buffer.buffer;
        const values = new Float32Array(
          (await buffer.readAsync(0, batch.numRows * data.byteStride)).buffer
        );
        const validity = new Uint32Array(
          (await validityBuffer.readAsync(0, batch.numRows * 4)).buffer
        );
        expect(validity).toEqual(expected[index].validity);
        const coordinates: number[] = [];
        for (let row = 0; row < batch.numRows; row++) {
          const width = precision === 'double-single' ? 4 : 2;
          if (!validity[row]) {
            expect(Array.from(values.subarray(row * width, (row + 1) * width))).toEqual(
              new Array(width).fill(0)
            );
            coordinates.push(0, 0);
            continue;
          }
          const first =
            precision === 'double-single'
              ? values[row * 4] + values[row * 4 + 1]
              : values[row * 2] + transform.prepared.compiled.destinationOrigin[0];
          const second =
            precision === 'double-single'
              ? values[row * 4 + 2] + values[row * 4 + 3]
              : values[row * 2 + 1] + transform.prepared.compiled.destinationOrigin[1];
          coordinates.push(first, second);
          expect(
            Math.hypot(
              first - expected[index].positions[row * 2],
              second - expected[index].positions[row * 2 + 1]
            )
          ).toBeLessThan(precision === 'double-single' ? 0.0002 : 0.01);
        }
        decoded.push(coordinates);
      }
      if (precision === 'double-single') {
        expect(Math.abs(decoded[0][0] - decoded[0][2])).toBeGreaterThan(0.0005);
      }
      // Sources remain borrowed and unchanged after execution and result disposal.
      const sourceBuffer = source.batches[0].gpuData.coordinates.buffer;
      result.destroy();
      expect(sourceBuffer.destroyed).toBe(false);
      const raw = sourceBuffer instanceof Buffer ? sourceBuffer : sourceBuffer.buffer;
      expect(
        new Float64Array((await raw.readAsync(256, batches[0].positions.byteLength)).buffer)
      ).toEqual(batches[0].positions);
    } finally {
      submit.mockRestore();
      compiled?.destroy();
      result.destroy();
      source.destroy();
    }
  });
}
