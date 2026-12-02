// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, NativeFloat16ArrayConstructor, type Device} from '@luma.gl/core/api';
import {
  getGPUDataEvaluator,
  GPUDataEvaluator,
  GPUVectorEvaluator,
  add
} from '@luma.gl/graph/gpu-simple-graph';
import {GPUData, GPUVector, type GPUVectorFormat} from '@luma.gl/graph/gpu-data';
import {NullDevice} from '@luma.gl/core/test-utils';
import {expect, test, vi} from 'vitest';

test('GPUDataEvaluator.fromArray preserves Float64Array view bounds', () => {
  const source = new Float64Array([10, 20, 30, 40]);
  const evaluator = GPUDataEvaluator.fromArray(source.subarray(1, 3), {size: 1});
  const value = evaluator.value!;
  const float64Value = new Float64Array(
    value.buffer,
    value.byteOffset,
    value.byteLength / Float64Array.BYTES_PER_ELEMENT
  );

  expect(evaluator.length).toBe(2);
  expect(Array.from(float64Value)).toEqual([20, 30]);
});

test('GPUDataEvaluator buffer pool allocates exact sizes and validates device limits', async () => {
  const device = new NullDevice({});
  Object.defineProperty(device.limits, 'maxBufferSize', {value: 16});

  const evaluator = GPUDataEvaluator.fromArray(new Uint8Array(8), {type: 'uint8', size: 1});
  await evaluator.evaluate(device);
  const buffer = evaluator.buffer;

  expect(buffer.byteLength).toBe(evaluator.byteLength);
  expect(buffer.byteLength).toBe(8);

  evaluator.destroy();

  const smallerEvaluator = GPUDataEvaluator.fromArray(new Uint8Array(4), {
    type: 'uint8',
    size: 1
  });
  await smallerEvaluator.evaluate(device);

  expect(smallerEvaluator.buffer).toBe(buffer);
  expect(smallerEvaluator.buffer.byteLength).toBe(8);

  const oversizedEvaluator = GPUDataEvaluator.fromArray(new Uint8Array(17), {
    type: 'uint8',
    size: 1
  });
  await expect(oversizedEvaluator.evaluate(device)).rejects.toThrow(
    'Buffer pool cannot allocate 17 bytes: device.limits.maxBufferSize is 16'
  );

  smallerEvaluator.destroy();
  oversizedEvaluator.destroy();
  device.destroy();
});

test('GPUDataEvaluator.bufferPoolSize purges cached buffers', async () => {
  const originalPoolSize = GPUDataEvaluator.bufferPoolSize;
  const device = new NullDevice({});
  const evaluator = GPUDataEvaluator.fromArray(new Uint8Array(8), {type: 'uint8', size: 1});

  try {
    GPUDataEvaluator.bufferPoolSize = 1;
    await evaluator.evaluate(device);
    const buffer = evaluator.buffer;
    const destroy = vi.spyOn(buffer, 'destroy');

    evaluator.destroy();
    expect(destroy).not.toHaveBeenCalled();

    GPUDataEvaluator.bufferPoolSize = 0;
    expect(destroy).toHaveBeenCalledOnce();
  } finally {
    GPUDataEvaluator.bufferPoolSize = originalPoolSize;
    device.destroy();
  }
});

test('GPUDataEvaluator buffer pool purges lost devices during recycle', async () => {
  const originalPoolSize = GPUDataEvaluator.bufferPoolSize;
  const device = new NullDevice({});
  const activeDevice = new NullDevice({id: 'active-null-device'});
  let isLost = false;
  Object.defineProperty(device, 'isLost', {get: () => isLost});
  const evaluator = GPUDataEvaluator.fromArray(new Uint8Array(8), {type: 'uint8', size: 1});
  const activeEvaluator = GPUDataEvaluator.fromArray(new Uint8Array(8), {
    type: 'uint8',
    size: 1
  });

  try {
    GPUDataEvaluator.bufferPoolSize = 1;
    await evaluator.evaluate(device);
    const buffer = evaluator.buffer;
    const destroy = vi.spyOn(buffer, 'destroy');

    evaluator.destroy();
    expect(destroy).not.toHaveBeenCalled();

    isLost = true;
    await activeEvaluator.evaluate(activeDevice);
    activeEvaluator.destroy();
    expect(destroy).toHaveBeenCalledOnce();
  } finally {
    GPUDataEvaluator.bufferPoolSize = 0;
    GPUDataEvaluator.bufferPoolSize = originalPoolSize;
    device.destroy();
    activeDevice.destroy();
  }
});

