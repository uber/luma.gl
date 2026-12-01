// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';

/** Optional one-time animation baking followed by GPU vertex-stage sampling. */
export type ScenegraphGPUAnimationOptions = {
  /** Enables GPU sampling without changing the established CPU-animation default. */
  enabled?: boolean;
  /** Number of baked poses per second. Defaults to 30. */
  sampleRate?: number;
  /** Maximum combined baked frames before gracefully retaining CPU animation. Defaults to 8192. */
  maxFrames?: number;
  /** Maximum estimated GPU atlas bytes across primitives. Defaults to 64 MiB. */
  maxBytes?: number;
};

/** Runtime diagnostics for baked skeletal and morph playback. */
export type ScenegraphGPUAnimationStats = {
  mode: 'cpu' | 'gpu';
  sampleRate?: number;
  frameCount: number;
  clipCount: number;
  morphGroupCount: number;
  /** Conservative GPU atlas byte estimate; CPU staging requires the same amount again. */
  estimatedByteLength: number;
  /** Present only when an explicitly requested GPU path retained CPU playback. */
  fallbackReason?: ScenegraphGPUAnimationFallbackReason;
};

/** One named clip stored inside a shared frame-address space. */
export type ScenegraphGPUAnimationClip = {
  name: string;
  duration: number;
  frameOffset: number;
  frameCount: number;
};

/** Immutable baked-frame layout shared by all actor draw groups. */
export type ScenegraphGPUAnimationLayout = {
  sampleRate: number;
  frameCount: number;
  clips: readonly ScenegraphGPUAnimationClip[];
};

/** Reason an explicitly requested baked animation path retained CPU playback. */
export type ScenegraphGPUAnimationFallbackReason =
  | 'disabled'
  | 'no-animations'
  | 'invalid-options'
  | 'invalid-animation'
  | 'frame-budget'
  | 'byte-budget'
  | 'texture-limit'
  | 'buffer-limit'
  | 'unsupported-scene';

/** Allocation preflight, before scenegraph construction creates any baked resources. */
export type ScenegraphGPUAnimationPlan = {
  layout: ScenegraphGPUAnimationLayout | null;
  estimatedByteLength: number;
  fallbackReason?: ScenegraphGPUAnimationFallbackReason;
};

type ScenegraphGPUAnimationDevice = Pick<Device, 'type' | 'limits'>;

/** Baked pose configuration passed by a scene adapter to its primitive model factory. */
export type ScenegraphGPUAnimationModelOptions = {
  layout: ScenegraphGPUAnimationLayout;
  jointCount: number;
};

/** Inputs resolved by the caller before allocating a frame atlas. */
export type ScenegraphGPUAnimationClipTiming = {name: string; duration: number};
export type ScenegraphGPUAnimationPrimitiveLayout = {
  jointCount: number;
  morphTargetCount: number;
  count?: number;
};

/** Bounds GPU atlases and their CPU staging arrays before any allocation. */
export function planScenegraphGPUAnimation(
  timings: readonly ScenegraphGPUAnimationClipTiming[],
  primitives: readonly ScenegraphGPUAnimationPrimitiveLayout[],
  options: ScenegraphGPUAnimationOptions = {},
  device?: ScenegraphGPUAnimationDevice
): ScenegraphGPUAnimationPlan {
  const reject = (
    fallbackReason: ScenegraphGPUAnimationFallbackReason,
    estimatedByteLength = 0
  ): ScenegraphGPUAnimationPlan => ({layout: null, estimatedByteLength, fallbackReason});
  if (options.enabled === false) {
    return reject('disabled');
  }
  if (!timings.length) {
    return reject('no-animations');
  }

  const sampleRate = options.sampleRate ?? 30;
  const maxFrames = options.maxFrames ?? 8192;
  const maxBytes = options.maxBytes ?? 64 * 1024 * 1024;
  if (
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isSafeInteger(maxFrames) ||
    maxFrames <= 0 ||
    !Number.isSafeInteger(maxBytes) ||
    maxBytes <= 0
  ) {
    return reject('invalid-options');
  }

  if (new Set(timings.map(timing => timing.name)).size !== timings.length) {
    return reject('unsupported-scene');
  }
  let frameCount = 0;
  const clips: ScenegraphGPUAnimationClip[] = [];
  for (const {name, duration} of timings) {
    if (!Number.isFinite(duration) || duration < 0) {
      return reject('invalid-animation');
    }
    const clipFrameCount = Math.max(1, Math.ceil(duration * sampleRate) + 1);
    if (!Number.isSafeInteger(clipFrameCount) || frameCount + clipFrameCount > maxFrames) {
      return reject('frame-budget');
    }
    clips.push({
      name,
      duration,
      frameOffset: frameCount,
      frameCount: clipFrameCount
    });
    frameCount += clipFrameCount;
  }

  let estimatedByteLength = 0;
  let maximumAtlasByteLength = 0;
  let maximumFrameStride = 0;
  for (const {jointCount, morphTargetCount, count = 1} of primitives) {
    if (
      !Number.isSafeInteger(jointCount) ||
      jointCount < 0 ||
      !Number.isSafeInteger(morphTargetCount) ||
      morphTargetCount < 0 ||
      !Number.isSafeInteger(count) ||
      count < 1
    ) {
      return reject('invalid-options');
    }
    const frameStride = getScenegraphGPUAnimationFrameStride(jointCount, morphTargetCount);
    const atlasByteLength = frameCount * frameStride * 16;
    maximumFrameStride = Math.max(maximumFrameStride, frameStride);
    maximumAtlasByteLength = Math.max(maximumAtlasByteLength, atlasByteLength);
    estimatedByteLength += atlasByteLength * count;
  }
  if (!Number.isSafeInteger(estimatedByteLength) || estimatedByteLength > maxBytes) {
    return reject('byte-budget', estimatedByteLength);
  }
  if (device?.type === 'webgpu') {
    if (
      maximumAtlasByteLength >
      Math.min(device.limits.maxBufferSize, device.limits.maxStorageBufferBindingSize)
    ) {
      return reject('buffer-limit', estimatedByteLength);
    }
  } else if (
    device &&
    (maximumFrameStride > device.limits.maxTextureDimension2D ||
      frameCount > device.limits.maxTextureDimension2D)
  ) {
    return reject('texture-limit', estimatedByteLength);
  }

  return {layout: {sampleRate, frameCount, clips}, estimatedByteLength};
}

/** Number of RGBA texels per pose, shared by WebGPU buffers and WebGL textures. */
export function getScenegraphGPUAnimationFrameStride(
  jointCount: number,
  morphTargetCount: number
): number {
  return 4 + jointCount * 4 + morphTargetCount;
}

/** Resolves adjacent baked frames while retaining interpolation on the GPU. */
export function getScenegraphGPUAnimationFrames(
  clip: ScenegraphGPUAnimationClip,
  time: number,
  sampleRate: number
): readonly [number, number, number] {
  const frame = Math.min(Math.max(time, 0) * sampleRate, clip.frameCount - 1);
  const firstFrame = Math.floor(frame);
  const secondFrame = Math.min(firstFrame + 1, clip.frameCount - 1);
  return [clip.frameOffset + firstFrame, clip.frameOffset + secondFrame, frame - firstFrame];
}
