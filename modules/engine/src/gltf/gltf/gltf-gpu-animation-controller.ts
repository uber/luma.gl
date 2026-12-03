// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GLTFPostprocessed} from '../types/gltf-postprocessed-schema';
import {GroupNode, ModelNode} from '@luma.gl/engine/scenegraph';
import {Matrix4} from '@math.gl/core/matrix';
import type {GLTFAnimation} from './animations/animations';
import type {GLTFScenegraphs} from './create-scenegraph-from-gltf';
import type {GLTFCrowdGPUAnimationLayout} from './gltf-gpu-animation';
import {bakeScenegraphGPUAnimation} from '../../api/animation/scenegraph-gpu-animation';

/** Scene state that must remain on the CPU cannot depend on GPU-only animated transforms. */
export function canUseGLTFSceneGPUAnimation(
  gltf: GLTFPostprocessed,
  animations: readonly GLTFAnimation[]
): boolean {
  const parentIds = new Map<string, string[]>();
  const cpuNodeIds = new Set<string>();
  for (const node of gltf.nodes) {
    if (
      node.extensions?.['EXT_mesh_gpu_instancing'] ||
      node.scale?.some(value => value === 0) ||
      (node.matrix && new Matrix4(node.matrix).determinant() === 0)
    ) {
      return false;
    }
    if (
      node.camera ||
      typeof (node as typeof node & {light?: number}).light === 'number' ||
      node.extensions?.['KHR_lights_punctual']
    ) {
      cpuNodeIds.add(node.id);
    }
    for (const child of node.children || []) {
      const parents = parentIds.get(child.id) || [];
      parents.push(node.id);
      parentIds.set(child.id, parents);
    }
  }
  for (const nodeId of cpuNodeIds) {
    for (const parentId of parentIds.get(nodeId) || []) {
      cpuNodeIds.add(parentId);
    }
  }
  return !animations.some(animation =>
    animation.channels.some(
      channel =>
        channel.type === 'node' &&
        channel.path !== 'weights' &&
        channel.path !== 'visibility' &&
        cpuNodeIds.has(channel.targetNodeId)
    )
  );
}

/** Resolves imported primitives and delegates pose sampling to the scenegraph runtime. */
export function bindGLTFSceneGPUAnimation(
  scenegraphs: GLTFScenegraphs,
  layout: GLTFCrowdGPUAnimationLayout
): void {
  const reachableNodes = new Set<GroupNode>();
  for (const scene of scenegraphs.scenes) {
    scene.preorderTraversal(node => {
      if (node instanceof GroupNode) reachableNodes.add(node);
    });
  }
  const targets = [...reachableNodes].flatMap(node => {
    const mesh = node.userData['gltfMesh'];
    if (!(mesh instanceof GroupNode)) return [];
    return mesh.children.flatMap(modelNode =>
      modelNode instanceof ModelNode && modelNode.gpuAnimation
        ? [{node, resources: modelNode.gpuAnimation, relativeToBindPose: true}]
        : []
    );
  });
  const {animator} = scenegraphs;
  const updatePlayback = bakeScenegraphGPUAnimation({
    scenes: scenegraphs.scenes,
    clips: animator.getAnimations().map(animation => animation.sourceClip),
    skins: scenegraphs.skins.bindings,
    layout,
    targets
  });
  const update = () => updatePlayback(animator);
  update();
  animator.setUpdateHandler(update);
}
