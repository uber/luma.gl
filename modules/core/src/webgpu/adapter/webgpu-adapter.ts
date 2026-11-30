// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// biome-ignore format: preserve layout
// / <reference types="@webgpu/types" />

import {
  Adapter,
  type DeviceInfo,
  type DeviceProps,
  type WebGPUDeviceFeature,
  log
} from '../../index';
import {WEBGPU_ADAPTER_UNAVAILABLE, WEBGPU_STARTUP_LOSS} from '../../api/adapter/adapter';
import type {WebGPUDevice} from './webgpu-device';

type WebGPUSupportedLimitName = Exclude<keyof GPUSupportedLimits, '__brand'>;
type RequestedWebGPUFeatureLevel = NonNullable<DeviceProps['featureLevel']>;
type EffectiveWebGPUFeatureLevel = NonNullable<DeviceInfo['featureLevel']>;

const CORE_FEATURES_AND_LIMITS = 'core-features-and-limits' as GPUFeatureName;

const WEBGPU_SUPPORTED_LIMIT_NAMES: readonly WebGPUSupportedLimitName[] = [
  'maxTextureDimension1D',
  'maxTextureDimension2D',
  'maxTextureDimension3D',
  'maxTextureArrayLayers',
  'maxBindGroups',
  'maxBindGroupsPlusVertexBuffers',
  'maxBindingsPerBindGroup',
  'maxDynamicUniformBuffersPerPipelineLayout',
  'maxDynamicStorageBuffersPerPipelineLayout',
  'maxSampledTexturesPerShaderStage',
  'maxSamplersPerShaderStage',
  'maxStorageBuffersPerShaderStage',
  'maxStorageBuffersInVertexStage',
  'maxStorageBuffersInFragmentStage',
  'maxStorageTexturesPerShaderStage',
  'maxStorageTexturesInVertexStage',
  'maxStorageTexturesInFragmentStage',
  'maxUniformBuffersPerShaderStage',
  'maxUniformBufferBindingSize',
  'maxStorageBufferBindingSize',
  'minUniformBufferOffsetAlignment',
  'minStorageBufferOffsetAlignment',
  'maxVertexBuffers',
  'maxBufferSize',
  'maxVertexAttributes',
  'maxVertexBufferArrayStride',
  'maxInterStageShaderVariables',
  'maxColorAttachments',
  'maxColorAttachmentBytesPerSample',
  'maxComputeWorkgroupStorageSize',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupSizeX',
  'maxComputeWorkgroupSizeY',
  'maxComputeWorkgroupSizeZ',
  'maxComputeWorkgroupsPerDimension',
  'maxImmediateSize'
];

/**
 * Returns every WebGPU limit that luma.gl can request from an adapter.
 * @param supportedLimits Limits exposed by the selected WebGPU adapter.
 * @returns Limits to forward through `GPUDeviceDescriptor.requiredLimits`.
 */
export function getRequiredWebGPULimits(
  supportedLimits: GPUSupportedLimits
): Record<string, number> {
  const requiredLimits: Record<string, number> = {};

  for (const limitName of WEBGPU_SUPPORTED_LIMIT_NAMES) {
    const limitValue = supportedLimits[limitName];
    if (typeof limitValue === 'number') {
      requiredLimits[limitName] = limitValue;
    }
  }

  return requiredLimits;
}

/**
 * Returns the requested WebGPU feature level, defaulting to the portable core profile.
 * @param props Device creation props.
 * @returns Effective WebGPU feature level to request.
 */
export function getWebGPUFeatureLevel(props: DeviceProps): RequestedWebGPUFeatureLevel {
  const featureLevel = props.featureLevel ?? 'core';
  switch (featureLevel) {
    case 'core':
    case 'core-max':
    case 'compatibility':
    case 'compatibility-max':
    case 'best-available':
      return featureLevel;
    default:
      throw new Error(`Unsupported WebGPU feature level: ${featureLevel}`);
  }
}

/**
 * Returns WebGPU adapter options used while selecting an adapter.
 * @param props Device creation props.
 * @returns Options to pass to `navigator.gpu.requestAdapter()`.
 */
