// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// shaders exports

export type {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  PlatformInfo
} from './assembler';
export type {ShaderBindingDebugRow} from './lib/shader-assembly/wgsl-binding-debug';
export {
  scanWGSLInterface,
  type ScanWGSLInterfaceOptions
} from './lib/shader-assembly/wgsl-interface-scan';

// ShaderModules

export type {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderModule
} from './assembler';
export type {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ResolvedShaderPlugins,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ResolvedShaderPluginInterStageVariable,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderPlugin,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderPluginInterStageVariable,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderPluginInterStageVariableInterpolation
} from './assembler';
export type {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderModuleUniformValue,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  UniformTypes
} from './assembler';

export {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  initializeShaderModule,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  initializeShaderModules
} from './assembler';
export {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  getShaderModuleUniforms
} from './assembler';
export {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  getShaderModuleDependencies
} from './assembler';
export {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  checkShaderModuleDeprecations
} from './assembler';
export {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  mergeShaderPluginModules,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  resolveShaderPlugins
} from './assembler';
export type {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  GLSLUniformBlockInfo,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderModuleUniformLayoutStage,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderModuleUniformLayoutValidationResult
} from './assembler';
export {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  getGLSLUniformBlocks,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  getShaderModuleUniformBlockFields,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  getShaderModuleUniformBlockName,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  getShaderModuleUniformLayoutValidationResult,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  validateShaderModuleUniformLayout,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  warnIfGLSLUniformBlocksAreNotStd140
} from './assembler';

export {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  getShaderModuleSource
} from './assembler';

export {resolveModules as _resolveModules} from './lib/shader-module/shader-module-dependencies';

// ShaderAssembler
export {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderAssembler,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  GLSLShaderAssembler,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  WGSLShaderAssembler
} from './assembler';
export type {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderInjectionTarget
} from './assembler';
export type {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderInjection,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ResolvedShaderInjection
} from './assembler';

// SHADER HELPERS

// Shader source introspection
export {getShaderInfo} from './lib/glsl-utils/get-shader-info';
export {
  getQualifierDetails,
  getPassthroughFS,
  typeToChannelSuffix,
  typeToChannelCount,
  convertToVec4
} from './lib/glsl-utils/shader-utils';

// EXPERIMENTAL - Do not use in production applications
export type {ShaderGenerationOptions} from './lib/shader-generator/generate-shader';
export {generateShaderForModule} from './lib/shader-generator/generate-shader';
export {capitalize} from './lib/shader-generator/utils/capitalize';

// TEST EXPORTS - Do not use in production applications
export {preprocess} from './lib/preprocessor/preprocessor';
export {assembleGLSLShaderPair} from './lib/shader-assembly/assemble-shaders';
export {combineInjects} from './lib/shader-assembly/shader-injections';

// data utils
export {toHalfFloat, fromHalfFloat} from './modules/math/fp16/fp16-utils';
export {fp64ify, fp64LowPart, fp64ifyMatrix4} from './modules/math/fp64/fp64-utils';
export {
  normalizeByteColor3,
  normalizeByteColor4,
  resolveUseByteColors
} from './lib/color/normalize-byte-colors';

export {sketchStroke, type SketchStrokeProps} from './modules/geometry/sketch-stroke/sketch-stroke';
export {
  pathDash,
  type PathDashProps,
  type PathDashUniforms
} from './modules/geometry/path-dash/path-dash';

// math libraries
export {random} from './modules/math/random/random';
export {volumeRaymarch} from './modules/volume/volume-raymarch';

export {fp32} from './modules/math/fp32/fp32';
export {fp64, fp64arithmetic} from './modules/math/fp64/fp64';
export {dggs} from './modules/geospatial/dggs/dggs';
export type {
  ColorsProps,
  ColorsUniforms,
  FloatColorsProps,
  FloatColorsUniforms,
  StorageColorFormat,
  StorageColorFormatValue,
  StorageColorsBindings,
  StorageColorsProps,
  StorageColorsUniforms
} from './modules/color/float-colors';
export {
  colors,
  floatColors,
  STORAGE_COLOR_DEFAULT_BYTE_STRIDES,
  STORAGE_COLOR_FORMAT,
  STORAGE_COLOR_FORMAT_BYTE_LENGTHS,
  storageColors
} from './modules/color/float-colors';

