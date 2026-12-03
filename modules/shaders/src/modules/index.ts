// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// data utils
export {toHalfFloat, fromHalfFloat} from './math/fp16/fp16-utils';
export {fp64ify, fp64LowPart, fp64ifyMatrix4} from './math/fp64/fp64-utils';
export {
  normalizeByteColor3,
  normalizeByteColor4,
  resolveUseByteColors
} from '../api/color/normalize-byte-colors';

export {sketchStroke, type SketchStrokeProps} from './geometry/sketch-stroke/sketch-stroke';
export {
  pathDash,
  type PathDashProps,
  type PathDashUniforms
} from './geometry/path-dash/path-dash';

// math libraries
export {random} from './math/random/random';
export {volumeRaymarch} from './volume/volume-raymarch';

export {fp32} from './math/fp32/fp32';
export {fp64, fp64arithmetic} from './math/fp64/fp64';
export {dggs} from './geospatial/dggs/dggs';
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
} from './color/float-colors';
export {
  colors,
  floatColors,
  STORAGE_COLOR_DEFAULT_BYTE_STRIDES,
  STORAGE_COLOR_FORMAT,
  STORAGE_COLOR_FORMAT_BYTE_LENGTHS,
  storageColors
} from './color/float-colors';

// engine shader modules

export type {PickingProps, PickingUniforms} from './engine/picking/picking';
export {picking} from './engine/picking/picking';
export {
  depthInterval,
  multisampledDepthInterval
} from './engine/depth-interval/depth-interval';
export type {SkinProps, SkinUniforms} from './engine/skin/skin';
export {skin, SKIN_MAX_JOINTS} from './engine/skin/skin';
export type {
  GPUAnimationBindings,
  GPUAnimationProps
} from './engine/gpu-animation/gpu-animation';
export {gpuAnimation} from './engine/gpu-animation/gpu-animation';

// lighting
export {
  type Light,
  type AmbientLight,
  type PointLight,
  type SpotLight,
  type DirectionalLight,
  type LightingLightUniform
} from './lighting/lights/lighting';

export type {LightingProps, LightingUniforms} from './lighting/lights/lighting';
export {lighting} from './lighting/lights/lighting';
export type {IBLBindings} from './lighting/ibl/ibl';
export {ibl} from './lighting/ibl/ibl';
export {dirlight} from './lighting/no-material/dirlight';
export {unlitMaterial} from './lighting/unlit-material/unlit-material';
export type {LambertMaterialProps} from './lighting/lambert-material/lambert-material';
export {lambertMaterial} from './lighting/lambert-material/lambert-material';
export type {GouraudMaterialProps} from './lighting/gouraud-material/gouraud-material';
export {gouraudMaterial} from './lighting/gouraud-material/gouraud-material';
export type {PhongMaterialProps} from './lighting/phong-material/phong-material';
export {phongMaterial} from './lighting/phong-material/phong-material';
export type {
  WaterMaterialProps,
  WaterMaterialUniforms
} from './lighting/water-material/water-material';
export {waterMaterial} from './lighting/water-material/water-material';
export type {
  RiverWaterMaterialProps,
  RiverWaterMaterialUniforms
} from './lighting/water-material/river-water-material';
export {riverWaterMaterial} from './lighting/water-material/river-water-material';
export type {
  PBRMaterialBindings,
  PBRMaterialProps,
  PBRMaterialUniforms
} from './lighting/pbr-material/pbr-material';
export type {
  PBRSceneBindings,
  PBRSceneProps,
  PBRSceneUniforms,
  PBRToneMapMode
} from './lighting/pbr-material/pbr-scene';
export type {PBRProjectionProps} from './lighting/pbr-material/pbr-projection';

export {pbrMaterial} from './lighting/pbr-material/pbr-material';
export {pbrScene, PBR_TONE_MAP_MODE} from './lighting/pbr-material/pbr-scene';