export function getWebGPURequestAdapterOptions(props: DeviceProps): GPURequestAdapterOptions {
  const featureLevel = getWebGPUFeatureLevel(props);
  const options: GPURequestAdapterOptions = {
    featureLevel:
      featureLevel === 'compatibility' ||
      featureLevel === 'compatibility-max' ||
      featureLevel === 'best-available'
        ? 'compatibility'
        : 'core'
  };

  if (props.powerPreference && props.powerPreference !== 'default') {
    options.powerPreference = props.powerPreference;
  }

  if (props.xrCompatible) {
    options.xrCompatible = true;
  }

  return options;
}

/**
 * Returns adapter features required for the requested WebGPU feature level.
 * @param supportedFeatures Features exposed by the selected WebGPU adapter.
 * @param featureLevel Effective WebGPU feature level to request.
 * @returns Features to forward through `GPUDeviceDescriptor.requiredFeatures`.
 */
export function getRequiredWebGPUFeatures(
  supportedFeatures: GPUSupportedFeatures,
  featureLevel: RequestedWebGPUFeatureLevel,
  optionalFeatures: readonly WebGPUDeviceFeature[] = []
): GPUFeatureName[] {
  if (featureLevel === 'core-max' || featureLevel === 'compatibility-max') {
    const features = Array.from(supportedFeatures) as GPUFeatureName[];
    return featureLevel === 'core-max'
      ? features
      : features.filter(feature => feature !== CORE_FEATURES_AND_LIMITS);
  }

  const requiredFeatures: GPUFeatureName[] = [];
  if (featureLevel === 'best-available' && supportedFeatures.has(CORE_FEATURES_AND_LIMITS)) {
    // Compatibility adapters expose this opt-in when they can be upgraded to
    // core. See WebGPU Fundamentals:
    // https://webgpufundamentals.org/webgpu/lessons/webgpu-compatibility-mode.html
    requiredFeatures.push(CORE_FEATURES_AND_LIMITS);
  }

  for (const optionalFeature of optionalFeatures) {
    const feature = optionalFeature as GPUFeatureName;
    if (supportedFeatures.has(feature) && !requiredFeatures.includes(feature)) {
      requiredFeatures.push(feature);
    }
  }

  return requiredFeatures;
}

/**
 * Returns the feature level exposed by the created WebGPU device.
 * @param requestedFeatureLevel Feature level requested by luma.gl.
 * @param deviceFeatures Features exposed by the created WebGPU device.
 * @returns Effective feature level reported through `device.info`.
 */
export function getEffectiveWebGPUFeatureLevel(
  requestedFeatureLevel: RequestedWebGPUFeatureLevel,
  deviceFeatures: GPUSupportedFeatures
): EffectiveWebGPUFeatureLevel {
  if (
    (requestedFeatureLevel === 'compatibility' ||
      requestedFeatureLevel === 'compatibility-max' ||
      requestedFeatureLevel === 'best-available') &&
    deviceFeatures.has(CORE_FEATURES_AND_LIMITS)
  ) {
    return 'core';
  }

  return requestedFeatureLevel === 'best-available' || requestedFeatureLevel === 'compatibility-max'
    ? 'compatibility'
    : requestedFeatureLevel;
}

/**
 * Returns the feature level of an application-created WebGPU device.
 * @param requestedFeatureLevel Feature level the application says it requested.
 * @param deviceFeatures Features exposed by the attached WebGPU device.
 * @returns `'core'` when the device exposes `core-features-and-limits` or the application
 * asserts `'core'` (browsers without compatibility mode never expose the feature),
 * otherwise `'compatibility'`. `'core-max'` is not reported because luma did not request the device.
 */
export function getAttachedWebGPUFeatureLevel(
  requestedFeatureLevel: DeviceProps['featureLevel'],
  deviceFeatures: GPUSupportedFeatures
): EffectiveWebGPUFeatureLevel {
  if (requestedFeatureLevel === 'core') {
    return 'core';
  }
  return getEffectiveWebGPUFeatureLevel('compatibility', deviceFeatures);
}

