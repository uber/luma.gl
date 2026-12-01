// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';
import type {GLTFPostprocessed} from '../types/gltf-postprocessed-schema';
import {
  planScenegraphGPUAnimation,
  type ScenegraphGPUAnimationOptions,
  type ScenegraphGPUAnimationLayout,
  type ScenegraphGPUAnimationPlan
} from '../../api/animation/scenegraph-gpu-animation-layout';

export type {
  ScenegraphGPUAnimationClip as GLTFCrowdGPUAnimationClip,
  ScenegraphGPUAnimationLayout as GLTFCrowdGPUAnimationLayout,
  ScenegraphGPUAnimationOptions as GLTFGPUAnimationOptions,
  ScenegraphGPUAnimationOptions as GLTFCrowdGPUAnimationOptions,
  ScenegraphGPUAnimationStats as GLTFGPUAnimationStats,
  ScenegraphGPUAnimationFallbackReason as GLTFGPUAnimationFallbackReason,
  ScenegraphGPUAnimationFallbackReason as GLTFCrowdGPUAnimationFallbackReason
} from '../../api/animation/scenegraph-gpu-animation-layout';
export {getScenegraphGPUAnimationFrames as getGLTFCrowdGPUAnimationFrames} from '../../api/animation/scenegraph-gpu-animation-layout';

/** Adapts source accessors and mesh layouts to the scenegraph atlas planner. */
export function planGLTFCrowdGPUAnimation(
  gltf: GLTFPostprocessed,
  options: ScenegraphGPUAnimationOptions,
  device?: Pick<Device, 'type' | 'limits'>
): ScenegraphGPUAnimationPlan {
  if (options.enabled === false || !gltf.animations?.length) {
    return planScenegraphGPUAnimation([], [], options, device);
  }
  const clips = gltf.animations.map((animation, animationIndex) => {
    let duration = 0;
    for (const sampler of animation.samplers || []) {
      for (const value of gltf.accessors[sampler.input]?.value || []) {
        const time = Number(value);
        if (!Number.isFinite(time) || time < 0) {
          return {name: animation.name || `Animation-${animationIndex}`, duration: NaN};
        }
        duration = Math.max(duration, time);
      }
    }
    return {name: animation.name || `Animation-${animationIndex}`, duration};
  });
  const jointsPerInstance = Math.max(0, ...(gltf.skins || []).map(skin => skin.joints.length));
  const meshReferenceCounts = new Map<string, number>();
  for (const node of gltf.nodes) {
    if (node.mesh) {
      meshReferenceCounts.set(node.mesh.id, (meshReferenceCounts.get(node.mesh.id) || 0) + 1);
    }
  }

  const primitives = gltf.meshes.flatMap(mesh =>
    mesh.primitives.map(primitive => ({
      jointCount:
        primitive.attributes['JOINTS_0'] && primitive.attributes['WEIGHTS_0']
          ? jointsPerInstance
          : 0,
      morphTargetCount: primitive.targets?.length || 0,
      count: Math.max(1, meshReferenceCounts.get(mesh.id) || 0)
    }))
  );
  return planScenegraphGPUAnimation(clips, primitives, options, device);
}

export function createGLTFCrowdGPUAnimationLayout(
  gltf: GLTFPostprocessed,
  options: ScenegraphGPUAnimationOptions = {}
): ScenegraphGPUAnimationLayout | null {
  return planGLTFCrowdGPUAnimation(gltf, options).layout;
}
