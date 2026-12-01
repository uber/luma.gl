// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer, type Device, Texture, type BufferLayout} from '@luma.gl/core/api';
import {Matrix4} from '@math.gl/core/matrix';
import {GroupNode} from '../../scenegraph/group-node';
import {type SkinBinding} from '../../scenegraph/controllers/skin-controller';
import {AnimationClip} from './animation-clip';
import {AnimationTrack, type AnimationBinding} from './animation-track';
import {AnimationMixer} from './animation-mixer';
import {type ScenegraphAnimator, type ScenegraphAnimationClip} from './scenegraph-animator';
import {makeNodeAnimationBinding} from '../../scenegraph/node-animation-binding';
import {updateSkinJointMatrices} from './skin';
import {
  getScenegraphGPUAnimationFrameStride,
  getScenegraphGPUAnimationFrames,
  type ScenegraphGPUAnimationLayout
} from './scenegraph-gpu-animation-layout';

/** Storage and instance attributes for one primitive using the GPU animation shader module. */
export class ScenegraphGPUAnimationResources {
  readonly animationFrames: Buffer | Texture;
  readonly animationFrameValues: Float32Array;
  readonly animationFrameStride: number;
  readonly animationParameters: Float32Array;
  readonly animationParameterBuffer: Buffer;
  readonly animationBlend: Float32Array;
  readonly animationBlendBuffer: Buffer;

  constructor(
    device: Device,
    readonly layout: ScenegraphGPUAnimationLayout,
    readonly animationJointCount: number,
    readonly morphTargetCount: number,
    capacity = 1,
    id = 'scenegraph-animation'
  ) {
    this.animationFrameStride = getScenegraphGPUAnimationFrameStride(
      animationJointCount,
      morphTargetCount
    );
    this.animationFrameValues = new Float32Array(layout.frameCount * this.animationFrameStride * 4);
    this.animationParameters = new Float32Array(capacity * 4);
    this.animationBlend = new Float32Array(capacity * 4);
    this.animationFrames = createScenegraphGPUAnimationStorage(
      device,
      `${id}-frames`,
      this.animationFrameValues,
      this.animationFrameStride,
      layout.frameCount
    );
    try {
      this.animationParameterBuffer = device.createBuffer({
        id: `${id}-instanceAnimationFrames`,
        data: this.animationParameters,
        usage: Buffer.VERTEX | Buffer.COPY_DST
      });
      try {
        this.animationBlendBuffer = device.createBuffer({
          id: `${id}-instanceAnimationBlend`,
          data: this.animationBlend,
          usage: Buffer.VERTEX | Buffer.COPY_DST
        });
      } catch (error) {
        this.animationParameterBuffer.destroy();
        throw error;
      }
    } catch (error) {
      this.animationFrames.destroy();
      throw error;
    }
  }

  /** Shader options for the shared GPU animation module. */
  get defines(): Record<string, boolean | number> {
    return {
      HAS_GPU_CROWD_ANIMATION: true,
      CROWD_ANIMATION_FRAME_STRIDE: this.animationFrameStride
    };
  }

  get bindings(): {gpuAnimationFrames: Buffer | Texture} {
    return {gpuAnimationFrames: this.animationFrames};
  }

  /** Vertex attributes consumed by the GPU animation shader module. */
  get attributes(): Record<string, Buffer> {
    return {
      instanceAnimationFrames: this.animationParameterBuffer,
      instanceAnimationBlend: this.animationBlendBuffer
    };
  }

  get bufferLayout(): BufferLayout[] {
    return [
      {name: 'instanceAnimationFrames', format: 'float32x4', stepMode: 'instance'},
      {name: 'instanceAnimationBlend', format: 'float32x4', stepMode: 'instance'}
    ];
  }

  /** Uploads the baked atlas after sampling has finished. */
  upload(): void {
    if (this.animationFrames instanceof Buffer) {
      this.animationFrames.write(this.animationFrameValues);
    } else {
      this.animationFrames.writeData(this.animationFrameValues, {
        width: this.animationFrameStride,
        height: this.layout.frameCount
      });
    }
  }

  destroy(): void {
    this.animationParameterBuffer.destroy();
    this.animationBlendBuffer.destroy();
    this.animationFrames.destroy();
  }
}

