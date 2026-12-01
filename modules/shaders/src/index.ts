// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// shaders exports

export type {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  PlatformInfo
} from './api/index';
export type {ShaderBindingDebugRow} from './wgsl/wgsl-binding-debug';
export {
  scanWGSLInterface,
  type ScanWGSLInterfaceOptions
} from './wgsl/wgsl-interface-scan';

// ShaderModules

export type {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderModule
} from './api/index';
export type {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ResolvedShaderPlugins,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ResolvedShaderPluginInterStageVariable,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderPlugin,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderPluginInterStageVariable,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderPluginInterStageVariableInterpolation
} from './api/index';
export type {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderModuleUniformValue,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  UniformTypes
} from './api/index';

export {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  initializeShaderModule,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  initializeShaderModules
} from './api/index';
export {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  getShaderModuleUniforms
} from './api/index';
export {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  getShaderModuleDependencies
} from './api/index';
export {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  checkShaderModuleDeprecations
} from './api/index';
export {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  mergeShaderPluginModules,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  resolveShaderPlugins
} from './api/index';
export type {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  GLSLUniformBlockInfo,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderModuleUniformLayoutStage,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderModuleUniformLayoutValidationResult
} from './api/index';
export {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  getGLSLUniformBlocks,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  getShaderModuleUniformBlockFields,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  getShaderModuleUniformBlockName,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  getShaderModuleUniformLayoutValidationResult,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  validateShaderModuleUniformLayout,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  warnIfGLSLUniformBlocksAreNotStd140
} from './api/index';

export {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  getShaderModuleSource
} from './api/index';

export {resolveModules as _resolveModules} from './api/shader-module/shader-module-dependencies';

// ShaderAssembler
export {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderAssembler,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  GLSLShaderAssembler,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  WGSLShaderAssembler
} from './api/index';
export type {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderInjectionTarget
} from './api/index';
export type {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderInjection,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ResolvedShaderInjection
} from './api/index';

// SHADER HELPERS

// Shader source introspection
export {getShaderInfo} from './glsl/get-shader-info';
export {
  getQualifierDetails,
  getPassthroughFS,
  typeToChannelSuffix,
  typeToChannelCount,
  convertToVec4
} from './glsl/shader-utils';

// EXPERIMENTAL - Do not use in production applications
export type {ShaderGenerationOptions} from './api/shader-generator/generate-shader';
export {generateShaderForModule} from './api/shader-generator/generate-shader';
export {capitalize} from './api/shader-generator/utils/capitalize';

// TEST EXPORTS - Do not use in production applications
export {preprocess} from './api/preprocessor/preprocessor';
export {assembleGLSLShaderPair} from './api/shader-assembly/assemble-shaders';
export {combineInjects} from './api/shader-assembly/shader-injections';

export type {
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderTranspiler,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderTranspileProps,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderTranspileResult,
  /** @deprecated Import from `@luma.gl/shaders/api`. */
  ShaderTranspilerEntryPoints
} from './api/index';

export {
  /** @deprecated Import from @luma.gl/shaders/modules. */
  toHalfFloat,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  fromHalfFloat,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  fp64ify,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  fp64LowPart,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  fp64ifyMatrix4,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  normalizeByteColor3,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  normalizeByteColor4,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  resolveUseByteColors,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  sketchStroke,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pathDash,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  random,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  volumeRaymarch,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  fp32,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  fp64,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  fp64arithmetic,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  dggs,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  colors,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  floatColors,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  STORAGE_COLOR_DEFAULT_BYTE_STRIDES,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  STORAGE_COLOR_FORMAT,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  STORAGE_COLOR_FORMAT_BYTE_LENGTHS,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  storageColors,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  picking,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  depthInterval,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  multisampledDepthInterval,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  skin,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SKIN_MAX_JOINTS,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  gpuAnimation,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  lighting,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ibl,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  dirlight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  unlitMaterial,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  lambertMaterial,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  gouraudMaterial,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  phongMaterial,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  waterMaterial,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  riverWaterMaterial,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pbrMaterial,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pbrScene,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBR_TONE_MAP_MODE,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  heightFog,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  heightFogFunctions,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  patternFill,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  patternFillFunctions,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pointGlow,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  precipitation,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  valueNoise,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  clouds,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  atmosphere,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  surfaceWeather,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  integrateSurfaceWeather,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  firefly,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  globeClouds,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  areaLighting,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pbrEnvironmentFilter,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBR_ENVIRONMENT_FRAGMENT_GLSL,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBR_ENVIRONMENT_FRAGMENT_WGSL,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  shadow,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pbrShadow,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pbrSurface,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  contactShadowTrace,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  contactShadowBilateralBlur,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  contactShadowComposite,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pbrContactShadow,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  clusteredLightGrid,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  pbrAmbientOcclusion,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  lightmapBake,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  lightmapFilter
} from './modules/index';
export type {
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SketchStrokeProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PathDashProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PathDashUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ColorsProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ColorsUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  FloatColorsProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  FloatColorsUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  StorageColorFormat,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  StorageColorFormatValue,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  StorageColorsBindings,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  StorageColorsProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  StorageColorsUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PickingProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PickingUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SkinProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SkinUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  GPUAnimationBindings,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  GPUAnimationProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  Light,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  AmbientLight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PointLight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SpotLight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  DirectionalLight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  LightingLightUniform,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  LightingProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  LightingUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  IBLBindings,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  LambertMaterialProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  GouraudMaterialProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PhongMaterialProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  WaterMaterialProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  WaterMaterialUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  RiverWaterMaterialProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  RiverWaterMaterialUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRMaterialBindings,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRMaterialProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRMaterialUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRSceneBindings,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRSceneProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRSceneUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRToneMapMode,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRProjectionProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  HeightFogProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  HeightFogUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PatternFillProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PatternFillUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PointGlowProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PointGlowUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PrecipitationProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PrecipitationUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  CloudProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  CloudUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  AtmosphereProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  AtmosphereUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SurfaceWeatherProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SurfaceWeatherUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SurfaceWeatherState,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SurfaceWeatherRates,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  FireflyProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  FireflyUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  GlobeCloudProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  GlobeCloudUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  AreaLight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  AreaLightingProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBREnvironmentFilterProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBREnvironmentFilterUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBREnvironmentFilterBindings,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ShadowBindings,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ShadowUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  DirectionalShadowLight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  SpotShadowLight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PointShadowLight,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ShadowProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ShadowTexture,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ShadowBiasProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRShadowProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRShadowUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRSurfaceProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRSurfaceUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ContactTraceUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ContactBlurUniforms,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ContactShadowBindings,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  ContactShadowProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRContactShadowProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  PBRAmbientOcclusionProps,
  /** @deprecated Import from @luma.gl/shaders/modules. */
  LightmapBakeUniforms
} from './modules/index';

export {
  /** @deprecated Import from @luma.gl/shaders/plugins. */
  filterPlugin,
  /** @deprecated Import from @luma.gl/shaders/plugins. */
  clipPlugin
} from './plugins/index';
export type {
  /** @deprecated Import from @luma.gl/shaders/plugins. */
  FilterPluginProps,
  /** @deprecated Import from @luma.gl/shaders/plugins. */
  ClipPluginProps
} from './plugins/index';
