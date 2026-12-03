// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';

export type RayTracingDebugView =
  | 'color'
  | 'normal'
  | 'cameraDistance'
  | 'identity'
  | 'history'
  | 'variance';

/** Implementation support, independent of per-scene allocation and capacity limits. */
export function getRayTracingSceneCapabilities(device: Pick<Device, 'type'>) {
  return {
    supported: device.type === 'webgpu',
    backend: 'webgpu-compute' as const,
    hardwareRayTracing: false as const,
    analyticPrimitives: ['sphere'] as const,
    meshTopology: 'triangle-list' as const,
    materialTextures: true as const,
    alphaModes: ['OPAQUE', 'MASK'] as const,
    scalarAlphaMask: true as const,
    texturedAlphaMask: true as const,
    scalarMetallicRoughness: true as const,
    transport: {
      maximumDiffuseBounces: 8,
      modes: ['diffuse', 'pbr'] as const,
      specular: true as const,
      transmission: true as const,
      explicitEmitterSampling: true as const,
      emitterSelection: ['uniform', 'power'] as const
    },
    guidedSpatialDenoising: true as const,
    debugViews: ['color', 'normal', 'cameraDistance', 'identity', 'history', 'variance'] as const,
    gpuStageTiming: false as const
  };
}

export type RayTracingSceneCapabilities = ReturnType<typeof getRayTracingSceneCapabilities>;