/** Stores RGBA float data in the format used by the GPU animation shader on each backend. */
export function createScenegraphGPUAnimationStorage(
  device: Device,
  id: string,
  values: Float32Array,
  width: number,
  height: number
): Buffer | Texture {
  if (device.type === 'webgpu') {
    return device.createBuffer({id, data: values, usage: Buffer.STORAGE | Buffer.COPY_DST});
  }
  const texture = device.createTexture({
    id,
    format: 'rgba32float',
    width,
    height,
    usage: Texture.SAMPLE | Texture.COPY_DST,
    sampler: {minFilter: 'nearest', magFilter: 'nearest', mipmapFilter: 'nearest'}
  });
  try {
    texture.writeData(values, {width, height});
    return texture;
  } catch (error) {
    texture.destroy();
    throw error;
  }
}

/** A primitive's source pose and writable atlas. The caller retains resource ownership. */
export type ScenegraphGPUAnimationTarget = {
  node: GroupNode;
  resources: ScenegraphGPUAnimationResources;
  /** Keep authored model placement and apply only the motion relative to the bind pose. */
  relativeToBindPose?: boolean;
};

export type ScenegraphGPUAnimationBakeProps = {
  scenes: readonly GroupNode[];
  clips: readonly AnimationClip[];
  layout: ScenegraphGPUAnimationLayout;
  targets: readonly ScenegraphGPUAnimationTarget[];
  skins?: readonly SkinBinding[];
};

/** Keep visibility, interaction, and arbitrary property tracks in the live CPU mixer. */
export function getScenegraphGPUPlaybackClip(clip: AnimationClip): AnimationClip {
  return new AnimationClip({
    name: clip.name,
    duration: clip.duration,
    tracks: clip.tracks.filter(track => !track.binding.poseTarget)
  });
}

/** Updates GPU frame selection from the caller's existing animator. */
export type ScenegraphGPUAnimationPlayback = (
  animator: Pick<ScenegraphAnimator<ScenegraphAnimationClip>, 'activeClip' | 'getAnimations'>
) => void;

/** Bakes resolved pose tracks and returns the GPU frame-selection update. */
export function bakeScenegraphGPUAnimation({
  scenes,
  clips,
  layout,
  targets,
  skins = []
}: ScenegraphGPUAnimationBakeProps): ScenegraphGPUAnimationPlayback {
  const poseNodes = new Map<GroupNode, GroupNode>();
  const clone = (source: GroupNode): GroupNode => {
    const existing = poseNodes.get(source);
    if (existing) return existing;
    const pose = new GroupNode({id: source.id});
    poseNodes.set(source, pose);
    resetPose(source, pose);
    for (const child of source.children) {
      if (child instanceof GroupNode) pose.add(clone(child));
    }
    return pose;
  };
  const poseScenes = scenes.map(clone);
  const bindMatrices = collectWorldMatrices(poseScenes);
  const poseTargets = targets.map(({node, resources, relativeToBindPose}) => {
    const pose = poseNodes.get(node);
    // Targets are resolved members of the supplied scene hierarchy.
    assert(pose && resources.layout === layout);
    const skin = skins.find(candidate => candidate.node === node);
    // A primitive cannot use more joints than fit in its allocated atlas.
    assert(
      !skin || !resources.animationJointCount || skin.joints.length <= resources.animationJointCount
    );
    const joints = skin?.joints.map(clone);
    return {
      pose,
      resources,
      inverseBind: relativeToBindPose ? new Matrix4(bindMatrices.get(pose)).invert() : null,
      joints,
      inverseBindMatrices: skin?.inverseBindMatrices
    };
  });
  try {
    const mixer = new AnimationMixer();
    const bindings = new Map<AnimationBinding, AnimationBinding>();
    for (const clip of layout.clips) {
      mixer.stopAllAction();
      for (const [source, pose] of poseNodes) resetPose(source, pose);
      const sourceClip = clips.find(candidate => candidate.name === clip.name);
      // The baked layout and the resolved clips must describe the same named animations.
      assert(sourceClip);
      const tracks = sourceClip.tracks.flatMap(track => {
        const target = track.binding.poseTarget;
        const pose = target && poseNodes.get(target.node);
        if (!pose || !target) return [];
        let binding = bindings.get(track.binding);
        if (!binding) {
          binding = makeNodeAnimationBinding(pose, target.property, {id: track.binding.id});
          bindings.set(track.binding, binding);
        }
        return [new AnimationTrack({...track, binding})];
      });
      const action = mixer
        .clipAction(
          new AnimationClip({
            name: clip.name,
            duration: clip.duration,
            tracks
          })
        )
        .setLoop('once', 1)
        .play();

      for (let frame = 0; frame < clip.frameCount; frame++) {
        action.setTime(Math.min(frame / layout.sampleRate, clip.duration));
        mixer.update(0);
        const matrices = collectWorldMatrices(poseScenes);
        for (const {pose, resources, inverseBind, joints, inverseBindMatrices} of poseTargets) {
          const offset = (clip.frameOffset + frame) * resources.animationFrameStride * 4;
          const values = resources.animationFrameValues;
          const world = matrices.get(pose)!;
          values.set(inverseBind ? new Matrix4(inverseBind).multiplyRight(world) : world, offset);
          if (joints && resources.animationJointCount) {
            updateSkinJointMatrices({
              joints,
              meshNode: pose,
              worldMatrices: matrices,
              inverseBindMatrices,
              target: values.subarray(offset + 16, offset + 16 + joints.length * 16)
            });
          }
          const weights = pose.userData['morphWeights'] as readonly number[] | undefined;
          const weightOffset = offset + 16 + resources.animationJointCount * 16;
          for (let index = 0; index < resources.morphTargetCount; index++) {
            values[weightOffset + index * 4] = weights?.[index] ?? 0;
          }
        }
      }
    }
    for (const {resources} of targets) resources.upload();
  } finally {
    for (const pose of poseNodes.values()) pose.destroy();
  }
  const resources = targets.map(target => target.resources);
  const clipsByName = new Map(layout.clips.map(clip => [clip.name, clip]));
  return animator => updateScenegraphGPUAnimation(animator, layout, clipsByName, resources);
}