export class WebGPUAdapter extends Adapter {
  /** type of device's created by this adapter */
  readonly type: WebGPUDevice['type'] = 'webgpu';

  isSupported(): boolean {
    // Check if WebGPU is available
    return Boolean(typeof navigator !== 'undefined' && navigator.gpu);
  }

  isDeviceHandle(handle: unknown): boolean {
    if (typeof GPUDevice !== 'undefined' && handle instanceof GPUDevice) {
      return true;
    }

    // TODO - WebGPU does not yet seem to have a stable in-browser API, so we "sniff" for members instead
    if ((handle as any)?.queue) {
      return true;
    }

    return false;
  }

  async create(props: DeviceProps): Promise<WebGPUDevice> {
    return await this._create(props, true);
  }

  private async _create(
    props: DeviceProps,
    allowImmediateLossRetry: boolean
  ): Promise<WebGPUDevice> {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      throw new Error(
        'navigator.gpu is unavailable. WebGPU requires a supported browser and a secure context.'
      );
    }
    if (typeof navigator.gpu.requestAdapter !== 'function') {
      throw new Error('navigator.gpu.requestAdapter is unavailable.');
    }

    const requestedFeatureLevel = getWebGPUFeatureLevel(props);
    const requestAdapterOptions = getWebGPURequestAdapterOptions(props);
    let adapter: GPUAdapter | null;
    try {
      adapter = await this.requestGPUAdapter(requestAdapterOptions);
    } catch (error) {
      throw new Error('navigator.gpu.requestAdapter() failed', {cause: error});
    }

    if (!adapter) {
      // Browsers can expose navigator.gpu with acceleration disabled or a blocklisted GPU.
      // No device or canvas context has been created, so another backend can use the canvas.
      throw Object.assign(
        new Error(
          'navigator.gpu.requestAdapter() returned null. No matching WebGPU adapter is available.'
        ),
        {
          code: allowImmediateLossRetry ? WEBGPU_ADAPTER_UNAVAILABLE : WEBGPU_STARTUP_LOSS
        }
      );
    }

    const adapterInfo = await getWebGPUAdapterInfo(adapter);
    // log.probe(2, 'Adapter available', adapterInfo)();

    const deviceDescriptor: GPUDeviceDescriptor = {};

    const requiredFeatures = getRequiredWebGPUFeatures(
      adapter.features,
      requestedFeatureLevel,
      props.optionalFeatures
    );
    if (requiredFeatures.length > 0) {
      deviceDescriptor.requiredFeatures = requiredFeatures;
    }

    // Explicit limits override adapter maximums.
    const requiredLimits = {
      ...(requestedFeatureLevel === 'core-max' || requestedFeatureLevel === 'compatibility-max'
        ? getRequiredWebGPULimits(adapter.limits)
        : {}),
      ...props.requiredLimits
    };
    if (Object.keys(requiredLimits).length > 0) {
      deviceDescriptor.requiredLimits = requiredLimits;
    }

    let gpuDevice: GPUDevice;
    try {
      gpuDevice = await adapter.requestDevice(deviceDescriptor);
    } catch (error) {
      throw new Error('GPUAdapter.requestDevice() failed', {cause: error});
    }

    const immediateLoss = await getImmediateDeviceLoss(gpuDevice);
    if (immediateLoss) {
      gpuDevice.destroy();
      if (allowImmediateLossRetry && immediateLoss.reason !== 'destroyed') {
        log.warn('WebGPU device was returned already lost; retrying with a fresh adapter')();
        return await this._create(props, false);
      }
      const error = new Error(
        `WebGPU device was returned already lost${immediateLoss.message ? `: ${immediateLoss.message}` : ''}`,
        {cause: immediateLoss}
      );
      // Only unintentional loss can exhaust the pre-canvas retry.
      throw immediateLoss.reason === 'destroyed'
        ? error
        : Object.assign(error, {code: WEBGPU_STARTUP_LOSS});
    }

    // log.probe(1, 'GPUDevice available')();