export {heightFog} from './lighting/height-fog/height-fog';
export {heightFogFunctions} from './lighting/height-fog/height-fog-functions';
export type {HeightFogProps, HeightFogUniforms} from './lighting/height-fog/height-fog';
export {
  patternFill,
  patternFillFunctions,
  type PatternFillProps,
  type PatternFillUniforms
} from './geometry/pattern-fill/pattern-fill';
export {
  pointGlow,
  type PointGlowProps,
  type PointGlowUniforms
} from './geometry/point-glow/point-glow';

export {precipitation} from './geometry/precipitation/precipitation';
export type {
  PrecipitationProps,
  PrecipitationUniforms
} from './geometry/precipitation/precipitation';

export {valueNoise} from './math/value-noise/value-noise';
export {clouds, type CloudProps, type CloudUniforms} from './lighting/clouds/clouds';

export {
  atmosphere,
  type AtmosphereProps,
  type AtmosphereUniforms
} from './lighting/atmosphere/atmosphere';
export {
  surfaceWeather,
  integrateSurfaceWeather,
  type SurfaceWeatherProps,
  type SurfaceWeatherUniforms,
  type SurfaceWeatherState,
  type SurfaceWeatherRates
} from './lighting/surface-weather/surface-weather';

export {firefly, type FireflyProps, type FireflyUniforms} from './lighting/firefly/firefly';

export {
  globeClouds,
  type GlobeCloudProps,
  type GlobeCloudUniforms
} from './lighting/globe-clouds/globe-clouds';

export {
  areaLighting,
  type AreaLight,
  type AreaLightingProps
} from './lighting/area-lighting/area-lighting';

export {
  pbrEnvironmentFilter,
  PBR_ENVIRONMENT_FRAGMENT_GLSL,
  PBR_ENVIRONMENT_FRAGMENT_WGSL
} from './lighting/prefiltered-environment/prefiltered-environment';
export type {
  PBREnvironmentFilterProps,
  PBREnvironmentFilterUniforms,
  PBREnvironmentFilterBindings
} from './lighting/prefiltered-environment/prefiltered-environment';

export {shadow} from './lighting/shadow/shadow';
export type {ShadowBindings, ShadowUniforms} from './lighting/shadow/shadow';
export type {
  DirectionalShadowLight,
  SpotShadowLight,
  PointShadowLight,
  ShadowProps,
  ShadowTexture,
  ShadowBiasProps
} from './lighting/shadow/shadow-types';

export {pbrShadow} from './lighting/pbr-shadow/pbr-shadow';
export type {PBRShadowProps, PBRShadowUniforms} from './lighting/pbr-shadow/pbr-shadow';

export {pbrSurface} from './lighting/pbr-surface/pbr-surface';
export type {PBRSurfaceProps, PBRSurfaceUniforms} from './lighting/pbr-surface/pbr-surface';

export {
  contactShadowTrace,
  contactShadowBilateralBlur,
  contactShadowComposite
} from './lighting/contact-shadow/contact-shadow';
export type {
  ContactTraceUniforms,
  ContactBlurUniforms,
  ContactShadowBindings,
  ContactShadowProps
} from './lighting/contact-shadow/contact-shadow';

export {pbrContactShadow} from './lighting/pbr-contact-shadow/pbr-contact-shadow';
export type {PBRContactShadowProps} from './lighting/pbr-contact-shadow/pbr-contact-shadow';

export {clusteredLightGrid} from './lighting/clustered-light-grid/clustered-light-grid';
export {pbrAmbientOcclusion} from './lighting/pbr-ambient-occlusion/pbr-ambient-occlusion';
export type {PBRAmbientOcclusionProps} from './lighting/pbr-ambient-occlusion/pbr-ambient-occlusion';

export {lightmapBake} from './lighting/lightmap/lightmap';
export type {LightmapBakeUniforms} from './lighting/lightmap/lightmap';
export {lightmapFilter} from './lighting/lightmap/lightmap-filter';
