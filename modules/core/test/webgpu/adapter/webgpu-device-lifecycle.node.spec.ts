// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {luma, type Adapter, type DeviceProps} from '@luma.gl/core';
import {nullAdapter} from '@luma.gl/core/test-utils';
import {WebGPUAdapter, getWebGPUAdapterInfo} from '../../../src/webgpu/adapter/webgpu-adapter';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

class MockWebGPUAdapter extends WebGPUAdapter {
  readonly requests: GPURequestAdapterOptions[] = [];

  constructor(private readonly adapters: GPUAdapter[]) {
    super();
  }

  protected override async requestGPUAdapter(
    options: GPURequestAdapterOptions
  ): Promise<GPUAdapter | null> {
    this.requests.push(options);
    return this.adapters.shift() || null;
  }
}

function makeDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(resolver => {
    resolve = resolver;
  });
  return {promise, resolve};
}

function makeNativeDevice(
  lost: Promise<GPUDeviceLostInfo>,
  onSubmittedWorkDone = vi.fn(() => Promise.resolve())
) {
  const commandEncoder = {label: ''};
  return {
    device: {
      features: new Set(),
      limits: {},
      lost,
      queue: {onSubmittedWorkDone},
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      createCommandEncoder: vi.fn(() => commandEncoder),
      destroy: vi.fn()
    } as unknown as GPUDevice,
    commandEncoder
  };
}

function makeNativeAdapter(device: GPUDevice, info: GPUAdapterInfo = {} as GPUAdapterInfo) {
  const requestDevice = vi.fn(async (_descriptor: GPUDeviceDescriptor) => device);
  return {
    adapter: {
      features: new Set(),
      limits: {},
      info,
      requestDevice
    } as unknown as GPUAdapter,
    requestDevice
  };
}