test('GPUDataEvaluator.fromGPUData accepts packed Float16 chunks', () => {
  const device = new NullDevice({});
  const vector2 = makeUint16Vector(device, 'colors16x2', [0x3c00, 0x3800], 2, {
    format: 'float16x2'
  });
  const vector4 = makeUint16Vector(device, 'colors16x4', [0x3c00, 0x3800, 0x3400, 0x3000], 4, {
    format: 'float16x4'
  });

  const evaluator2 = GPUDataEvaluator.fromGPUData(vector2.data[0]);
  const evaluator4 = GPUDataEvaluator.fromGPUData(vector4.data[0]);

  expect(evaluator2.type).toBe('float16');
  expect(evaluator2.size).toBe(2);
  expect(evaluator2.ValueType).toBe(NativeFloat16ArrayConstructor ?? Uint16Array);
  expect(evaluator4.type).toBe('float16');
  expect(evaluator4.size).toBe(4);
  expect(evaluator4.ValueType).toBe(NativeFloat16ArrayConstructor ?? Uint16Array);
  evaluator2.destroy();
  evaluator4.destroy();
  vector2.destroy();
  vector4.destroy();
  device.destroy();
});

test('GPUDataEvaluator.fromGPUData validates fixed-width chunks and preserves strides', () => {
  const device = new NullDevice({});
  const mismatchedRowByteLength = makeUint16Vector(device, 'bad-row-byte-length', [0, 0, 0, 0], 4, {
    format: 'float16x4',
    byteStride: 4,
    rowByteLength: 4
  });
  const unpacked = makeUint16Vector(device, 'unpacked-values', [0, 0, 0, 0], 4, {
    format: 'float16x4',
    byteStride: 12,
    rowByteLength: 8
  });

  expect(() => GPUDataEvaluator.fromGPUData(mismatchedRowByteLength.data[0])).toThrow(
    /requires rowByteLength 8/
  );
  const stridedEvaluator = GPUDataEvaluator.fromGPUData(unpacked.data[0]);
  expect(stridedEvaluator.stride).toBe(12);
  expect(stridedEvaluator.byteLength).toBe(8);

  stridedEvaluator.destroy();
  mismatchedRowByteLength.destroy();
  unpacked.destroy();
  device.destroy();
});

test('GPUDataEvaluator.fromGPUData accepts segmented data', async () => {
  const device = new NullDevice({});
  const values = new Float32Array([0, 0, 1, 1, 2, 2]);
  const valueOffsets = new Int32Array([0, 2, 3]);
  const buffer = device.createBuffer({
    usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
    data: values
  });
  const vector = new GPUVector({
    type: 'data',
    name: 'paths',
    format: 'vertex-list<float32x2>',
    data: [
      new GPUData({
        buffer,
        format: 'vertex-list<float32x2>',
        length: 2,
        valueLength: 3,
        stride: 2,
        byteStride: 8,
        rowByteLength: 8,
        ownsBuffer: true,
        valueOffsets,
        valueByteLength: values.byteLength
      })
    ],
    ownsData: true
  });

  const evaluator = GPUDataEvaluator.fromGPUData(vector.data[0], {id: vector.name});

  expect(evaluator.type).toBe('float32');
  expect(evaluator.size).toBe(2);
  expect(evaluator.length).toBe(3);
  expect(evaluator.format).toBe('float32x2');
  expect(evaluator.gpuVector.format).toBe('vertex-list<float32x2>');
  expect(evaluator.segmentedFormat).toBe('vertex-list<float32x2>');
  expect(evaluator.startIndices?.length).toBe(3);
  expect(Array.from(evaluator.startIndices!.value!)).toEqual([0, 2, 3]);
  expect(Array.from(await evaluator.readValue())).toEqual(Array.from(values));

  evaluator.destroy();
  vector.destroy();
  device.destroy();
});