// engine shader modules

//  projection
// export type {ProjectionUniforms} from './modules/engine/project/project';
// export {projection} from './modules/engine/project/project';
export type {PickingProps, PickingUniforms} from './modules/engine/picking/picking';
export {picking} from './modules/engine/picking/picking';
export type {FilterShaderPluginProps} from './modules/engine/filter/filter';
export {filterShaderPlugin} from './modules/engine/filter/filter';
export type {ClipShaderPluginProps} from './modules/engine/clip/clip';
export {clipShaderPlugin} from './modules/engine/clip/clip';
export {
  depthIntervalPlugin,
  multisampledDepthIntervalPlugin
} from './modules/engine/depth-interval/depth-interval';
export type {SkinProps, SkinUniforms} from './modules/engine/skin/skin';
export {skin, SKIN_MAX_JOINTS} from './modules/engine/skin/skin';
export type {
  GPUAnimationBindings,
  GPUAnimationProps
} from './modules/engine/gpu-animation/gpu-animation';
export {gpuAnimation} from './modules/engine/gpu-animation/gpu-animation';

// lighting
export {
  type Light,
  type AmbientLight,
  type PointLight,
  type SpotLight,
  type DirectionalLight,
  type LightingLightUniform
} from './modules/lighting/lights/lighting';

export type {LightingProps, LightingUniforms} from './modules/lighting/lights/lighting';
export {lighting} from './modules/lighting/lights/lighting';
export type {IBLBindings} from './modules/lighting/ibl/ibl';
export {ibl} from './modules/lighting/ibl/ibl';
export {dirlight} from './modules/lighting/no-material/dirlight';
export {unlitMaterial} from './modules/lighting/unlit-material/unlit-material';
export type {LambertMaterialProps} from './modules/lighting/lambert-material/lambert-material';
export {lambertMaterial} from './modules/lighting/lambert-material/lambert-material';
export type {GouraudMaterialProps} from './modules/lighting/gouraud-material/gouraud-material';
export {gouraudMaterial} from './modules/lighting/gouraud-material/gouraud-material';
export type {PhongMaterialProps} from './modules/lighting/phong-material/phong-material';
export {phongMaterial} from './modules/lighting/phong-material/phong-material';
export type {
  WaterMaterialProps,
  WaterMaterialUniforms
} from './modules/lighting/water-material/water-material';
export {waterMaterial} from './modules/lighting/water-material/water-material';
export type {
  RiverWaterMaterialProps,
  RiverWaterMaterialUniforms
} from './modules/lighting/water-material/river-water-material';
export {riverWaterMaterial} from './modules/lighting/water-material/river-water-material';
export type {
  PBRMaterialBindings,
  PBRMaterialProps,
  PBRMaterialUniforms
} from './modules/lighting/pbr-material/pbr-material';
export type {
  PBRSceneBindings,
  PBRSceneProps,
  PBRSceneUniforms,
  PBRToneMapMode
} from './modules/lighting/pbr-material/pbr-scene';
export type {PBRProjectionProps} from './modules/lighting/pbr-material/pbr-projection';

export {pbrMaterial} from './modules/lighting/pbr-material/pbr-material';
export {pbrScene, PBR_TONE_MAP_MODE} from './modules/lighting/pbr-material/pbr-scene';

export {heightFog} from './modules/lighting/height-fog/height-fog';
export {heightFogFunctions} from './modules/lighting/height-fog/height-fog-functions';
export type {HeightFogProps, HeightFogUniforms} from './modules/lighting/height-fog/height-fog';
export {
  patternFill,
  type PatternFillProps,
  type PatternFillUniforms
} from './modules/geometry/pattern-fill/pattern-fill';
export {
  pointGlow,
  type PointGlowProps,
  type PointGlowUniforms
} from './modules/geometry/point-glow/point-glow';

