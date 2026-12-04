// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export {ScenegraphNode} from './scenegraph-node';

export {
  isScenegraphInteractionEnabled,
  getFirstScenegraphInteractionHit,
  ScenegraphInteractionManager
} from './scenegraph-interaction';

export type {
  ScenegraphInteractionKind,
  ScenegraphInteractionHit,
  ScenegraphInteractionEvent
} from './scenegraph-interaction';

export {SceneMetadata} from './scene-metadata';

export type {ScenegraphBounds} from './scenegraph-bounds';

export type {
  DepthSortedTraversalContext,
  DepthSortedTraversalOptions,
  GroupNodeProps
} from './group-node';

export {compareSceneDrawOrder, type SceneDrawOrder} from './scene-draw-order';
export {GroupNode, getScenegraphDepth} from './group-node';

export {GeometryNode, type GeometryNodeProps} from './geometry-node';

export type {
  ScenegraphTransformSource,
  ScenegraphTransformFrame,
  ScenegraphTransformBinding
} from './transform-source';

export type {ModelNodeProps} from './model-node';

export {ModelNode} from './model-node';

export {
  SkinController,
  createSkinJointPaletteResource,
  type SkinBinding,
  type SkinControllerProps
} from './controllers/skin-controller';

export {
  MaterialVariants,
  type MaterialVariant,
  type MaterialVariantBinding,
  type PrimitiveMaterialVariants,
  type MaterialVariantsProps
} from './controllers/material-variants';

export {
  BillboardController,
  type BillboardOrientation,
  type BillboardBinding,
  type BillboardDrawEntry,
  type BillboardControllerProps
} from './controllers/billboard-controller';

export {
  PunctualLightController,
  type PunctualLightBinding,
  type PunctualLightDefinition
} from './controllers/punctual-light-controller';

export {
  AreaLightController,
  type AreaLightDefinition,
  type AreaLightBinding,
  type AreaLightControllerProps
} from './controllers/area-light-controller';

export {
  AudioController,
  type AudioControllerOptions,
  type AudioDefinition,
  type AudioNodeBinding,
  type AudioEnvironmentDefinition,
  type AudioSourceProperties
} from './controllers/audio-controller';

export {JointController} from './controllers/joint-controller';

export type {
  ScenegraphJoint,
  ScenegraphJointLimit,
  ScenegraphJointDrive,
  ScenegraphJointAttachment,
  ResolvedScenegraphJoint
} from './controllers/joint-controller';

export {
  decomposePhysicsTransform,
  readPhysicsRotation,
  readPhysicsVector,
  transformPhysicsVector
} from './physics-transforms';

export type {PhysicsVector, PhysicsRotation} from './physics-transforms';

export {publishedTransforms} from './published-transforms';

export {setMorphWeights} from './controllers/morph-controller';

export type {MorphTargetState, MorphWeightState} from './controllers/morph-controller';

export {makeNodeAnimationBinding} from './node-animation-binding';

export type {NodeAnimationProperty} from './node-animation-binding';

export {Scenegraph, ScenegraphAsset, ScenegraphBatch, type ScenegraphView} from './scenegraph';
