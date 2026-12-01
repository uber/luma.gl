// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/* eslint-disable no-continue */

import {expect, it, vi} from 'vitest';
import {getTestDevices, getWebGPUTestDevice, getWebGLTestDevice} from '@luma.gl/core/test-utils';

import {TypedArray} from '@math.gl/core/types';
import {Buffer, Device} from '@luma.gl/core/api';
import {webgl2Adapter} from '@luma.gl/core/webgl';
import {GL} from '@luma.gl/core/webgl-constants';

const DEVICE_TYPES = ['webgpu', 'webgl', 'null'] as const;

function getMemoryStats(device: Device): {
  gpuMemory: number;
  bufferMemory: number;
  externalBufferMemory: number;
} {
  const stats = device.statsManager.getStats('GPU Time and Memory');
  return {
    gpuMemory: stats.get('GPU Memory').count,
    bufferMemory: stats.get('Buffer Memory').count,
    externalBufferMemory: stats.get('External Buffer Memory').count
  };
}

function getResourceStats(device: Device): {
  resourcesCreated: number;
  resourcesActive: number;
  buffersCreated: number;
  buffersActive: number;
} {
  const stats = device.statsManager.getStats('GPU Resource Counts');
  return {
    resourcesCreated: stats.get('Resources Created').count,
    resourcesActive: stats.get('Resources Active').count,
    buffersCreated: stats.get('Buffers Created').count,
    buffersActive: stats.get('Buffers Active').count
  };
}

function getStatNames(device: Device, statsName: string): string[] {
  return Object.keys(device.statsManager.getStats(statsName).stats);
}
function getLegacyResourceStats(device: Device) {
  return {
    resourcesCreated: device.statsManager.getStats('Resource Counts').get('Resources Created')
      .count,
    resourcesActive: device.statsManager.getStats('Resource Counts').get('Resources Active').count,
    buffersCreated: device.statsManager.getStats('Resource Counts').get('Buffers Created').count,
    buffersActive: device.statsManager.getStats('Resource Counts').get('Buffers Active').count
  };
}

it('Buffer#constructor/delete', async () => {
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    const buffer = device.createBuffer({usage: Buffer.VERTEX});
    // @ts-ignore handle
    expect(Boolean(buffer.handle), `${device.type} Buffer construction successful`).toBe(true);

    buffer.destroy();
    // @ts-ignore handle
    expect(Boolean(!buffer.handle), `${device.type} Buffer.destroy() successful`).toBe(true);

    buffer.destroy();
    // @ts-ignore handle
    expect(Boolean(!buffer.handle), `${device.type} repeated Buffer.destroy() successful`).toBe(
      true
    );
  }
  void 0;
});

it('Buffer#constructor offset and size', async () => {
  const data = new Float32Array([1, 2, 3]);

  for (const device of await getTestDevices(DEVICE_TYPES)) {
    let buffer = device.createBuffer({
      data,
      byteOffset: 8,
      usage: Buffer.COPY_SRC | Buffer.COPY_DST
    });
    let expectedData = new Float32Array([0, 0, 1, 2, 3]);
    expect(buffer.byteLength, `${device.type} Buffer byteLength set properly`).toBe(
      expectedData.byteLength
    );

    let receivedData = await buffer.readAsync();
    expect(
      new Float32Array(receivedData.buffer),
      `${device.type} Buffer constructor offsets data`
    ).toEqual(expectedData);
    buffer.destroy();

    buffer = device.createBuffer({
      data,
      byteLength: data.byteLength + 12,
      usage: Buffer.COPY_SRC | Buffer.COPY_DST
    });
    expectedData = new Float32Array([1, 2, 3, 0, 0, 0]);
    expect(buffer.byteLength, `${device.type} Buffer byteLength set properly`).toBe(
      expectedData.byteLength
    );

    receivedData = await buffer.readAsync();
    expect(
      new Float32Array(receivedData.buffer),
      `${device.type} Buffer constructor sets buffer data`
    ).toEqual(expectedData);
    buffer.destroy();

    buffer = device.createBuffer({
      data,
      byteOffset: 8,
      byteLength: data.byteLength + 12,
      usage: Buffer.COPY_SRC | Buffer.COPY_DST
    });
    expectedData = new Float32Array([0, 0, 1, 2, 3, 0]);
    expect(buffer.byteLength, `${device.type} Buffer byteLength set properly`).toBe(
      expectedData.byteLength
    );

    receivedData = await buffer.readAsync();
    expect(
      new Float32Array(receivedData.buffer),
      `${device.type} Buffer constructor sets buffer byteLength and offsets data`
    ).toEqual(expectedData);
    buffer.destroy();

    buffer = device.createBuffer({
      data: data.buffer,
      byteOffset: 4,
      usage: Buffer.COPY_SRC | Buffer.COPY_DST
    });
    expectedData = new Float32Array([0, 1, 2, 3]);
    receivedData = await buffer.readAsync();
    expect(
      new Float32Array(receivedData.buffer),
      `${device.type} Buffer constructor offsets ArrayBuffer data`
    ).toEqual(expectedData);
    buffer.destroy();
  }
  void 0;
});