/** Updates one scene's frame addresses from the existing scenegraph playback clock. */
function updateScenegraphGPUAnimation(
  animator: Pick<ScenegraphAnimator<ScenegraphAnimationClip>, 'activeClip' | 'getAnimations'>,
  layout: ScenegraphGPUAnimationLayout,
  clipsByName: ReadonlyMap<string, ScenegraphGPUAnimationLayout['clips'][number]>,
  resources: readonly ScenegraphGPUAnimationResources[]
): void {
  const actions = animator
    .getAnimations()
    .filter(animation => animation.action.shouldApply && animation.action.weight > 0);
  // The shader samples one clip or a crossfade between two clips.
  assert(actions.length <= 2);
  const primary = actions.find(animation => animation.name === animator.activeClip) || actions[0];
  const primaryLayout = (primary && clipsByName.get(primary.name)) || layout.clips[0];
  const secondary = actions.find(animation => animation !== primary);
  const secondaryLayout = secondary && clipsByName.get(secondary.name);
  const frames = getScenegraphGPUAnimationFrames(
    primaryLayout,
    primary?.action.time || 0,
    layout.sampleRate
  );
  const secondaryFrames =
    secondaryLayout && secondary
      ? getScenegraphGPUAnimationFrames(secondaryLayout, secondary.action.time, layout.sampleRate)
      : [0, 0, 0];
  const totalWeight = (primary?.action.weight || 0) + (secondary?.action.weight || 0);
  for (const resource of resources) {
    resource.animationParameters.set([...frames, primary?.action.weight || 1]);
    resource.animationBlend.set([
      ...secondaryFrames,
      secondaryLayout && secondary && totalWeight > 0 ? secondary.action.weight / totalWeight : 0
    ]);
    resource.animationParameterBuffer.write(resource.animationParameters);
    resource.animationBlendBuffer.write(resource.animationBlend);
  }
}

function resetPose(source: GroupNode, target: GroupNode): void {
  target.setProps({
    position: Array.from(source.position),
    rotation: Array.from(source.rotation),
    scale: Array.from(source.scale),
    matrix: Array.from(source.matrix)
  });
  target.userData['morphWeights'] = source.userData['morphWeights'];
}

function collectWorldMatrices(scenes: readonly GroupNode[]): Map<GroupNode, Matrix4> {
  const matrices = new Map<GroupNode, Matrix4>();
  for (const scene of scenes) {
    scene.preorderTraversal((node, {worldMatrix}) => {
      if (node instanceof GroupNode) matrices.set(node, worldMatrix);
    });
  }
  return matrices;
}
