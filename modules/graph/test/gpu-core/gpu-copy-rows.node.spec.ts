// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core';
import {NullDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import {expect, test, vi} from 'vitest';

test.each([
  {length: 2, sourceStride: 4, destinationStride: 4, copies: 1, result: [0, 2, 3, 0, 0]},
  {length: 2, sourceStride: 8, destinationStride: 8, copies: 2, result: [0, 2, 0, 4, 0]},
  {length: 2, sourceStride: 4, destinationStride: 8, copies: 2, result: [0, 2, 0, 3, 0]},
  {length: 0, sourceStride: 4, destinationStride: 4, copies: 0, result: [0, 0, 0, 0, 0]}
])('copyRows records $copies copies for $length rows at strides $sourceStride/$destinationStride', async ({
  length,
  sourceStride,
  destinationStride,
  copies,
  result
}) => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  const graph = new GPUCommandGraph(device);
  const sourceBuffer = device.createBuffer({
    data: new Uint32Array([1, 2, 3, 4, 5]),
    usage: Buffer.COPY_SRC
  });
  const destinationBuffer = device.createBuffer({data: new Uint32Array(5), usage: Buffer.COPY_DST});
  const encoder = device.createCommandEncoder();
  try {
    const source = graph.createDataView(
      graph.importBuffer({id: 'input', byteLength: 20, usage: Buffer.COPY_SRC}, sourceBuffer),
      {format: 'uint32', length, byteOffset: 4, byteStride: sourceStride}
    );
    const destination = graph.createDataView(
      graph.importBuffer({id: 'output', byteLength: 20, usage: Buffer.COPY_DST}, destinationBuffer),
      {format: 'uint32', length, byteOffset: 4, byteStride: destinationStride}
    );
    graph.add({type: 'copy', id: 'copy', command: {op: 'copyRows', source, destination}});
    const compiled = graph.compile();
    try {
      expect(compiled.preflight.nodes[0]).toMatchObject({
        type: 'copy',
        commandCount: copies,
        readByteLength: 4 * length,
        writeByteLength: 4 * length,
        resources: [
          {id: 'input', usage: 'copy-source'},
          {id: 'output', usage: 'copy-destination'}
        ]
      });
      const record = vi.spyOn(encoder, 'copyBufferToBuffer');
      compiled.encode(encoder, {parameters: undefined});
      expect(record).toHaveBeenCalledTimes(copies);
      const bytes = await destinationBuffer.readAsync();
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 5))).toEqual(result);
    } finally {
      compiled.destroy();
    }
  } finally {
    encoder.destroy();
    graph.destroy();
    sourceBuffer.destroy();
    destinationBuffer.destroy();
    device.destroy();
  }
});

test('copyRows rejects incompatible views and participates in inferred copy hazards', () => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  const graph = new GPUCommandGraph(device);
  try {
    const usage = Buffer.COPY_SRC | Buffer.COPY_DST;
    const input = graph.importBuffer({id: 'input', byteLength: 16, usage});
    const scratch = graph.createTransientBuffer({id: 'scratch', byteLength: 16, usage});
    const output = graph.importBuffer({id: 'output', byteLength: 16, usage});
    const rows = {format: 'uint32', length: 2} as const;
    const source = graph.createDataView(input, rows);
    const middle = graph.createDataView(scratch, rows);
    const destination = graph.createDataView(output, rows);
    for (const invalid of [
      source,
      graph.createDataView(output, {...rows, length: 1}),
      graph.createDataView(output, {...rows, byteOffset: 2})
    ]) {
      expect(() =>
        graph.add({
          type: 'copy',
          id: 'invalid',
          command: {op: 'copyRows', source, destination: invalid}
        })
      ).toThrow();
    }
    // Reading scratch depends on its writer. Requiring the opposite order creates a cycle.
    graph.add({
      type: 'copy',
      id: 'write',
      dependsOn: ['read'],
      command: {op: 'copyRows', source, destination: middle}
    });
    graph.add({type: 'copy', id: 'read', command: {op: 'copyRows', source: middle, destination}});
    expect(() => graph.compile()).toThrow(/cycle/);
  } finally {
    graph.destroy();
    device.destroy();
  }
});