test('GPUVectorEvaluator preserves batch-local segmented offsets', async () => {
  const device = new NullDevice({});
  const firstValues = new Float32Array([0, 0, 1, 1, 2, 2]);
  const secondValues = new Float32Array([3, 3, 4, 4, 5, 5, 6, 6]);
  const firstData = new GPUData({
    buffer: device.createBuffer({
      usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
      data: firstValues
    }),
    format: 'vertex-list<float32x2>',
    length: 2,
    valueLength: 3,
    stride: 2,
    byteStride: 8,
    rowByteLength: 8,
    valueOffsets: new Int32Array([0, 2, 3]),
    valueByteLength: firstValues.byteLength,
    ownsBuffer: true
  });
  const secondData = new GPUData({
    buffer: device.createBuffer({
      usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
      data: secondValues
    }),
    format: 'vertex-list<float32x2>',
    length: 2,
    valueLength: 4,
    stride: 2,
    byteStride: 8,
    rowByteLength: 8,
    valueOffsets: new Int32Array([0, 1, 4]),
    valueByteLength: secondValues.byteLength,
    ownsBuffer: true
  });
  const vector = new GPUVector({
    type: 'data',
    name: 'paths',
    format: 'vertex-list<float32x2>',
    data: [firstData, secondData],
    ownsData: true
  });
  const sourceEvaluator = GPUVectorEvaluator.fromGPUVector(vector);
  const transformedEvaluator = sourceEvaluator.mapGPUData(
    source =>
      new GPUDataEvaluator({
        type: source.type,
        size: source.size,
        length: source.length,
        format: source.format,
        source
      })
  );
  const result = await transformedEvaluator.evaluate(device, {name: 'transformed-paths'});

  expect(sourceEvaluator.length).toBe(4);
  expect(sourceEvaluator.gpuDataEvaluators.map(data => data.length)).toEqual([3, 4]);
  expect(result.format).toBe('vertex-list<float32x2>');
  expect(result.length).toBe(4);
  expect(result.valueLength).toBe(7);
  expect(result.data.map(data => Array.from(data.valueOffsets!))).toEqual([
    [0, 2, 3],
    [0, 1, 4]
  ]);

  transformedEvaluator.destroy();
  sourceEvaluator.destroy();
  vector.destroy();
  device.destroy();
});

test('getGPUDataEvaluator converts numeric inputs to constants', () => {
  const scalar = getGPUDataEvaluator(2);
  expect(scalar.isConstant).toBe(true);
  expect(scalar.size).toBe(1);
  expect(Array.from(scalar.value!)).toEqual([2]);

  const vector = getGPUDataEvaluator([1, 2]);
  expect(vector.isConstant).toBe(true);
  expect(vector.size).toBe(2);
  expect(Array.from(vector.value!)).toEqual([1, 2]);
});

