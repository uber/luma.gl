// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {getViewElementOffset} from '../../src/gpu-core/graph-data-view-utils';
import {addRasterDispatch} from '../../src/gpu-raster/raster-dispatch';
import {expect, test} from 'vitest';

test('a GPU-written raster dispatch record selects an offset tile and can suppress the next encoding', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  using graph = new GPUCommandGraph(device);
  const buffers: Buffer[] = [];
  const makeView = (id: string, words: number[], byteOffset: number, length: number, usage = 0) => {
    const buffer = device.createBuffer({
      id,
      data: new Uint32Array(words),
      usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST | usage
    });
    buffers.push(buffer);
    const handle = graph.importBuffer(
      {id, byteLength: buffer.byteLength, usage: buffer.usage},
      buffer
    );
    return {buffer, view: graph.createDataView(handle, {format: 'uint32', length, byteOffset})};
  };
  try {
    const count = makeView('count', [2], 0, 1);
    // An unused first record requests zero work. Reading from the buffer start would skip the tile.
    const record = makeView('records', [0, 1, 1, 0, 0, 0], 12, 3, Buffer.INDIRECT);
    const pixels = makeView('tile', Array(68).fill(9), 260, 2);
    addRasterDispatch(
      graph,
      'prepare',
      [
        {name: 'count', view: count.view, usage: 'storage-read'},
        {name: 'record', view: record.view, usage: 'storage-write'}
      ],
      locations => `
      @group(0) @binding(${locations.get('count')}) var<storage,read> count: array<u32>;
      @group(0) @binding(${locations.get('record')}) var<storage,read_write> record: array<u32>;
      @compute @workgroup_size(1) fn main() {
        let offset = ${getViewElementOffset(record.view)}u;
        record[offset] = count[0]; record[offset + 1u] = 1u; record[offset + 2u] = 1u;
      }
    `,
      [1, 1]
    );
    addRasterDispatch(
      graph,
      'tile-pass',
      [{name: 'pixels', view: pixels.view, usage: 'storage-read-write'}],
      locations => `
      @group(0) @binding(${locations.get('pixels')}) var<storage,read_write> pixels: array<u32>;
      @compute @workgroup_size(1) fn main(@builtin(global_invocation_id) invocation: vec3u) {
        pixels[${getViewElementOffset(pixels.view)}u + invocation.x] += 1u;
      }
    `,
      record.view
    );
    using compiled = graph.compile();
    expect(compiled.preflight.nodes[0]).toMatchObject({
      id: 'prepare',
      commandCount: 1,
      maximumWorkgroupCount: 1
    });
    expect(compiled.preflight.nodes[1]).toMatchObject({
      id: 'tile-pass',
      commandCount: 1,
      resources: [
        {id: 'tile', byteOffset: 260, usage: 'storage-read-write'},
        {id: 'records', usage: 'indirect'}
      ]
    });
    for (const workgroups of [2, 0, 1]) {
      count.buffer.write(new Uint32Array([workgroups]));
      const encoder = device.createCommandEncoder();
      try {
        compiled.encode(encoder, {parameters: undefined});
        device.submit(encoder.finish());
      } finally {
        encoder.destroy();
      }
      const bytes = await pixels.buffer.readAsync(256, 16);
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 4))).toEqual([
        9,
        workgroups === 1 ? 11 : 10,
        10,
        9
      ]);
    }
  } finally {
    for (const buffer of buffers) buffer.destroy();
  }
});