it('Buffer#write', async () => {
  const expectedData = new Float32Array([1, 2, 3]);
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    const buffer = device.createBuffer({
      usage: Buffer.VERTEX | Buffer.COPY_DST | Buffer.COPY_SRC,
      byteLength: 12
    });
    buffer.write(expectedData);
    const receivedData = await buffer.readAsync();
    expect(
      new Float32Array(receivedData.buffer),
      `${device.type} Buffer.write(ARRAY_BUFFER) stores correct bytes`
    ).toEqual(expectedData);
    buffer.destroy();
  }
  void 0;
});

it('Buffer tracks GPU memory stats', async () => {
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    const beforeStats = getMemoryStats(device);
    const buffer = device.createBuffer({byteLength: 6, usage: Buffer.VERTEX});
    const expectedAllocation = device.type === 'webgpu' ? 8 : 6;
    const afterCreateStats = getMemoryStats(device);

    expect(
      afterCreateStats.gpuMemory - beforeStats.gpuMemory,
      `${device.type} Buffer updates total GPU Memory`
    ).toBe(expectedAllocation);
    expect(
      afterCreateStats.bufferMemory - beforeStats.bufferMemory,
      `${device.type} Buffer updates Buffer Memory`
    ).toBe(expectedAllocation);

    buffer.destroy();

    const afterDestroyStats = getMemoryStats(device);
    expect(
      afterDestroyStats.gpuMemory,
      `${device.type} Buffer destroy restores total GPU Memory`
    ).toBe(beforeStats.gpuMemory);
    expect(
      afterDestroyStats.bufferMemory,
      `${device.type} Buffer destroy restores Buffer Memory`
    ).toBe(beforeStats.bufferMemory);
  }

  void 0;
});

it('Handle-backed Buffer tracks external memory stats', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }
  const beforeStats = getMemoryStats(device);
  const handle = device.handle.createBuffer({
    size: 12,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
  });

  const buffer = device.createBuffer({
    handle,
    byteLength: 12,
    usage: Buffer.VERTEX | Buffer.COPY_DST
  });
  const afterCreateStats = getMemoryStats(device);

  expect(
    afterCreateStats.gpuMemory - beforeStats.gpuMemory,
    'webgpu handle-backed Buffer updates total GPU Memory'
  ).toBe(12);
  expect(
    afterCreateStats.bufferMemory - beforeStats.bufferMemory,
    'webgpu handle-backed Buffer does not update owned Buffer Memory'
  ).toBe(0);
  expect(
    afterCreateStats.externalBufferMemory - beforeStats.externalBufferMemory,
    'webgpu handle-backed Buffer updates External Buffer Memory'
  ).toBe(12);

  buffer.destroy();

  const afterDestroyStats = getMemoryStats(device);
  expect(
    afterDestroyStats.gpuMemory,
    'webgpu handle-backed Buffer destroy restores total GPU Memory'
  ).toBe(beforeStats.gpuMemory);
  expect(
    afterDestroyStats.externalBufferMemory,
    'webgpu handle-backed Buffer destroy restores External Buffer Memory'
  ).toBe(beforeStats.externalBufferMemory);

  handle.destroy();
  void 0;
});