    log.groupCollapsed(1, 'WebGPUDevice created')();
    try {
      let device: WebGPUDevice | undefined;
      try {
        const {WebGPUDevice} = await import('./webgpu-device');
        const featureLevel = getEffectiveWebGPUFeatureLevel(
          requestedFeatureLevel,
          gpuDevice.features
        );
        const deviceProps = {...props, featureLevel};
        device = new WebGPUDevice(deviceProps, gpuDevice, adapter, adapterInfo);
        const canvasContextProps = WebGPUDevice.getCanvasContextProps(deviceProps);
        if (canvasContextProps) {
          device.initializeCanvasContext(canvasContextProps);
        }
      } catch (error) {
        if (device) {
          device.destroy();
          throw new Error('WebGPU canvas initialization failed', {cause: error});
        }
        gpuDevice.destroy();
        throw new Error('WebGPU wrapper initialization failed', {cause: error});
      }
      log.probe(
        1,
        'Device created. For more info, set chrome://flags/#enable-webgpu-developer-features'
      )();
      log.table(1, device.info)();
      return device;
    } finally {
      log.groupEnd(1)();
    }
  }

  /**
   * Wraps an application-created GPUDevice, keeping its requested limits and features.
   * @note Set ownsHandle to true to transfer destruction of a newly attached GPUDevice to luma.gl.
   * @note Returns the existing wrapper if the GPUDevice is already attached or luma-created.
   */
  async attach(handle: GPUDevice | WebGPUDevice, props: DeviceProps = {}): Promise<WebGPUDevice> {
    const {WebGPUDevice} = await import('./webgpu-device');
    if (handle instanceof WebGPUDevice) {
      return handle;
    }
    if (!this.isDeviceHandle(handle)) {
      throw new Error('Invalid GPUDevice');
    }
    const existingDevice = WebGPUDevice.getDeviceFromHandle(handle);
    if (existingDevice) {
      return existingDevice;
    }

    const immediateLoss = await getImmediateDeviceLoss(handle);
    if (immediateLoss) {
      throw new Error('WebGPU device is already lost', {cause: immediateLoss});
    }

    // Another attach may have completed while the loss check yielded. Construction
    // below is synchronous, so rechecking here gives every caller the same wrapper.
    const attachedDevice = WebGPUDevice.getDeviceFromHandle(handle);
    if (attachedDevice) {
      return attachedDevice;
    }

    // GPUDevice has no reference to its GPUAdapter, only to the adapter info
    const adapterInfo = handle.adapterInfo || ({} as GPUAdapterInfo);
    const featureLevel = getAttachedWebGPUFeatureLevel(props.featureLevel, handle.features);
    const deviceProps = {...props, featureLevel, _handle: handle};
    const device = new WebGPUDevice(deviceProps, handle, null, adapterInfo, false);

    const canvasContextProps = WebGPUDevice.getCanvasContextProps(deviceProps);
    if (canvasContextProps) {
      try {
        device.initializeCanvasContext(canvasContextProps);
      } catch (error) {
        device.destroy();
        throw new Error('WebGPU canvas initialization failed', {cause: error});
      }
    }
    return device;
  }

  /** Requests a fresh native adapter for every device creation. */
  protected requestGPUAdapter(
    requestAdapterOptions: GPURequestAdapterOptions
  ): Promise<GPUAdapter | null> {
    return navigator.gpu.requestAdapter(requestAdapterOptions);
  }
}

export const webgpuAdapter = new WebGPUAdapter();

/** Reads adapter metadata without making optional metadata support creation-critical. */
export async function getWebGPUAdapterInfo(adapter: GPUAdapter): Promise<GPUAdapterInfo> {
  try {
    return (
      adapter.info ||
      // @ts-ignore Legacy Chromium API.
      (await adapter.requestAdapterInfo?.()) ||
      ({} as GPUAdapterInfo)
    );
  } catch (error) {
    log.warn('WebGPU adapter metadata is unavailable', error)();
    return {} as GPUAdapterInfo;
  }
}

/** Detects an already-lost device without delaying normal device creation. */
async function getImmediateDeviceLoss(device: GPUDevice): Promise<GPUDeviceLostInfo | null> {
  return await Promise.race([device.lost, Promise.resolve(null)]);
}
