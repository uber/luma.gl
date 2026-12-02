// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export type {
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationClipControllerProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationInterpolation,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationSampler,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationValueType,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationBinding,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationTrackProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationClipProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationActionProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationLoopMode,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphGPUAnimationOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphGPUAnimationLayout,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphGPUAnimationStats,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphGPUAnimationBakeProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphGPUAnimationTarget,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphGPUAnimationPlayback,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MorphTargetAttributes,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  SkinJointMatricesProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationFrameCallback,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationFrameProvider,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationLoopProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MakeAnimationLoopProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TemplateAnimationLoop,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  OrbitControlsProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  OrbitPosition,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ModelDrawOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ModelProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MaterialProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MaterialFactoryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  BufferTransformProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureTransformProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ClipSpaceProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  BackgroundTextureModelProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  BaseLightModelProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PointLightModelProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  SpotLightModelProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  DirectionalLightModelProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GeometryAttribute,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GeometryAttributeInput,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MakeEdgeGeometryOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  StrokeGeometryOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  StrokePosition,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MakeInterleavedGeometryOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MeshSimplificationAttribute,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MeshSimplificationOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MeshSimplificationResult,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ConeGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  CubeGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  CylinderGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TorusGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  IcoSphereGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PlaneGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  SphereGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TruncatedConeGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ShaderInputBinding,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ShaderInputsProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureCubeFace,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureImageData,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Texture1DData,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Texture2DData,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Texture3DData,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureCubeData,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureArrayData,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureCubeArrayData,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  DynamicTextureProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureBindingLayout,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureBindingSource,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  VideoTextureProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  BufferBindingSource,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  DynamicBufferProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  DynamicBufferRange,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  EffectInputSource,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  EffectResource,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ConfigurableEffectDefinition,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  EffectDefinition,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  EffectPass,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  RenderRegion,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  EffectRenderOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  EffectRendererProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  SceneCapturePassDefinition,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ComputationProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PickInfo,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PickingTooltip,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PickingMode,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ResolvedPickingMode,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PickingShouldPickOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PickingBackend,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PickingManagerProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ResolvedPickingBackend,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  InteractivityValue,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  InteractivityNode,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  InteractivityGraph,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  InteractivityDefinition,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  InteractivityValueType,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  InteractivityPropertyAdapter,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  InteractivityOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AudioGraphNode,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AudioGraphDefinition,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AudioEnvironmentZone,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AudioParametricReverb,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  RingGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelCount,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelData,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelInput,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelInputs,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelBatch,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelDrawBatchesOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorGeometryProps,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelAttributes,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModelConstant,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorBatchStructureInput,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  InteractivityPhysics,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationSelectionOptions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphAnimationClip,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MaterialAnimationTarget,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureTransformAnimationTarget,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MaterialTextureTransformState,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PBRTextureTransform,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AsyncTextureProps
} from './api/index';

export {
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationClipController,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Animator,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  evaluateAnimationSampler,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationTrack,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationClip,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationAction,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationMixer,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  planScenegraphGPUAnimation,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphGPUAnimationResources,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  bakeScenegraphGPUAnimation,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  getScenegraphGPUPlaybackClip,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  applyMorphTargets,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  decodeMorphTargetAttribute,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  updateMorphTargetBuffers,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  updateSkinJointMatrices,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Timeline,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  KeyFrames,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationLoopTemplate,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AnimationLoop,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeAnimationLoop,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  OrbitControls,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Model,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Material,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MaterialFactory,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  BufferTransform,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TextureTransform,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ClipSpace,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  BackgroundTextureModel,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PointLightModel,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  SpotLightModel,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  DirectionalLightModel,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Geometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeEdgeGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeEdgeGeometryFromGeometries,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeStrokeGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeInterleavedGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  simplifyMesh,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ConeGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  CubeGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  CylinderGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TorusGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  IcoSphereGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PlaneGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  SphereGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  TruncatedConeGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ShaderInputs,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeRandomGenerator,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  setPathPrefix,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  loadImage,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  loadImageBitmap,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  _resolveLoadFileUrl,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  DynamicTexture,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  VideoTexture,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  DynamicBuffer,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  getRenderRegionParameters,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  EffectRenderer,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  encodeSceneCapturePass,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Swap,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  SwapBuffers,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  SwapFramebuffers,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Computation,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  getPlatformInfo,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  PickingManager,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  supportsIndexPicking,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  resolvePickingMode,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  resolvePickingBackend,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  getIndexPickingModule,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  picking,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  indexPicking,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  indexColorPicking,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  colorPicking,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  requestAnimationFramePolyfill,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  cancelAnimationFramePolyfill,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  Interactivity,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AudioGraph,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AudioReverbBus,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  selectAudioEnvironmentZone,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  createParametricAudioResponse,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  LegacyPickingManager,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  legacyColorPicking,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  RingGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorModel,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  getGPUVectorModelBatches,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  GPUVectorGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  validateGPUVectorBatchStructure,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  ScenegraphAnimator,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  MixerAnimationClip,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeMaterialAnimationBinding,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeTextureTransformAnimationBinding,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makePropertyAnimationBinding,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  getTextureTransformMatrix,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  getTextureTransformDeltaMatrix,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeAdapterAnimationBinding,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  deformPositions,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  createAreaLightLTCTextures,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  makeGPUVectorGeometry,
  /** @deprecated Import from `@luma.gl/engine/api`. */
  AsyncTexture
} from './api/index';

export type {
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphInteractionKind,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphInteractionHit,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphInteractionEvent,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphBounds,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  DepthSortedTraversalContext,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  DepthSortedTraversalOptions,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  GroupNodeProps,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  GeometryNodeProps,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphTransformSource,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphTransformFrame,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphTransformBinding,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ModelNodeProps,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  SkinBinding,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  SkinControllerProps,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  MaterialVariant,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  MaterialVariantBinding,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  PrimitiveMaterialVariants,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  MaterialVariantsProps,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  BillboardOrientation,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  BillboardBinding,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  BillboardDrawEntry,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  BillboardControllerProps,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  PunctualLightBinding,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  PunctualLightDefinition,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AreaLightDefinition,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AreaLightBinding,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AreaLightControllerProps,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AudioControllerOptions,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AudioDefinition,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AudioNodeBinding,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AudioEnvironmentDefinition,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AudioSourceProperties,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphJoint,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphJointLimit,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphJointDrive,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphJointAttachment,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ResolvedScenegraphJoint,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  PhysicsVector,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  PhysicsRotation,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  MorphTargetState,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  MorphWeightState,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  NodeAnimationProperty
} from './scenegraph/index';

export {
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphNode,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  isScenegraphInteractionEnabled,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  getFirstScenegraphInteractionHit,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ScenegraphInteractionManager,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  SceneMetadata,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  GroupNode,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  GeometryNode,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  ModelNode,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  SkinController,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  createSkinJointPaletteResource,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  MaterialVariants,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  BillboardController,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  PunctualLightController,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AreaLightController,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  AudioController,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  JointController,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  decomposePhysicsTransform,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  readPhysicsRotation,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  readPhysicsVector,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  transformPhysicsVector,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  publishedTransforms,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  setMorphWeights,
  /** @deprecated Import from `@luma.gl/engine/scenegraph`. */
  makeNodeAnimationBinding
} from './scenegraph/index';