it('Buffer tracks resource counts in core stats', async () => {
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    const beforeStats = getResourceStats(device);
    const beforeLegacyStats = getLegacyResourceStats(device);
    const buffer = device.createBuffer({byteLength: 4, usage: Buffer.VERTEX});
    const afterCreateStats = getResourceStats(device);
    const afterCreateLegacyStats = getLegacyResourceStats(device);

    expect(
      afterCreateStats.resourcesCreated - beforeStats.resourcesCreated,
      `${device.type} Buffer increments total resources created`
    ).toBe(1);
    expect(
      afterCreateStats.resourcesActive - beforeStats.resourcesActive,
      `${device.type} Buffer increments total resources active`
    ).toBe(1);
    expect(
      afterCreateStats.buffersCreated - beforeStats.buffersCreated,
      `${device.type} Buffer increments Buffers Created`
    ).toBe(1);
    expect(
      afterCreateStats.buffersActive - beforeStats.buffersActive,
      `${device.type} Buffer increments Buffers Active`
    ).toBe(1);
    expect(
      afterCreateStats.resourcesCreated - beforeStats.resourcesCreated,
      `${device.type} Resource Created counter matches legacy bucket`
    ).toBe(afterCreateLegacyStats.resourcesCreated - beforeLegacyStats.resourcesCreated);
    expect(
      afterCreateStats.resourcesActive - beforeStats.resourcesActive,
      `${device.type} Resource Active counter matches legacy bucket`
    ).toBe(afterCreateLegacyStats.resourcesActive - beforeLegacyStats.resourcesActive);
    expect(
      afterCreateStats.buffersCreated - beforeStats.buffersCreated,
      `${device.type} Buffer Created counter matches legacy bucket`
    ).toBe(afterCreateLegacyStats.buffersCreated - beforeLegacyStats.buffersCreated);
    expect(
      afterCreateStats.buffersActive - beforeStats.buffersActive,
      `${device.type} Buffer Active counter matches legacy bucket`
    ).toBe(afterCreateLegacyStats.buffersActive - beforeLegacyStats.buffersActive);

    buffer.destroy();

    const afterDestroyStats = getResourceStats(device);
    const afterDestroyLegacyStats = getLegacyResourceStats(device);
    expect(
      afterDestroyStats.resourcesCreated,
      `${device.type} Buffer destroy does not change total resources created`
    ).toBe(afterCreateStats.resourcesCreated);
    expect(
      afterDestroyStats.resourcesActive,
      `${device.type} Buffer destroy restores total resources active`
    ).toBe(beforeStats.resourcesActive);
    expect(
      afterDestroyStats.buffersCreated,
      `${device.type} Buffer destroy does not change Buffers Created`
    ).toBe(afterCreateStats.buffersCreated);
    expect(
      afterDestroyStats.resourcesCreated,
      `${device.type} Legacy and new buckets match on Resources Created`
    ).toBe(afterDestroyLegacyStats.resourcesCreated);
    expect(
      afterDestroyStats.buffersActive,
      `${device.type} Buffer destroy restores Buffers Active`
    ).toBe(beforeStats.buffersActive);
    expect(
      afterDestroyStats.resourcesActive,
      `${device.type} Legacy and new buckets match on Resources Active`
    ).toBe(afterDestroyLegacyStats.resourcesActive);
    expect(
      afterDestroyStats.buffersCreated,
      `${device.type} Legacy and new buckets match on Buffers Created`
    ).toBe(afterDestroyLegacyStats.buffersCreated);
    expect(
      afterDestroyStats.buffersActive,
      `${device.type} Legacy and new buckets match on Buffers Active`
    ).toBe(afterDestroyLegacyStats.buffersActive);
  }

  void 0;
});

