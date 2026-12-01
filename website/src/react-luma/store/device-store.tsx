import {create} from 'zustand';

import {luma, Device, type DeviceProps} from '@luma.gl/core/api';
import {webgl2Adapter} from '@luma.gl/core/webgl';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {
  installCpuHotspotProfilerApi,
  updateCpuHotspotProfilerTargets
} from '../debug/luma-cpu-hotspot-profiler';
import {getErrorMessage, logError} from '../utils/error-utils';

const DEVICE_TYPE_STORAGE_KEY = 'luma-device-type';
const DEFAULT_DEVICE_TYPE: DeviceType = 'webgpu-core';
const FALLBACK_DEVICE_TYPE_ORDER: DeviceType[] = ['webgpu-core', 'webgpu-compatibility', 'webgl'];

export type DeviceType = 'webgl' | 'webgpu-core' | 'webgpu-core-max' | 'webgpu-compatibility';
export type CanvasContextProfile = 'default' | 'high-dynamic-range';
export type CompatibilityFeatureLevel = 'compatibility' | 'compatibility-max';
type WebGPUFeatureLevel = 'core' | 'core-max' | CompatibilityFeatureLevel;
type DeviceRequest = (
  | {type: 'webgl'}
  | {type: 'webgpu'; featureLevel: WebGPUFeatureLevel; xrCompatible?: boolean}
) & {canvasContextProfile?: CanvasContextProfile};
type DeviceCacheKey =
  `${'webgl' | WebGPUFeatureLevel}:${CanvasContextProfile}${'' | ':xr-compatible'}`;

const WEBGPU_FEATURE_LEVELS = {
  'webgpu-core': 'core',
  'webgpu-core-max': 'core-max'
} as const satisfies Partial<Record<DeviceType, NonNullable<DeviceProps['featureLevel']>>>;

export type Store = {
  device?: Device;
  presentationDevice?: Device;
  deviceType?: DeviceType;
  deviceError?: any;
  presentationDeviceError?: any;
  setDeviceType: (type: any) => Promise<void>;
};

let cachedDevice: Partial<Record<DeviceCacheKey, Promise<Device>>> = {};
let cachedPresentationDevice: Partial<Record<DeviceType, Promise<Device>>> = {};
let cachedDeviceAvailability: Partial<Record<DeviceType, Promise<boolean>>> = {};
let deviceRequestGeneration = 0;

let cachedContainer: HTMLDivElement | undefined;
export function getCanvasContainer() {
  if (!cachedContainer) {
    cachedContainer = document.createElement('div');
    cachedContainer.style.display = 'none';
    document.body.appendChild(cachedContainer);
  }
  return cachedContainer;
}

export function createDevice(tab: DeviceType): Promise<Device> {
  return createRequestedDevice(getDeviceRequest(tab));
}

export async function createRequestedDevice(request: DeviceRequest): Promise<Device> {
  const {type, canvasContextProfile = 'default', ...deviceProps} = request;
  const resolvedCanvasContextProfile = resolveCanvasContextProfile(type, canvasContextProfile);
  const featureLevel = request.type === 'webgpu' ? request.featureLevel : 'webgl';
  const xrCompatible = request.type === 'webgpu' && request.xrCompatible;
  const cacheKey: DeviceCacheKey = `${featureLevel}:${resolvedCanvasContextProfile}${xrCompatible ? ':xr-compatible' : ''}`;
  cachedDevice[cacheKey] ||= (async () => {
    const device = await luma.createDevice({
      adapters: [webgl2Adapter, webgpuAdapter],
      ...deviceProps,
      type,
      debugGPUTime: true,
      createCanvasContext: {
        container: getCanvasContainer(),
        alphaMode: 'opaque',
        ...(isHighDynamicRangeCaptureRequested()
          ? {pixelSizeSource: 'css-dpr' as const}
          : {}),
        ...(resolvedCanvasContextProfile === 'high-dynamic-range'
          ? {
              colorFormat: 'rgba16float' as const,
              colorSpace: 'display-p3' as const,
              toneMapping: 'extended' as const
            }
          : {})
      }
    });

    validateCreatedDevice(request, device);
    return device;
  })().catch(error => {
    delete cachedDevice[cacheKey];
    throw error;
  });

  try {
    return await cachedDevice[cacheKey]!;
  } catch (error) {
    if (resolvedCanvasContextProfile === 'high-dynamic-range') {
      logError(`Failed to create ${type} HDR canvas; falling back to standard presentation`, error);
      return await createRequestedDevice({...request, canvasContextProfile: 'default'});
    }
    throw error;
  }
}

export async function createPresentationDevice(type: DeviceType): Promise<Device> {
  if (type !== 'webgl') {
    return await createDevice(type);
  }

  if (typeof OffscreenCanvas === 'undefined') {
    throw new Error('Presentation devices require OffscreenCanvas support');
  }

  cachedPresentationDevice[type] ||= (async () => {
    const device = await luma.createDevice({
      adapters: [webgl2Adapter, webgpuAdapter],
      type: 'webgl',
      debugGPUTime: true,
      createCanvasContext: {
        canvas: new OffscreenCanvas(1, 1),
        width: 1,
        height: 1,
        autoResize: false,
        useDevicePixels: false,
        alphaMode: 'opaque'
      }
    });

    return device;
  })().catch(error => {
    delete cachedPresentationDevice[type];
    throw error;
  });

  return await cachedPresentationDevice[type]!;
}