export {precipitation} from './modules/geometry/precipitation/precipitation';
export type {
  PrecipitationProps,
  PrecipitationUniforms
} from './modules/geometry/precipitation/precipitation';

export type {
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderTranspiler,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderTranspileProps,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderTranspileResult,
  /** @deprecated Import from @luma.gl/shaders/assembler. */
  ShaderTranspilerEntryPoints
} from './assembler';

export {valueNoise} from './modules/math/value-noise/value-noise';
export {clouds, type CloudProps, type CloudUniforms} from './modules/lighting/clouds/clouds';

export {
  atmosphere,
  type AtmosphereProps,
  type AtmosphereUniforms
} from './modules/lighting/atmosphere/atmosphere';
export {
  surfaceWeather,
  integrateSurfaceWeather,
  type SurfaceWeatherProps,
  type SurfaceWeatherUniforms,
  type SurfaceWeatherState,
  type SurfaceWeatherRates
} from './modules/lighting/surface-weather/surface-weather';

export {firefly, type FireflyProps, type FireflyUniforms} from './modules/lighting/firefly/firefly';

export {
  globeClouds,
  type GlobeCloudProps,
  type GlobeCloudUniforms
} from './modules/lighting/globe-clouds/globe-clouds';

export {
  areaLighting,
  type AreaLight,
  type AreaLightingProps
} from './modules/lighting/area-lighting/area-lighting';

export {
  pbrEnvironmentFilter,
  PBR_ENVIRONMENT_FRAGMENT_GLSL,
  PBR_ENVIRONMENT_FRAGMENT_WGSL
} from './modules/lighting/prefiltered-environment/prefiltered-environment';
export type {
  PBREnvironmentFilterProps,
  PBREnvironmentFilterUniforms,
  PBREnvironmentFilterBindings
} from './modules/lighting/prefiltered-environment/prefiltered-environment';

export {shadow} from './modules/lighting/shadow/shadow';
export type {ShadowBindings, ShadowUniforms} from './modules/lighting/shadow/shadow';
export type {
  DirectionalShadowLight,
  SpotShadowLight,
  PointShadowLight,
  ShadowProps,
  ShadowTexture,
  ShadowBiasProps
} from './modules/lighting/shadow/shadow-types';

export {pbrShadow} from './modules/lighting/pbr-shadow/pbr-shadow';
export type {PBRShadowProps, PBRShadowUniforms} from './modules/lighting/pbr-shadow/pbr-shadow';

export {pbrSurface} from './modules/lighting/pbr-surface/pbr-surface';
export type {PBRSurfaceProps, PBRSurfaceUniforms} from './modules/lighting/pbr-surface/pbr-surface';

export {
  contactShadowTrace,
  contactShadowBilateralBlur,
  contactShadowComposite
} from './modules/lighting/contact-shadow/contact-shadow';
export type {
  ContactTraceUniforms,
  ContactBlurUniforms,
  ContactShadowBindings,
  ContactShadowProps
} from './modules/lighting/contact-shadow/contact-shadow';

export {pbrContactShadow} from './modules/lighting/pbr-contact-shadow/pbr-contact-shadow';
export type {PBRContactShadowProps} from './modules/lighting/pbr-contact-shadow/pbr-contact-shadow';

export {clusteredLightGrid} from './modules/lighting/clustered-light-grid/clustered-light-grid';
export {pbrAmbientOcclusion} from './modules/lighting/pbr-ambient-occlusion/pbr-ambient-occlusion';
export type {PBRAmbientOcclusionProps} from './modules/lighting/pbr-ambient-occlusion/pbr-ambient-occlusion';

export {lightmapBake} from './modules/lighting/lightmap/lightmap';
export type {LightmapBakeUniforms} from './modules/lighting/lightmap/lightmap';
export {lightmapFilter} from './modules/lighting/lightmap/lightmap-filter';