it('Core stats use canonical resource ordering', async () => {
  for (const device of await getTestDevices(['null'])) {
    const buffer = device.createBuffer({byteLength: 4, usage: Buffer.VERTEX});

    expect(
      getStatNames(device, 'Resource Counts').slice(0, 14),
      'core Resource Counts stats use canonical ordering'
    ).toEqual([
      'Resources Created',
      'Resources Active',
      'Buffers Created',
      'Buffers Active',
      'Textures Created',
      'Textures Active',
      'Samplers Created',
      'Samplers Active',
      'TextureViews Created',
      'TextureViews Active',
      'Framebuffers Created',
      'Framebuffers Active',
      'QuerySets Created',
      'QuerySets Active'
    ]);

    expect(
      getStatNames(device, 'GPU Time and Memory').slice(0, 14),
      'GPU Time and Memory stats use canonical ordering'
    ).toEqual([
      'Adapter',
      'GPU',
      'GPU Type',
      'GPU Backend',
      'Frame Rate',
      'CPU Time',
      'GPU Time',
      'GPU Memory',
      'Buffer Memory',
      'Texture Memory',
      'External Buffer Memory',
      'External Texture Memory',
      'Swap Chain Texture'
    ]);

    buffer.destroy();
  }

  void 0;
});

it('Buffer#readAsync', async () => {
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    let data: TypedArray = new Float32Array([1, 2, 3, 4]);

    let buffer = device.createBuffer({data, usage: Buffer.COPY_SRC | Buffer.COPY_DST});

    // Full read
    let receivedData = await buffer.readAsync();
    let f32Data = new Float32Array(receivedData.buffer);
    let expectedData = new Float32Array([1, 2, 3, 4]);
    expect(f32Data, `${device.type} Buffer.readAsync: default parameters successful`).toEqual(
      expectedData
    );

    // Read with byteOffset (skip 1 float = 4 bytes)
    receivedData = await buffer.readAsync(8);
    f32Data = new Float32Array(receivedData.buffer);
    expectedData = new Float32Array([3, 4]);
    expect(f32Data, `${device.type} Buffer.readAsync: with byteOffset successful`).toEqual(
      expectedData
    );

    // Read with byteOffset and byteLength (read 2 floats = 8 bytes starting from offset 4)
    receivedData = await buffer.readAsync(8, 8);
    f32Data = new Float32Array(receivedData.buffer);
    expectedData = new Float32Array([3, 4]);
    expect(
      f32Data,
      `${device.type} Buffer.readAsync: with byteOffset + byteLength successful`
    ).toEqual(expectedData);

    // Read 1 float starting at third float (offset 8)
    receivedData = await buffer.readAsync(8, 4);
    f32Data = new Float32Array(receivedData.buffer);
    expectedData = new Float32Array([3]);
    expect(f32Data, `${device.type} Buffer.readAsync: partial range successful`).toEqual(
      expectedData
    );

    // Uint8Array test
    data = new Uint8Array([128, 255, 1, 0]);
    buffer = device.createBuffer({data, usage: Buffer.COPY_SRC | Buffer.COPY_DST});
    receivedData = await buffer.readAsync();
    expect(
      receivedData,
      `${device.type} Buffer.readAsync: Uint8Array input works correctly`
    ).toEqual(data);
  }

  void 0;
});

it('Buffer#mapAndWriteAsync (full and partial)', async () => {
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    const isWebGPU = device.type === 'webgpu';
    const mapped = isWebGPU ? 'mapped' : 'copied';

    // Full write test
    const buffer = device.createBuffer({byteLength: 16, usage: Buffer.COPY_DST | Buffer.COPY_SRC});

    await buffer.mapAndWriteAsync((arrayBuffer, lifetime) => {
      expect(
        Boolean(arrayBuffer instanceof ArrayBuffer),
        `${device.type} mapAndWriteAsync calls with ArrayBuffer`
      ).toBe(true);
      expect(
        arrayBuffer.byteLength,
        `${device.type} mapAndWriteAsync calls with correct byteLength`
      ).toBe(16);
      expect(lifetime, `${device.type} mapAndWriteAsync calls with correct lifetime`).toBe(mapped);
      new Float32Array(arrayBuffer).set([1, 2, 3, 4]);
    });

    const result = await buffer.readAsync(0, 16);
    expect(
      new Float32Array(result.buffer),
      `${device.type} full mapAndWriteAsync writes correct data`
    ).toEqual(new Float32Array([1, 2, 3, 4]));

    // Partial write test (8 bytes = two floats)
    await buffer.mapAndWriteAsync(
      (arrayBuffer, lifetime) => {
        expect(arrayBuffer.byteLength, `${device.type} partial buffer is correct size`).toBe(8);
        new Float32Array(arrayBuffer).set([9, 10]);
      },
      8,
      8
    );

    const partial = await buffer.readAsync();
    expect(
      new Float32Array(partial.buffer),
      `${device.type} partial mapAndWriteAsync writes correct slice`
    ).toEqual(new Float32Array([1, 2, 9, 10]));

    buffer.destroy();
  }

  void 0;
});