function getStoredDeviceType(): DeviceType | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }

  const storedDeviceType = window.localStorage.getItem(DEVICE_TYPE_STORAGE_KEY);
  return isDeviceType(storedDeviceType)
    ? storedDeviceType
    : undefined;
}

export async function canCreateDeviceType(type: DeviceType): Promise<boolean> {
  cachedDeviceAvailability[type] ||= (async () => {
    try {
      await createDevice(type);
      return true;
    } catch {
      return false;
    }
  })();

  return await cachedDeviceAvailability[type]!;
}

export async function getPreferredAvailableDeviceType(
  preferredTypes: DeviceType[]
): Promise<DeviceType | undefined> {
  for (const deviceType of preferredTypes) {
    if (await canCreateDeviceType(deviceType)) {
      return deviceType;
    }
  }

  return undefined;
}

export const useStore = create<Store>(set => ({
  deviceType: undefined,
  deviceError: undefined,
  presentationDeviceError: undefined,
  device: undefined,
  presentationDevice: undefined,
  setDeviceType: async deviceType => {
    if (!(await canCreateDeviceType(deviceType))) {
      const currentDeviceType = useStore.getState().deviceType;
      const fallbackDeviceType = await getPreferredAvailableDeviceType(
        FALLBACK_DEVICE_TYPE_ORDER.filter(type => type !== deviceType)
      );
      if (fallbackDeviceType && fallbackDeviceType !== currentDeviceType) {
        await useStore.getState().setDeviceType(fallbackDeviceType);
      }
      return;
    }

    const requestGeneration = ++deviceRequestGeneration;
    set(() => ({
      deviceType,
      deviceError: undefined,
      device: undefined,
      presentationDeviceError: undefined,
      presentationDevice: undefined
    }));

    let deviceError;
    let device;
    let presentationDeviceError;
    let presentationDevice;
    try {
      device = await createDevice(deviceType);
    } catch (error) {
      deviceError = getErrorMessage(error);
      logError(`Failed to create ${deviceType} device`, error);
    }
    try {
      presentationDevice = await createPresentationDevice(deviceType);
    } catch (error) {
      presentationDeviceError = getErrorMessage(error);
      logError(`Failed to create ${deviceType} presentation device`, error);
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DEVICE_TYPE_STORAGE_KEY, deviceType);
    }

    if (requestGeneration !== deviceRequestGeneration) {
      return;
    }

    installCpuHotspotProfilerApi();
    updateCpuHotspotProfilerTargets({device, presentationDevice});

    return set(() => ({
      deviceType,
      deviceError,
      device,
      presentationDeviceError,
      presentationDevice
    }));
  }
}));

async function initializeDeviceType(): Promise<void> {
  const storedDeviceType = getStoredDeviceType();
  const preferredDeviceTypes = [
    ...(storedDeviceType ? [storedDeviceType] : []),
    ...FALLBACK_DEVICE_TYPE_ORDER.filter(deviceType => deviceType !== storedDeviceType)
  ];
  const initialDeviceType =
    (await getPreferredAvailableDeviceType(preferredDeviceTypes)) || DEFAULT_DEVICE_TYPE;
  await useStore.getState().setDeviceType(initialDeviceType);
}

if (typeof window !== 'undefined') {
  void initializeDeviceType();
}

export function getDeviceRequest(
  tab: DeviceType,
  compatibilityFeatureLevel: CompatibilityFeatureLevel = 'compatibility'
): DeviceRequest {
  if (tab === 'webgl') {
    return {type: 'webgl'};
  }

  return {
    type: 'webgpu',
    featureLevel: tab === 'webgpu-compatibility' ? compatibilityFeatureLevel : WEBGPU_FEATURE_LEVELS[tab]
  };
}

function resolveCanvasContextProfile(
  type: DeviceRequest['type'],
  canvasContextProfile: CanvasContextProfile
): CanvasContextProfile {
  const captureRequestsHighDynamicRange = isHighDynamicRangeCaptureRequested();
  const supportsHighDynamicRange =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(dynamic-range: high)').matches;
  return canvasContextProfile === 'high-dynamic-range' &&
    type === 'webgpu' &&
    (supportsHighDynamicRange || captureRequestsHighDynamicRange)
    ? 'high-dynamic-range'
    : 'default';
}

function isHighDynamicRangeCaptureRequested(): boolean {
  return (
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('luma-hdr-capture') === '1'
  );
}

function validateCreatedDevice(request: DeviceRequest, device: Device): void {
  if (request.type === 'webgl') return;
  const {featureLevel} = request;
  const expectedLevel = featureLevel === 'compatibility-max' ? 'compatibility' : featureLevel;
  if (device.info.featureLevel !== expectedLevel) {
    throw new Error(`Requested ${featureLevel} WebGPU device, received ${device.info.featureLevel}`);
  }
}

function isDeviceType(type: string | null): type is DeviceType {
  return (
    type === 'webgl' ||
    type === 'webgpu-core' ||
    type === 'webgpu-core-max' ||
    type === 'webgpu-compatibility'
  );
}