beforeEach(() => {
  vi.stubGlobal('navigator', {
    gpu: {
      getPreferredCanvasFormat: () => 'bgra8unorm',
      requestAdapter: vi.fn()
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WebGPU device disposal', () => {
  test.each([
    true,
    false
  ])('await using drains submitted work (ownsHandle: %s)', async ownsHandle => {
    const submittedWork = makeDeferred<void>();
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const onSubmittedWorkDone = vi.fn(() => submittedWork.promise);
    const native = makeNativeDevice(pendingLoss.promise, onSubmittedWorkDone);
    const device = await new MockWebGPUAdapter([]).attach(native.device, {ownsHandle});

    const scope = async () => {
      await using scopedDevice = device;
      expect(scopedDevice.isLost).toBe(false);
    };
    const finished = scope();
    const disposal = device[Symbol.asyncDispose]();
    expect(device[Symbol.asyncDispose]()).toBe(disposal);
    expect(onSubmittedWorkDone).toHaveBeenCalledTimes(1);
    expect(device.isLost).toBe(false);

    submittedWork.resolve();
    await finished;
    expect(device.isLost).toBe(true);
    expect(native.device.destroy).toHaveBeenCalledTimes(ownsHandle ? 1 : 0);
  });

  test('finishes disposal when the device is lost with work pending', async () => {
    const submittedWork = makeDeferred<void>();
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const native = makeNativeDevice(
      pendingLoss.promise,
      vi.fn(() => submittedWork.promise)
    );
    const device = await new MockWebGPUAdapter([]).attach(native.device, {ownsHandle: true});
    const disposal = device[Symbol.asyncDispose]();

    pendingLoss.resolve({reason: 'unknown', message: 'test device loss'});
    await disposal;
    expect(native.device.destroy).toHaveBeenCalledOnce();
  });

  test('tolerates Dawn dropping a software instance while draining', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const failure = new Error('Instance dropped');
    const native = makeNativeDevice(
      pendingLoss.promise,
      vi.fn(() => Promise.reject(failure))
    );
    const nativeAdapter = makeNativeAdapter(native.device, {
      vendor: 'SwiftShader'
    } as GPUAdapterInfo);
    const device = await new MockWebGPUAdapter([nativeAdapter.adapter]).create({});

    expect(device.info.gpu).toBe('software');
    await device[Symbol.asyncDispose]();
    expect(native.device.destroy).toHaveBeenCalledOnce();
  });

  test('destroys the device when waiting for submitted work fails', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const failure = new Error('queue completion failed');
    const native = makeNativeDevice(
      pendingLoss.promise,
      vi.fn(() => Promise.reject(failure))
    );
    const device = await new MockWebGPUAdapter([]).attach(native.device, {ownsHandle: true});

    await expect(device[Symbol.asyncDispose]()).rejects.toBe(failure);
    expect(native.device.destroy).toHaveBeenCalledOnce();
  });
});

describe('WebGPU device creation lifecycle', () => {
  test('uses an empty descriptor for the safe core profile', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const nativeAdapter = makeNativeAdapter(nativeDevice.device);
    const adapter = new MockWebGPUAdapter([nativeAdapter.adapter]);

    const device = await adapter.create({} as DeviceProps);

    expect(nativeAdapter.requestDevice).toHaveBeenCalledWith({});
    expect(device.features.has('clip-control-webgl')).toBe(true);
    expect(device.features.has('polygon-offset-clamp-webgl')).toBe(true);
    expect(device.features.has('depth-clip-control')).toBe(false);
    device.destroy();
  });

  test('forwards custom requiredLimits to requestDevice()', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const nativeAdapter = makeNativeAdapter(nativeDevice.device);
    nativeAdapter.adapter.limits = {
      maxStorageBufferBindingSize: 1024 * 1024 * 1024,
      maxBufferSize: 2 * 1024 * 1024 * 1024
    } as GPUSupportedLimits;

    const adapter = new MockWebGPUAdapter([nativeAdapter.adapter]);
    const device = await adapter.create({
      requiredLimits: {
        maxStorageBufferBindingSize: 256 * 1024 * 1024,
        maxBufferSize: 512 * 1024 * 1024
      }
    });

    expect(nativeAdapter.requestDevice).toHaveBeenCalledWith({
      requiredLimits: {
        maxStorageBufferBindingSize: 256 * 1024 * 1024,
        maxBufferSize: 512 * 1024 * 1024
      }
    });
    device.destroy();
  });

  test('requiredLimits merges with featureLevel core-max', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const nativeAdapter = makeNativeAdapter(nativeDevice.device);
    nativeAdapter.adapter.limits = {
      maxBufferSize: 2 * 1024 * 1024 * 1024,
      maxStorageBufferBindingSize: 1024 * 1024 * 1024,
      maxComputeWorkgroupsPerDimension: 65535
    } as GPUSupportedLimits;

    const adapter = new MockWebGPUAdapter([nativeAdapter.adapter]);
    const device = await adapter.create({
      featureLevel: 'core-max',
      requiredLimits: {
        maxBufferSize: 512 * 1024 * 1024
      }
    });

    expect(nativeAdapter.requestDevice).toHaveBeenCalledWith(
      expect.objectContaining({
        requiredLimits: expect.objectContaining({
          maxBufferSize: 512 * 1024 * 1024,
          maxStorageBufferBindingSize: 1024 * 1024 * 1024,
          maxComputeWorkgroupsPerDimension: 65535
        })
      })
    );
    expect(device.info.featureLevel).toBe('core-max');
    device.destroy();
  });

  test('retries one immediately lost device with a fresh adapter', async () => {
    const firstDevice = makeNativeDevice(
      Promise.resolve({reason: 'unknown', message: 'Transient driver loss'} as GPUDeviceLostInfo)
    );
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const secondDevice = makeNativeDevice(pendingLoss.promise);
    const firstAdapter = makeNativeAdapter(firstDevice.device);
    const secondAdapter = makeNativeAdapter(secondDevice.device);
    const adapter = new MockWebGPUAdapter([firstAdapter.adapter, secondAdapter.adapter]);

    const device = await adapter.create({} as DeviceProps);

    expect(adapter.requests).toHaveLength(2);
    expect(firstDevice.device.destroy).toHaveBeenCalledTimes(1);
    expect(firstAdapter.requestDevice).toHaveBeenCalledWith({});
    expect(secondAdapter.requestDevice).toHaveBeenCalledWith({});
    device.destroy();
  });

  test.each([
    {retry: 'lost', type: 'best-available', requiredLimits: undefined, fallback: true},
    {retry: 'missing', type: 'best-available', requiredLimits: undefined, fallback: true},
    {retry: 'destroyed', type: 'best-available', requiredLimits: undefined, fallback: false},
    {retry: 'lost', type: 'webgpu', requiredLimits: undefined, fallback: false},
    {retry: 'missing', type: 'webgpu', requiredLimits: undefined, fallback: false},
    {retry: 'lost', type: 'best-available', requiredLimits: {maxBufferSize: 1024}, fallback: false},
    {retry: 'missing', type: 'best-available', requiredLimits: {maxBufferSize: 1024}, fallback: false}
  ] as const)('handles pre-canvas startup loss for $type and $retry (limits: $requiredLimits)', async ({
    retry,
    type,
    requiredLimits,
    fallback
  }) => {
    const firstLoss = {reason: 'unknown', message: 'Initial loss'} as GPUDeviceLostInfo;
    const first = makeNativeDevice(Promise.resolve(firstLoss));
    const retryLoss = {
      reason: retry === 'destroyed' ? 'destroyed' : 'unknown',
      message: 'Retry loss'
    } as GPUDeviceLostInfo;
    const second = makeNativeDevice(Promise.resolve(retryLoss));
    const webGPU = new MockWebGPUAdapter([
      makeNativeAdapter(first.device).adapter,
      ...(retry === 'missing' ? [] : [makeNativeAdapter(second.device).adapter])
    ]);
    const createWebGL = vi.fn((props: DeviceProps) => nullAdapter.create(props));
    const webGL = {
      type: 'webgl',
      isSupported: () => true,
      create: createWebGL
    } as unknown as Adapter;
    const result = luma.createDevice({
      type,
      adapters: [webGPU, webGL],
      requiredLimits,
      waitForPageLoad: false
    });

    if (fallback) {
      const device = await result;
      device.destroy();
      expect(createWebGL).toHaveBeenCalledOnce();
    } else {
      if (retry === 'missing') {
        await expect(result).rejects.toThrow('requestAdapter() returned null');
      } else {
        await expect(result).rejects.toMatchObject({cause: retryLoss});
      }
      expect(createWebGL).not.toHaveBeenCalled();
    }
    expect(webGPU.requests).toHaveLength(2);
    expect(first.device.destroy).toHaveBeenCalledOnce();
    expect(second.device.destroy).toHaveBeenCalledTimes(retry === 'missing' ? 0 : 1);
    expect(first.device.createCommandEncoder).not.toHaveBeenCalled();
    expect(second.device.createCommandEncoder).not.toHaveBeenCalled();
  });

  test('does not retry an intentionally destroyed device', async () => {
    const destroyedDevice = makeNativeDevice(
      Promise.resolve({
        reason: 'destroyed',
        message: 'Application destroyed device'
      } as GPUDeviceLostInfo)
    );
    const nativeAdapter = makeNativeAdapter(destroyedDevice.device);
    const adapter = new MockWebGPUAdapter([nativeAdapter.adapter]);

    await expect(adapter.create({} as DeviceProps)).rejects.toMatchObject({
      message: expect.stringContaining('already lost')
    });
    expect(adapter.requests).toHaveLength(1);
    expect(destroyedDevice.device.destroy).toHaveBeenCalledTimes(1);
  });

  test.each([
    [{}, 'navigator.gpu is unavailable'],
    [{gpu: {}}, 'navigator.gpu.requestAdapter is unavailable']
  ] as const)('identifies a missing WebGPU entry point', async (environment, message) => {
    vi.stubGlobal('navigator', environment);
    await expect(new WebGPUAdapter().create({})).rejects.toThrow(message);
  });

  test('identifies a rejected adapter request and preserves its cause', async () => {
    const cause = new Error('Adapter access denied');
    vi.mocked(navigator.gpu.requestAdapter).mockRejectedValue(cause);
    await expect(new WebGPUAdapter().create({})).rejects.toMatchObject({
      message: 'navigator.gpu.requestAdapter() failed',
      cause
    });
  });

  test('preserves native request failures as causes of ordinary errors', async () => {
    const nativeError = new Error('Invalid required limit');
    const nativeAdapter = {
      features: new Set(),
      limits: {},
      info: {},
      requestDevice: vi.fn(async () => {
        throw nativeError;
      })
    } as unknown as GPUAdapter;
    const adapter = new MockWebGPUAdapter([nativeAdapter]);

    await expect(adapter.create({} as DeviceProps)).rejects.toMatchObject({
      message: 'GPUAdapter.requestDevice() failed',
      cause: nativeError
    });
  });

  test('cleans up the native device if preparing wrapper props fails', async () => {
    const loss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(loss.promise);
    const nativeAdapter = makeNativeAdapter(nativeDevice.device);
    const cause = new Error('Could not read device ID');
    const props: DeviceProps = {
      get id(): string {
        throw cause;
      }
    };

    await expect(
      new MockWebGPUAdapter([nativeAdapter.adapter]).create(props)
    ).rejects.toMatchObject({
      message: 'WebGPU wrapper initialization failed',
      cause
    });
    expect(nativeDevice.device.destroy).toHaveBeenCalledTimes(1);
  });

  test('cleans up native devices after wrapper and canvas initialization failures', async () => {
    const pendingWrapperLoss = makeDeferred<GPUDeviceLostInfo>();
    const wrapperDevice = makeNativeDevice(pendingWrapperLoss.promise);
    vi.mocked(wrapperDevice.device.createCommandEncoder).mockImplementation(() => {
      throw new Error('Command encoder construction failed');
    });
    const wrapperAdapter = makeNativeAdapter(wrapperDevice.device);

    await expect(
      new MockWebGPUAdapter([wrapperAdapter.adapter]).create({} as DeviceProps)
    ).rejects.toMatchObject({message: 'WebGPU wrapper initialization failed'});
    expect(wrapperDevice.device.destroy).toHaveBeenCalledTimes(1);

    const pendingCanvasLoss = makeDeferred<GPUDeviceLostInfo>();
    const canvasDevice = makeNativeDevice(pendingCanvasLoss.promise);
    const canvasAdapter = makeNativeAdapter(canvasDevice.device);
    await expect(
      new MockWebGPUAdapter([canvasAdapter.adapter]).create({
        createCanvasContext: true
      } as DeviceProps)
    ).rejects.toMatchObject({message: 'WebGPU canvas initialization failed'});
    expect(canvasDevice.device.destroy).toHaveBeenCalledTimes(1);
  });

  test('normalizes WebGPU loss reasons and tolerates missing metadata', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const nativeAdapter = makeNativeAdapter(nativeDevice.device);
    const device = await new MockWebGPUAdapter([nativeAdapter.adapter]).create({} as DeviceProps);

    pendingLoss.resolve({
      reason: 'unexpected-legacy-value',
      message: 'Driver reset'
    } as GPUDeviceLostInfo);
    await expect(device.lost).resolves.toEqual({reason: 'unknown', message: 'Driver reset'});

    await expect(getWebGPUAdapterInfo({} as GPUAdapter)).resolves.toEqual({});
  });

  test('attach can take ownership of a native device', async () => {
    const native = makeNativeDevice(makeDeferred<GPUDeviceLostInfo>().promise);
    const device = await new MockWebGPUAdapter([]).attach(native.device, {ownsHandle: true});
    expect(device.ownsHandle).toBe(true);
    device.destroy();
    device.destroy();
    expect(native.device.destroy).toHaveBeenCalledTimes(1);
  });

  test('attach does not destroy an application-owned device', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const adapter = new MockWebGPUAdapter([]);

    const device = await adapter.attach(nativeDevice.device);
    device.destroy();

    expect(adapter.requests).toHaveLength(0);
    expect(nativeDevice.device.destroy).not.toHaveBeenCalled();
    expect(nativeDevice.device.removeEventListener).toHaveBeenCalledWith(
      'uncapturederror',
      expect.any(Function)
    );
  });

  test('destroy cleans up a lost wrapper exactly once', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const device = await new MockWebGPUAdapter([]).attach(nativeDevice.device);
    pendingLoss.resolve({reason: 'unknown', message: 'Driver reset'} as GPUDeviceLostInfo);
    await device.lost;

    device.destroy();
    device.destroy();

    expect(nativeDevice.device.removeEventListener).toHaveBeenCalledTimes(1);
    expect(nativeDevice.device.destroy).not.toHaveBeenCalled();
  });

  test('attach stops returning a wrapper once its device is lost', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const adapter = new MockWebGPUAdapter([]);

    const device = await adapter.attach(nativeDevice.device);
    pendingLoss.resolve({reason: 'unknown', message: 'Driver reset'} as GPUDeviceLostInfo);
    await device.lost;

    await expect(adapter.attach(nativeDevice.device)).rejects.toMatchObject({
      message: expect.stringContaining('already lost')
    });
    device.destroy();
  });

  test('attach rejects an already lost device without destroying it', async () => {
    const lostDevice = makeNativeDevice(
      Promise.resolve({reason: 'unknown', message: 'Driver reset'} as GPUDeviceLostInfo)
    );
    const adapter = new MockWebGPUAdapter([]);

    await expect(adapter.attach(lostDevice.device)).rejects.toMatchObject({
      message: expect.stringContaining('already lost')
    });
    expect(lostDevice.device.destroy).not.toHaveBeenCalled();
  });

  test('create destroys the device it requested', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const nativeAdapter = makeNativeAdapter(nativeDevice.device);

    const device = await new MockWebGPUAdapter([nativeAdapter.adapter]).create({});
    device.destroy();

    expect(nativeDevice.device.destroy).toHaveBeenCalledTimes(1);
  });

  test('attach returns the existing wrapper until it is destroyed', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const adapter = new MockWebGPUAdapter([]);

    const device = await adapter.attach(nativeDevice.device);
    await expect(adapter.attach(nativeDevice.device)).resolves.toBe(device);
    expect(nativeDevice.device.addEventListener).toHaveBeenCalledTimes(1);

    device.destroy();
    const reattachedDevice = await adapter.attach(nativeDevice.device);
    expect(reattachedDevice).not.toBe(device);
    reattachedDevice.destroy();
  });

  test('attach returns the device created by luma for its handle', async () => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    const nativeAdapter = makeNativeAdapter(nativeDevice.device);
    const adapter = new MockWebGPUAdapter([nativeAdapter.adapter]);

    const device = await adapter.create({} as DeviceProps);
    await expect(adapter.attach(device.handle)).resolves.toBe(device);
    device.destroy();
  });

  test.each([
    {featureLevel: undefined, hasCoreFeature: false, expected: 'compatibility'},
    {featureLevel: undefined, hasCoreFeature: true, expected: 'core'},
    {featureLevel: 'core', hasCoreFeature: false, expected: 'core'},
    {featureLevel: 'compatibility', hasCoreFeature: true, expected: 'core'},
    {featureLevel: 'best-available', hasCoreFeature: false, expected: 'compatibility'},
    {featureLevel: 'core-max', hasCoreFeature: false, expected: 'compatibility'},
    {featureLevel: 'core-max', hasCoreFeature: true, expected: 'core'}
  ] as const)('attach reports featureLevel $expected for requested $featureLevel (core feature: $hasCoreFeature)', async ({
    featureLevel,
    hasCoreFeature,
    expected
  }) => {
    const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
    const nativeDevice = makeNativeDevice(pendingLoss.promise);
    Object.assign(nativeDevice.device, {
      features: new Set(hasCoreFeature ? ['core-features-and-limits'] : [])
    });

    const device = await new MockWebGPUAdapter([]).attach(nativeDevice.device, {featureLevel});

    expect(device.info.featureLevel).toBe(expected);
    device.destroy();
  });
});

test.each([
  false,
  true
])('concurrent attach reuses one wrapper across adapters: %s', async separateAdapters => {
  const pendingLoss = makeDeferred<GPUDeviceLostInfo>();
  const nativeDevice = makeNativeDevice(pendingLoss.promise);
  const adapter = new MockWebGPUAdapter([]);
  const otherAdapter = separateAdapters ? new MockWebGPUAdapter([]) : adapter;
  const devices = await Promise.all([
    adapter.attach(nativeDevice.device),
    otherAdapter.attach(nativeDevice.device)
  ]);
  try {
    expect(devices[0]).toBe(devices[1]);
    expect(nativeDevice.device.addEventListener).toHaveBeenCalledTimes(1);
  } finally {
    for (const device of new Set(devices)) device.destroy();
  }
  expect(nativeDevice.device.removeEventListener).toHaveBeenCalledTimes(1);
  expect(nativeDevice.device.destroy).not.toHaveBeenCalled();
});