it('Buffer#mapAndReadAsync (full and partial)', async () => {
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    const isWebGPU = device.type === 'webgpu';
    const initialData = new Float32Array([10, 20, 30, 40]);
    const buffer = device.createBuffer({
      data: initialData,
      usage: Buffer.COPY_DST | Buffer.COPY_SRC
    });

    // Test full map
    const fullResult = await buffer.mapAndReadAsync((arrayBuffer, lifetime) => {
      expect(
        Boolean(arrayBuffer instanceof ArrayBuffer),
        `${device.type} full mapAndReadAsync returns ArrayBuffer`
      ).toBe(true);
      expect(lifetime, `${device.type} full mapAndReadAsync returns correct lifetime`).toBe(
        isWebGPU ? 'mapped' : 'copied'
      );
      return new Float32Array(arrayBuffer.slice());
    });
    expect(fullResult, `${device.type} full mapAndReadAsync correct`).toEqual(initialData);

    // Test partial map (byteOffset: 8 bytes, byteLength: 8 bytes = [20, 30])
    const expected = new Float32Array([30, 40]);
    const result = await buffer.mapAndReadAsync(
      arrayBuffer => new Float32Array(arrayBuffer.slice()),
      8,
      8
    );
    expect(result, `${device.type} partial mapAndReadAsync correct`).toEqual(expected);

    buffer.destroy();
  }

  void 0;
});

it('Buffer#mapAndReadAsync (WebGPU alignment cases)', async () => {
  const webgpuDevice = await getWebGPUTestDevice();

  if (!webgpuDevice) {
    void 0;
    void 0;
    return;
  }

  const initialData = new Uint8Array(32);
  for (let index = 0; index < initialData.length; index++) {
    initialData[index] = index;
  }

  const buffer = webgpuDevice.createBuffer({
    data: initialData,
    usage: Buffer.COPY_DST | Buffer.COPY_SRC
  });

  const alignmentCases: Array<{
    byteOffset: number;
    byteLength: number;
    expectedLifetime: 'mapped' | 'copied';
  }> = [
    {byteOffset: 0, byteLength: 8, expectedLifetime: 'mapped'},
    {byteOffset: 0, byteLength: 3, expectedLifetime: 'copied'},
    {byteOffset: 2, byteLength: 4, expectedLifetime: 'copied'},
    {byteOffset: 1, byteLength: 7, expectedLifetime: 'copied'},
    {byteOffset: 8, byteLength: 4, expectedLifetime: 'mapped'},
    {byteOffset: 14, byteLength: 2, expectedLifetime: 'copied'},
    {byteOffset: 24, byteLength: 1, expectedLifetime: 'copied'}
  ];

  for (const alignmentCase of alignmentCases) {
    const expected = initialData.slice(
      alignmentCase.byteOffset,
      alignmentCase.byteOffset + alignmentCase.byteLength
    );
    const result = await buffer.mapAndReadAsync(
      (arrayBuffer, lifetime) => {
        expect(arrayBuffer.byteLength, 'callback receives requested byte range').toBe(
          alignmentCase.byteLength
        );
        expect(
          lifetime,
          `lifetime is ${alignmentCase.expectedLifetime} for offset ${alignmentCase.byteOffset}, length ${alignmentCase.byteLength}`
        ).toBe(alignmentCase.expectedLifetime);
        return new Uint8Array(arrayBuffer.slice());
      },
      alignmentCase.byteOffset,
      alignmentCase.byteLength
    );

    expect(
      result,
      `WebGPU buffer mapAndReadAsync returns exact slice (${alignmentCase.byteOffset}, ${alignmentCase.byteLength})`
    ).toEqual(expected);
  }

  buffer.destroy();
  void 0;
});