test('GPUDataEvaluator.readValue only reads requested rows from GPU buffers', async () => {
  const device = new NullDevice({});
  const packed = makeFloat32Vector(device, 'packed-values', [10, 11, 20, 21, 30, 31, 40, 41], 2);
  const strided = makeFloat32Vector(
    device,
    'strided-values',
    [10, 11, -1, 20, 21, -1, 30, 31, -1],
    2,
    {
      byteStride: 12,
      rowByteLength: 8
    }
  );

  const packedEvaluator = GPUDataEvaluator.fromGPUData(packed.data[0]);
  const stridedEvaluator = new GPUDataEvaluator({
    id: 'strided-evaluator',
    type: 'float32',
    size: 2,
    stride: 12,
    length: 3,
    buffer: strided.data[0].buffer,
    format: 'float32x2'
  });

  const packedBuffer = packed.data[0].buffer;
  const stridedBuffer = strided.data[0].buffer;
  const packedReadAsyncSpy = vi.spyOn(packedBuffer, 'readAsync');
  const stridedReadAsyncSpy = vi.spyOn(stridedBuffer, 'readAsync');
  const unevaluatedEvaluator = GPUDataEvaluator.fromArray([1, 2], {size: 1});

  expect(packedEvaluator.buffer).toBe(packedBuffer);
  expect(stridedEvaluator.buffer).toBe(stridedBuffer);
  expect(() => unevaluatedEvaluator.buffer).toThrow(/not evaluated/);

  expect(Array.from(await packedEvaluator.readValue(1, 3))).toEqual([20, 21, 30, 31]);
  expect(packedReadAsyncSpy).toHaveBeenCalledWith(8, 16);

  expect(Array.from(await stridedEvaluator.readValue(1, 3))).toEqual([20, 21, 30, 31]);
  expect(stridedReadAsyncSpy).toHaveBeenCalledWith(12, 20);

  packedReadAsyncSpy.mockRestore();
  stridedReadAsyncSpy.mockRestore();
  unevaluatedEvaluator.destroy();
  packedEvaluator.destroy();
  stridedEvaluator.destroy();
  packed.destroy();
  strided.destroy();
  device.destroy();
});

function makeFloat32Vector(
  device: Device,
  name: string,
  values: number[],
  stride: number,
  options: {byteStride?: number; rowByteLength?: number} = {}
): GPUVector {
  const data = new Float32Array(values);
  const byteStride = options.byteStride ?? stride * Float32Array.BYTES_PER_ELEMENT;
  const rowByteLength = options.rowByteLength ?? stride * Float32Array.BYTES_PER_ELEMENT;
  const buffer = device.createBuffer({
    usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
    data
  });
  return new GPUVector({
    type: 'buffer',
    name,
    buffer,
    format: getFloat32VectorFormat(stride),
    length: values.length / stride,
    stride,
    byteStride,
    rowByteLength,
    ownsBuffer: true
  });
}

function makeUint16Vector(
  device: Device,
  name: string,
  values: number[],
  stride: number,
  options: {format?: GPUVectorFormat; byteStride?: number; rowByteLength?: number} = {}
): GPUVector {
  const data = new Uint16Array(values);
  const byteStride = options.byteStride ?? stride * Uint16Array.BYTES_PER_ELEMENT;
  const rowByteLength = options.rowByteLength ?? stride * Uint16Array.BYTES_PER_ELEMENT;
  const buffer = device.createBuffer({
    usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
    data
  });
  return new GPUVector({
    type: 'buffer',
    name,
    buffer,
    format: options.format ?? getUint16VectorFormat(stride),
    length: values.length / stride,
    stride,
    byteStride,
    rowByteLength,
    ownsBuffer: true
  });
}

function getFloat32VectorFormat(stride: number): GPUVectorFormat {
  return (stride === 1 ? 'float32' : `float32x${stride}`) as GPUVectorFormat;
}

function getUint16VectorFormat(stride: number): GPUVectorFormat {
  return (stride === 1 ? 'uint16' : `uint16x${stride}`) as GPUVectorFormat;
}

test('segmented arithmetic rejects different row boundaries for equal-length values', () => {
  const first = new GPUDataEvaluator({
    type: 'float32',
    size: 1,
    value: new Float32Array([1, 2, 3]),
    startIndices: GPUDataEvaluator.fromArray(new Int32Array([0, 1, 3]), {size: 1}),
    segmentedFormat: 'value-list<float32>'
  });
  const second = new GPUDataEvaluator({
    type: 'float32',
    size: 1,
    value: new Float32Array([4, 5, 6]),
    startIndices: GPUDataEvaluator.fromArray(new Int32Array([0, 2, 3]), {size: 1}),
    segmentedFormat: 'value-list<float32>'
  });
  expect(() => add(first, second)).toThrow('matching row boundaries');
});