it('Buffer#readAsync (WebGPU range readback stages only the requested range)', async ({skip}) => {
  const webgpuDevice = await getWebGPUTestDevice();
  if (!webgpuDevice) {
    skip('WebGPU unavailable');
    return;
  }

  // One 64 KiB column read back in 16 ranges, like per-batch views of one shared buffer.
  const rangeCount = 16;
  const rangeByteLength = 4096;
  const initialData = new Uint32Array((rangeCount * rangeByteLength) / 4).map((_, index) => index);
  const buffer = webgpuDevice.createBuffer({
    data: initialData,
    usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC
  });
  const createBuffer = vi.spyOn(webgpuDevice.handle, 'createBuffer');
  try {
    for (let rangeIndex = 0; rangeIndex < rangeCount; rangeIndex++) {
      const bytes = await buffer.readAsync(rangeIndex * rangeByteLength, rangeByteLength);
      const values = new Uint32Array(bytes.buffer, bytes.byteOffset, rangeByteLength / 4);
      expect(values[0], `range ${rangeIndex} starts at its own offset`).toBe(
        (rangeIndex * rangeByteLength) / 4
      );
      expect(values[values.length - 1], `range ${rangeIndex} ends at its own end`).toBe(
        ((rangeIndex + 1) * rangeByteLength) / 4 - 1
      );
    }
    // Unaligned ranges stage the aligned covering range, starting at offset zero.
    const unaligned = await buffer.readAsync(4098, 6);
    expect(Array.from(unaligned)).toEqual(Array.from(new Uint8Array(initialData.buffer, 4098, 6)));

    const stagingByteLengths = createBuffer.mock.calls
      .map(([descriptor]) => descriptor)
      .filter(descriptor => descriptor.usage & Buffer.MAP_READ)
      .map(descriptor => descriptor.size);
    expect(
      stagingByteLengths,
      'each staging buffer covers the aligned requested range, not the whole source buffer'
    ).toEqual([...new Array(rangeCount).fill(rangeByteLength), 8]);
  } finally {
    createBuffer.mockRestore();
    buffer.destroy();
  }
});

it('Buffer#mapAndReadAsync (WebGPU invalid range)', async () => {
  const webgpuDevice = await getWebGPUTestDevice();

  if (!webgpuDevice) {
    void 0;
    void 0;
    return;
  }

  const buffer = webgpuDevice.createBuffer({
    data: new Uint8Array([1, 2, 3, 4]),
    usage: Buffer.COPY_DST | Buffer.COPY_SRC
  });

  let threw = false;
  try {
    await buffer.mapAndReadAsync(() => new Uint8Array(0), 2, 8);
  } catch (error) {
    threw = true;
    expect(String(error), 'out-of-range map request throws').toMatch(/exceeds buffer size/);
  }

  expect(Boolean(threw), 'invalid range throws').toBe(true);
  buffer.destroy();
  void 0;
});

it('WebGPUBuffer#paddedByteLength', async () => {
  const webgpuDevice = await getWebGPUTestDevice();

  if (!webgpuDevice) {
    void 0;
    void 0;
    return;
  }

  const buffer = webgpuDevice.createBuffer({
    byteLength: 13,
    usage: Buffer.COPY_DST | Buffer.COPY_SRC
  });

  expect(
    (buffer as unknown as {paddedByteLength: number}).paddedByteLength,
    'WebGPUBuffer paddedByteLength is 4-byte aligned'
  ).toBe(16);
  expect(buffer.byteLength, 'webgpu buffer byteLength remains user requested').toBe(13);

  buffer.destroy();
  void 0;
});

it('Buffer#debugData', async () => {
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    // TODO - debugData not updated on WebGPU
    if (device.type !== 'webgl') {
      continue;
    }
    const buffer = device.createBuffer({usage: Buffer.VERTEX, byteLength: 24});
    expect(
      buffer.debugData.byteLength,
      `${device.type} Buffer.debugData is not null before write`
    ).toBe(24);

    const expectedData = new Float32Array([0, 0, 1, 2, 3]);
    buffer.write(expectedData);
    const f32Data = new Float32Array(buffer.debugData);
    expect(f32Data, `${device.type} Buffer.debugData is null after write`).toEqual(expectedData);

    // TODO - not a very useful test, should test that debugData is updated after read
    await buffer.readAsync();
    expect(buffer.debugData.byteLength, `${device.type} Buffer.debugData is valid after read`).toBe(
      24
    );

    buffer.destroy();
  }

  void 0;
});

it('WEBGLBuffer#debugData is disabled when device debugging is disabled', async () => {
  const device = await webgl2Adapter.create({
    createCanvasContext: {width: 1, height: 1},
    debug: false
  });
  const buffer = device.createBuffer({
    usage: Buffer.VERTEX | Buffer.COPY_SRC | Buffer.COPY_DST,
    data: new Float32Array([1, 2, 3])
  });
  const emptyDebugData = buffer.debugData;

  expect(buffer.debugData.byteLength, 'Buffer.debugData is empty after construction').toBe(0);

  buffer.write(new Float32Array([4, 5, 6]));
  expect(buffer.debugData, 'Buffer.write() does not replace Buffer.debugData').toBe(emptyDebugData);

  const data = await buffer.readAsync();
  expect(new Float32Array(data.buffer), 'Buffer contents are unaffected').toEqual(
    new Float32Array([4, 5, 6])
  );
  expect(buffer.debugData, 'Buffer.readAsync() does not replace Buffer.debugData').toBe(
    emptyDebugData
  );

  buffer.destroy();
  device.destroy();
  void 0;
});

// WEBGL specific tests

it('WEBGLBuffer#construction', async () => {
  const webglDevice = await getWebGLTestDevice();

  let buffer;

  buffer = webglDevice.createBuffer({usage: Buffer.VERTEX, data: new Float32Array([1, 2, 3])});
  expect(
    Boolean(buffer.glTarget === GL.ARRAY_BUFFER),
    `${webglDevice.info.type} Buffer(ARRAY_BUFFER) successful`
  ).toBe(true);
  buffer.destroy();

  // TODO - buffer could check for integer ELEMENT_ARRAY_BUFFER types
  buffer = webglDevice.createBuffer({usage: Buffer.INDEX, data: new Uint32Array([1, 2, 3])});
  expect(
    Boolean(buffer.glTarget === GL.ELEMENT_ARRAY_BUFFER),
    `${webglDevice.info.type} Buffer(ELEMENT_ARRAY_BUFFER) successful`
  ).toBe(true);

  buffer.destroy();

  void 0;
});

it('Buffer#uint8 index buffer conversion', async () => {
  for (const device of await getTestDevices(DEVICE_TYPES)) {
    const uint8Indices = new Uint8Array([0, 1, 2, 3, 255]);
    const buffer = device.createBuffer({
      usage: Buffer.INDEX | Buffer.COPY_SRC | Buffer.COPY_DST,
      data: uint8Indices
    });

    expect(buffer.indexType, `${device.type} uint8 indices converted to uint16`).toBe('uint16');

    // Verify the data was correctly converted
    const readData = await buffer.readAsync();
    const uint16View = new Uint16Array(readData.buffer);
    expect(
      Array.from(uint16View),
      `${device.type} uint8 data correctly converted to uint16`
    ).toEqual([0, 1, 2, 3, 255]);
    buffer.destroy();
  }
  void 0;
});

it('Buffer#readAsync waits for submitted copies without queue-wide completion', async () => {
  const device = await getWebGPUTestDevice('core');
  if (!device) return;
  const expected = new Uint32Array([1, 2049, 4294967295, 7]);
  const source = device.createBuffer({data: expected, usage: Buffer.COPY_SRC | Buffer.COPY_DST});
  const destination = device.createBuffer({
    byteLength: 16,
    usage: Buffer.COPY_DST | Buffer.COPY_SRC
  });
  const commandEncoder = device.createCommandEncoder();
  // A queue-wide completion callback may fail independently of buffer mapping.
  const completion = vi
    .spyOn(device.handle.queue, 'onSubmittedWorkDone')
    .mockRejectedValue(new Error('Queue completion unavailable'));
  try {
    commandEncoder.copyBufferToBuffer({
      sourceBuffer: source,
      destinationBuffer: destination,
      size: 16
    });
    device.submit(commandEncoder.finish());
    const bytes = await destination.readAsync();
    expect(new Uint32Array(bytes.buffer, bytes.byteOffset, 4)).toEqual(expected);
  } finally {
    completion.mockRestore();
    commandEncoder.destroy();
    source.destroy();
    destination.destroy();
  }
});
