// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GLTFPostprocessed} from '../types/gltf-postprocessed-schema';
import type {
  CompressedImage,
  CompressedImageDataArray,
  CompressedImageMipmapArray,
  CompressedMipLevel
} from '../types/gltf-types';
export type {
  CompressedImage,
  CompressedImageDataArray,
  CompressedImageMipmapArray,
  CompressedMipLevel
} from '../types/gltf-types';
import {Matrix3} from '@math.gl/core/matrix';
import type {Device, ExternalImage, SamplerProps, TextureFormat} from '@luma.gl/core/api';
import {assert, log, Texture, textureFormatDecoder} from '@luma.gl/core/api';
import {type PBRMaterialBindings} from '@luma.gl/shaders';
import {
  getPBREnvironmentBindings,
  getPBREnvironmentUniforms,
  type PBRLightingEnvironment
} from '../../lighting/pbr-environment';
import {type PBREnvironment} from '../pbr/pbr-environment';
import {type ParsedPBRMaterial} from '../pbr/pbr-material';
import {
  getTextureTransformMatrix,
  getTextureTransformSlotDefinition,
  getTextureTransformSlotDefinitions,
  type PBRTextureTransformSlot,
  resolveTextureCoordinateSet,
  resolveTextureTransform
} from '../pbr/texture-transform';
import {convertSampler} from '../webgl-to-webgpu/convert-webgl-sampler';
import {GLEnum} from '../webgl-to-webgpu/gltf-webgl-constants';

// TODO - synchronize the GLTF... types with loaders.gl
// TODO - remove the glParameters, use only parameters

/* eslint-disable camelcase */

type GLTFTexture = {
  id: string;
  index?: number;
  texture: {source: {image: any}; sampler: {parameters: any}};
  uniformName?: string;
  // is this on all textures?
  scale?: number;
  // is this on all textures?
  strength?: number;
};

type GLTFPBRMetallicRoughness = {
  baseColorTexture?: GLTFTexture;
  baseColorFactor?: [number, number, number, number];
  metallicRoughnessTexture?: GLTFTexture;
  metallicFactor?: number;
  roughnessFactor?: number;
};

type GLTFPBRMaterial = {
  extensions?: GLTFMaterialExtensions;
  unlit?: boolean;
  pbrMetallicRoughness?: GLTFPBRMetallicRoughness;
  normalTexture?: GLTFTexture;
  occlusionTexture?: GLTFTexture;
  emissiveTexture?: GLTFTexture;
  emissiveFactor?: [number, number, number];
  alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND';
  doubleSided?: boolean;
  alphaCutoff?: number;
};

type GLTFMaterialSpecularExtension = {
  specularFactor?: number;
  specularTexture?: GLTFTexture;
  specularColorFactor?: [number, number, number];
  specularColorTexture?: GLTFTexture;
};

type GLTFMaterialIorExtension = {
  ior?: number;
};

type GLTFMaterialTransmissionExtension = {
  transmissionFactor?: number;
  transmissionTexture?: GLTFTexture;
};

type GLTFMaterialBumpExtension = {
  bumpFactor?: number;
  bumpTexture?: GLTFTexture;
};

type GLTFMaterialDiffuseTransmissionExtension = {
  diffuseTransmissionFactor?: number;
  diffuseTransmissionTexture?: GLTFTexture;
  diffuseTransmissionColorFactor?: [number, number, number];
  diffuseTransmissionColorTexture?: GLTFTexture;
};

type GLTFMaterialVolumeExtension = {
  thicknessFactor?: number;
  thicknessTexture?: GLTFTexture;
  attenuationDistance?: number;
  attenuationColor?: [number, number, number];
};

type GLTFMaterialVolumeScatterExtension = {
  multiscatterColorFactor?: [number, number, number];
  /** The active draft schema and older reference renderer use this legacy spelling. */
  multiscatterColor?: [number, number, number];
  multiscatterColorTexture?: GLTFTexture;
  scatterAnisotropy?: number;
};

type GLTFMaterialScatterExtension = GLTFMaterialVolumeScatterExtension & {
  scatterStrengthFactor?: number;
  scatterStrengthTexture?: GLTFTexture;
};

type GLTFMaterialDispersionExtension = {
  dispersion?: number;
};

type GLTFMaterialClearcoatExtension = {
  clearcoatFactor?: number;
  clearcoatTexture?: GLTFTexture;
  clearcoatRoughnessFactor?: number;
  clearcoatRoughnessTexture?: GLTFTexture;
  clearcoatNormalTexture?: GLTFTexture;
};

type GLTFMaterialSheenExtension = {
  sheenColorFactor?: [number, number, number];
  sheenColorTexture?: GLTFTexture;
  sheenRoughnessFactor?: number;
  sheenRoughnessTexture?: GLTFTexture;
};

type GLTFMaterialIridescenceExtension = {
  iridescenceFactor?: number;
  iridescenceTexture?: GLTFTexture;
  iridescenceIor?: number;
  iridescenceThicknessMinimum?: number;
  iridescenceThicknessMaximum?: number;
  iridescenceThicknessTexture?: GLTFTexture;
};

type GLTFMaterialAnisotropyExtension = {
  anisotropyStrength?: number;
  anisotropyRotation?: number;
  anisotropyTexture?: GLTFTexture;
};

type GLTFMaterialEmissiveStrengthExtension = {
  emissiveStrength?: number;
};

type GLTFMaterialExtensions = {
  KHR_lightmap?: {lightmapTexture: GLTFTexture; intensity?: number};
  KHR_materials_unlit?: Record<string, never>;
  KHR_materials_pbrSpecularGlossiness?: Record<string, unknown>;
  KHR_materials_specular?: GLTFMaterialSpecularExtension;
  KHR_materials_ior?: GLTFMaterialIorExtension;
  EXT_materials_bump?: GLTFMaterialBumpExtension;
  KHR_materials_transmission?: GLTFMaterialTransmissionExtension;
  KHR_materials_diffuse_transmission?: GLTFMaterialDiffuseTransmissionExtension;
  KHR_materials_volume?: GLTFMaterialVolumeExtension;
  KHR_materials_volume_scatter?: GLTFMaterialVolumeScatterExtension;
  KHR_materials_scatter?: GLTFMaterialScatterExtension;
  KHR_materials_dispersion?: GLTFMaterialDispersionExtension;
  KHR_materials_clearcoat?: GLTFMaterialClearcoatExtension;
  KHR_materials_sheen?: GLTFMaterialSheenExtension;
  KHR_materials_iridescence?: GLTFMaterialIridescenceExtension;
  KHR_materials_anisotropy?: GLTFMaterialAnisotropyExtension;
  KHR_materials_emissive_strength?: GLTFMaterialEmissiveStrengthExtension;
};

type TextureEnabledUniformName =
  | 'baseColorMapEnabled'
  | 'normalMapEnabled'
  | 'emissiveMapEnabled'
  | 'lightmapMapEnabled'
  | 'metallicRoughnessMapEnabled'
  | 'occlusionMapEnabled'
  | 'specularColorMapEnabled'
  | 'specularIntensityMapEnabled'
  | 'transmissionMapEnabled'
  | 'clearcoatMapEnabled'
  | 'clearcoatRoughnessMapEnabled'
  | 'sheenColorMapEnabled'
  | 'sheenRoughnessMapEnabled'
  | 'iridescenceMapEnabled'
  | 'anisotropyMapEnabled'
  | 'bumpMapEnabled'
  | 'diffuseTransmissionMapEnabled'
  | 'diffuseTransmissionColorMapEnabled'
  | 'multiscatterColorMapEnabled';

type TextureFeatureOptions = {
  define?: string;
  enabledUniformName?: TextureEnabledUniformName;
};

type TextureParseOptions = {
  featureOptions?: TextureFeatureOptions;
  gltf?: GLTFPostprocessed;
  attributes?: Record<string, any>;
  textureTransformSlot?: PBRTextureTransformSlot;
};

type GLTFAttributeName =
  | 'NORMAL'
  | 'TANGENT'
  | 'TEXCOORD_0'
  | 'TEXCOORD_1'
  | 'JOINTS_0'
  | 'WEIGHTS_0'
  | 'JOINTS_1'
  | 'WEIGHTS_1'
  | 'COLOR_0';

const GLTF_ATTRIBUTE_ALIASES: Record<GLTFAttributeName, string[]> = {
  NORMAL: ['NORMAL', 'normals'],
  TANGENT: ['TANGENT'],
  TEXCOORD_0: ['TEXCOORD_0', 'texCoords'],
  TEXCOORD_1: ['TEXCOORD_1', 'texCoords1'],
  JOINTS_0: ['JOINTS_0'],
  WEIGHTS_0: ['WEIGHTS_0'],
  JOINTS_1: ['JOINTS_1'],
  WEIGHTS_1: ['WEIGHTS_1'],
  COLOR_0: ['COLOR_0', 'colors']
};

export type ParsePBRMaterialOptions = {
  /** @internal Scene-local reuse of textures with the same glTF source and sampler. */
  textureCache?: Map<object, Texture>;
  /** The renderer supplies an opaque scene-color capture for transmission. */
  transmissionFramebuffer?: boolean;
  /** Debug PBR shader */
  pbrDebug?: boolean;
  /** Enable lights */
  lights?: any;
  /** Use tangents */
  useTangents?: boolean;
  /**
   * Image-based lighting environment. A `PBREnvironment` keeps the legacy sRGB decode and
   * fixed mip range. A `PBRLightingEnvironment` is sampled as linear light and also supplies
   * the `pbrScene` environment intensity, rotation and mip count.
   */
  imageBasedLightingEnvironment?: PBREnvironment | PBRLightingEnvironment;
  /** parent post-processed glTF, used to resolve extension texture infos */
  gltf?: GLTFPostprocessed;
  /** run primitive-attribute diagnostics such as missing TEXCOORD_0 / NORMAL */
  validateAttributes?: boolean;
  /** Shared resource allocation excludes lightmaps owned by individual primitives. */
  materialResourcesOnly?: boolean;
  /** Defer only lightmap UV assertions until node overrides are selected. */
  validateLightmapAttributes?: boolean;
};

/** Distinguishes borrowed linear-light textures from the legacy dynamic-texture environment. */
function isPBRLightingEnvironment(
  environment: PBREnvironment | PBRLightingEnvironment
): environment is PBRLightingEnvironment {
  return 'specularTexture' in environment;
}

/**
 * Parses a GLTF material definition into uniforms and parameters for the PBR shader module
 */
export function parsePBRMaterial(
  device: Device,
  material: GLTFPBRMaterial,
  attributes: Record<string, any>,
  options: ParsePBRMaterialOptions
): ParsedPBRMaterial {
  const parsedMaterial: ParsedPBRMaterial = {
    defines: {
      // TODO: Use EXT_sRGB if available (Standard in WebGL 2.0)
      MANUAL_SRGB: true
    },
    bindings: {},
    uniforms: {
      // TODO: find better values?
      camera: [0, 0, 0], // Model should override

      metallicRoughnessValues: [1, 1] // Default is 1 and 1
    },
    parameters: {},
    glParameters: {},
    textureCache: options.textureCache,
    generatedTextures: []
  };

  // TODO - always available
  parsedMaterial.defines['USE_TEX_LOD'] = true;

  const {imageBasedLightingEnvironment} = options;
  if (imageBasedLightingEnvironment) {
    if (isPBRLightingEnvironment(imageBasedLightingEnvironment)) {
      Object.assign(
        parsedMaterial.bindings,
        getPBREnvironmentBindings(imageBasedLightingEnvironment)
      );
      Object.assign(
        parsedMaterial.uniforms,
        getPBREnvironmentUniforms(imageBasedLightingEnvironment)
      );
      parsedMaterial.defines['USE_SCENE_ENVIRONMENT'] = true;
    } else {
      parsedMaterial.bindings.pbr_diffuseEnvSampler =
        imageBasedLightingEnvironment.diffuseEnvSampler.texture;
      parsedMaterial.bindings.pbr_specularEnvSampler =
        imageBasedLightingEnvironment.specularEnvSampler.texture;
      parsedMaterial.bindings.pbr_brdfLUT = imageBasedLightingEnvironment.brdfLutTexture.texture;
    }
    parsedMaterial.uniforms.IBLenabled = true;
    parsedMaterial.uniforms.scaleIBLAmbient = [1, 1];
  }

  if (options?.pbrDebug) {
    parsedMaterial.defines['PBR_DEBUG'] = true;
    // Override final color for reference app visualization of various parameters in the lighting equation.
    parsedMaterial.uniforms.scaleDiffBaseMR = [0, 0, 0, 0];
    parsedMaterial.uniforms.scaleFGDSpec = [0, 0, 0, 0];
  }

  if (hasGLTFAttribute(attributes, 'NORMAL')) parsedMaterial.defines['HAS_NORMALS'] = true;
  if (hasGLTFAttribute(attributes, 'TANGENT') && options?.useTangents) {
    parsedMaterial.defines['HAS_TANGENTS'] = true;
  }
  if (hasGLTFAttribute(attributes, 'TEXCOORD_0')) parsedMaterial.defines['HAS_UV'] = true;
  if (hasGLTFAttribute(attributes, 'TEXCOORD_1')) parsedMaterial.defines['HAS_UV_1'] = true;
  if (hasGLTFAttribute(attributes, 'JOINTS_0') && hasGLTFAttribute(attributes, 'WEIGHTS_0')) {
    parsedMaterial.defines['HAS_SKIN'] = true;
  }
  if (
    parsedMaterial.defines['HAS_SKIN'] &&
    hasGLTFAttribute(attributes, 'JOINTS_1') &&
    hasGLTFAttribute(attributes, 'WEIGHTS_1')
  ) {
    parsedMaterial.defines['HAS_SKIN_1'] = true;
  }
  if (hasGLTFAttribute(attributes, 'COLOR_0')) parsedMaterial.defines['HAS_COLORS'] = true;

  if (options?.imageBasedLightingEnvironment) parsedMaterial.defines['USE_IBL'] = true;
  if (options?.lights) parsedMaterial.defines['USE_LIGHTS'] = true;

  if (material) {
    if (options.validateAttributes !== false) {
      warnOnMissingExpectedAttributes(material, attributes);
      const lightmap = material.extensions?.KHR_lightmap;
      if (lightmap && options.validateLightmapAttributes !== false) {
        const textureCoordinateSet = resolveTextureCoordinateSet(lightmap.lightmapTexture);
        // Lightmap UVs must exist on the primitive; shared material creation has no attributes yet.
        assert(
          (textureCoordinateSet === 0 || textureCoordinateSet === 1) &&
            hasGLTFAttribute(attributes, textureCoordinateSet === 0 ? 'TEXCOORD_0' : 'TEXCOORD_1')
        );
      }
    }
    if (options.transmissionFramebuffer && material.extensions?.KHR_materials_transmission) {
      parsedMaterial.defines['USE_TRANSMISSION_FRAMEBUFFER'] = true;
    }
    parseMaterial(
      device,
      material,
      parsedMaterial,
      attributes,
      options.gltf,
      options.materialResourcesOnly
    );
  }

  return parsedMaterial;
}

function warnOnMissingExpectedAttributes(
  material: GLTFPBRMaterial,
  attributes: Record<string, any>
): void {
  const uvDependentTextureSlots = getUvDependentTextureSlots(material, 0);
  if (uvDependentTextureSlots.length > 0 && !hasGLTFAttribute(attributes, 'TEXCOORD_0')) {
    log.warn(
      `glTF material uses ${uvDependentTextureSlots.join(', ')} but primitive is missing TEXCOORD_0; textured shading will sample the default UV coordinates`
    )();
  }
  const uv1DependentTextureSlots = getUvDependentTextureSlots(material, 1);
  if (uv1DependentTextureSlots.length > 0 && !hasGLTFAttribute(attributes, 'TEXCOORD_1')) {
    log.warn(
      `glTF material uses ${uv1DependentTextureSlots.join(', ')} with TEXCOORD_1 but primitive is missing TEXCOORD_1; those textures will be skipped`
    )();
  }

  const isUnlitMaterial = Boolean(material.unlit || material.extensions?.KHR_materials_unlit);
  if (isUnlitMaterial || hasGLTFAttribute(attributes, 'NORMAL')) {
    return;
  }

  const missingNormalReason = material.normalTexture
    ? 'lit PBR shading with normalTexture'
    : 'lit PBR shading';
  log.warn(
    `glTF primitive is missing NORMAL while using ${missingNormalReason}; shading will fall back to geometric normals`
  )();
}

function getUvDependentTextureSlots(
  material: GLTFPBRMaterial,
  textureCoordinateSet: number
): string[] {
  const uvDependentTextureSlots: string[] = [];

  for (const slotDefinition of getTextureTransformSlotDefinitions()) {
    const textureInfo = getNestedTextureInfo(material, slotDefinition.pathSegments);
    if (!textureInfo) {
      continue;
    }

    if (resolveTextureCoordinateSet(textureInfo) === textureCoordinateSet) {
      uvDependentTextureSlots.push(slotDefinition.displayName);
    }
  }

  return uvDependentTextureSlots;
}

function hasGLTFAttribute(
  attributes: Record<string, any>,
  attributeName: GLTFAttributeName
): boolean {
  return GLTF_ATTRIBUTE_ALIASES[attributeName].some(alias => Boolean(attributes[alias]));
}

function getNestedTextureInfo(
  material: GLTFPBRMaterial,
  pathSegments: string[]
): Record<string, any> | null {
  let value: any = material;
  for (const pathSegment of pathSegments) {
    value = value?.[pathSegment];
    if (!value) {
      return null;
    }
  }

  return value;
}

/** Parse GLTF material record */
function parseMaterial(
  device: Device,
  material: GLTFPBRMaterial,
  parsedMaterial: ParsedPBRMaterial,
  attributes: Record<string, any>,
  gltf?: GLTFPostprocessed,
  materialResourcesOnly = false
): void {
  parsedMaterial.parameters.cullMode = material.doubleSided ? 'none' : 'back';
  parsedMaterial.defines['DOUBLE_SIDED'] = Boolean(material.doubleSided);
  parsedMaterial.uniforms.unlit = Boolean(
    material.unlit || material.extensions?.KHR_materials_unlit
  );

  if (material.pbrMetallicRoughness) {
    parsePbrMetallicRoughness(
      device,
      material.pbrMetallicRoughness,
      parsedMaterial,
      attributes,
      gltf
    );
  }
  if (material.normalTexture) {
    addTexture(device, material.normalTexture, 'pbr_normalSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_NORMALMAP',
        enabledUniformName: 'normalMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'normal'
    });

    const {scale = 1} = material.normalTexture;
    parsedMaterial.uniforms.normalScale = scale;
  }
  if (material.occlusionTexture) {
    addTexture(device, material.occlusionTexture, 'pbr_occlusionSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_OCCLUSIONMAP',
        enabledUniformName: 'occlusionMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'occlusion'
    });

    const {strength = 1} = material.occlusionTexture;
    parsedMaterial.uniforms.occlusionStrength = strength;
  }
  parsedMaterial.uniforms.emissiveFactor = material.emissiveFactor || [0, 0, 0];
  if (material.emissiveTexture) {
    addTexture(device, material.emissiveTexture, 'pbr_emissiveSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_EMISSIVEMAP',
        enabledUniformName: 'emissiveMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'emissive'
    });
  }

  parseMaterialExtensions(
    device,
    material.extensions,
    parsedMaterial,
    gltf,
    attributes,
    materialResourcesOnly
  );

  switch (material.alphaMode || 'OPAQUE') {
    case 'OPAQUE':
      break;
    case 'MASK': {
      const {alphaCutoff = 0.5} = material;
      parsedMaterial.defines['ALPHA_CUTOFF'] = true;
      parsedMaterial.uniforms.alphaCutoffEnabled = true;
      parsedMaterial.uniforms.alphaCutoff = alphaCutoff;
      break;
    }
    case 'BLEND':
      log.warn('glTF BLEND alphaMode might not work well because it requires mesh sorting')();
      applyAlphaBlendParameters(parsedMaterial);

      break;
  }
}

function applyAlphaBlendParameters(parsedMaterial: ParsedPBRMaterial): void {
  parsedMaterial.parameters.blend = true;
  parsedMaterial.parameters.blendColorOperation = 'add';
  parsedMaterial.parameters.blendColorSrcFactor = 'src-alpha';
  parsedMaterial.parameters.blendColorDstFactor = 'one-minus-src-alpha';
  parsedMaterial.parameters.blendAlphaOperation = 'add';
  parsedMaterial.parameters.blendAlphaSrcFactor = 'one';
  parsedMaterial.parameters.blendAlphaDstFactor = 'one-minus-src-alpha';

  parsedMaterial.glParameters['blend'] = true;
  parsedMaterial.glParameters['blendEquation'] = GLEnum.FUNC_ADD;
  parsedMaterial.glParameters['blendFunc'] = [
    GLEnum.SRC_ALPHA,
    GLEnum.ONE_MINUS_SRC_ALPHA,
    GLEnum.ONE,
    GLEnum.ONE_MINUS_SRC_ALPHA
  ];
}

function applyTransmissionBlendApproximation(parsedMaterial: ParsedPBRMaterial): void {
  parsedMaterial.parameters.blend = true;
  parsedMaterial.parameters.depthWriteEnabled = false;
  parsedMaterial.parameters.blendColorOperation = 'add';
  parsedMaterial.parameters.blendColorSrcFactor = 'one';
  parsedMaterial.parameters.blendColorDstFactor = 'one-minus-src-alpha';
  parsedMaterial.parameters.blendAlphaOperation = 'add';
  parsedMaterial.parameters.blendAlphaSrcFactor = 'one';
  parsedMaterial.parameters.blendAlphaDstFactor = 'one-minus-src-alpha';

  parsedMaterial.glParameters['blend'] = true;
  parsedMaterial.glParameters['depthMask'] = false;
  parsedMaterial.glParameters['blendEquation'] = GLEnum.FUNC_ADD;
  parsedMaterial.glParameters['blendFunc'] = [
    GLEnum.ONE,
    GLEnum.ONE_MINUS_SRC_ALPHA,
    GLEnum.ONE,
    GLEnum.ONE_MINUS_SRC_ALPHA
  ];
}

/** Parse GLTF material sub record */
function parsePbrMetallicRoughness(
  device: Device,
  pbrMetallicRoughness: GLTFPBRMetallicRoughness,
  parsedMaterial: ParsedPBRMaterial,
  attributes: Record<string, any>,
  gltf?: GLTFPostprocessed
): void {
  if (pbrMetallicRoughness.baseColorTexture) {
    addTexture(
      device,
      pbrMetallicRoughness.baseColorTexture,
      'pbr_baseColorSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_BASECOLORMAP',
          enabledUniformName: 'baseColorMapEnabled'
        },
        gltf,
        attributes,
        textureTransformSlot: 'baseColor'
      }
    );
  }
  parsedMaterial.uniforms.baseColorFactor = pbrMetallicRoughness.baseColorFactor || [1, 1, 1, 1];

  if (pbrMetallicRoughness.metallicRoughnessTexture) {
    addTexture(
      device,
      pbrMetallicRoughness.metallicRoughnessTexture,
      'pbr_metallicRoughnessSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_METALROUGHNESSMAP',
          enabledUniformName: 'metallicRoughnessMapEnabled'
        },
        gltf,
        attributes,
        textureTransformSlot: 'metallicRoughness'
      }
    );
  }
  const {metallicFactor = 1, roughnessFactor = 1} = pbrMetallicRoughness;
  parsedMaterial.uniforms.metallicRoughnessValues = [metallicFactor, roughnessFactor];
}

function parseMaterialExtensions(
  device: Device,
  extensions: GLTFMaterialExtensions | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {},
  materialResourcesOnly = false
): void {
  if (!extensions) {
    return;
  }

  const lightmap = extensions.KHR_lightmap;
  if (lightmap) {
    const intensity = lightmap.intensity ?? 1;
    // Lightmap irradiance requires a finite nonnegative multiplier.
    assert(Number.isFinite(intensity) && intensity >= 0);
    parsedMaterial.uniforms.lightmapIntensity = intensity;
    parsedMaterial.uniforms.lightmapUVSet = resolveTextureCoordinateSet(lightmap.lightmapTexture);
    parsedMaterial.uniforms.lightmapUVTransform = new Matrix3(
      getTextureTransformMatrix(resolveTextureTransform(lightmap.lightmapTexture))
    );
    // Shared material creation has no primitive attributes; lightmaps use independent primitive materials.
    if (!materialResourcesOnly && Object.keys(attributes).length > 0)
      addTexture(device, lightmap.lightmapTexture, 'pbr_lightmapSampler', parsedMaterial, {
        gltf,
        attributes,
        featureOptions: {define: 'HAS_LIGHTMAP', enabledUniformName: 'lightmapMapEnabled'}
      });
  }

  if (hasMaterialExtensionShading(extensions)) {
    parsedMaterial.defines['USE_MATERIAL_EXTENSIONS'] = true;
  }

  parseSpecularExtension(
    device,
    extensions.KHR_materials_specular,
    parsedMaterial,
    gltf,
    attributes
  );
  parseIorExtension(extensions.KHR_materials_ior, parsedMaterial);
  parseBumpExtension(device, extensions.EXT_materials_bump, parsedMaterial, gltf, attributes);
  parseTransmissionExtension(
    device,
    extensions.KHR_materials_transmission,
    parsedMaterial,
    gltf,
    attributes
  );
  parseDiffuseTransmissionExtension(
    device,
    extensions.KHR_materials_diffuse_transmission,
    parsedMaterial,
    gltf,
    attributes
  );
  parseVolumeExtension(device, extensions.KHR_materials_volume, parsedMaterial, gltf, attributes);
  parseVolumeScatterExtension(
    device,
    extensions.KHR_materials_volume_scatter,
    extensions.KHR_materials_volume,
    parsedMaterial,
    gltf,
    attributes
  );
  const scatter = extensions.KHR_materials_scatter;
  if (scatter && extensions.KHR_materials_transmission) {
    // Initial thin-wall profile: volumetric transport requires separate integration.
    assert(!extensions.KHR_materials_volume?.thicknessFactor);
    if (scatter.scatterStrengthTexture) {
      // Scatter excludes diffuse transmission, so its alpha sampler can serve strength without a new slot.
      parseDiffuseTransmissionExtension(
        device,
        {
          diffuseTransmissionTexture: scatter.scatterStrengthTexture
        },
        parsedMaterial,
        gltf,
        attributes
      );
    }
    assert(
      !extensions.KHR_materials_unlit &&
        !extensions.KHR_materials_diffuse_transmission &&
        !extensions.KHR_materials_pbrSpecularGlossiness
    );
    const strength = scatter.scatterStrengthFactor ?? 0;
    const anisotropy = scatter.scatterAnisotropy ?? 0;
    assert(Number.isFinite(strength) && strength >= 0 && strength <= 1);
    assert(Number.isFinite(anisotropy) && anisotropy > -1 && anisotropy < 1);
    parsedMaterial.defines['HAS_MATERIAL_SCATTER'] = true;
    parsedMaterial.uniforms.scatterStrengthFactor = strength;
    parseVolumeScatterExtension(device, scatter, {}, parsedMaterial, gltf, attributes);
    parsedMaterial.uniforms.scatterAnisotropy = anisotropy;
    parsedMaterial.uniforms.multiscatterColorFactor = scatter.multiscatterColorFactor ??
      scatter.multiscatterColor ?? [1, 1, 1];
  }
  parseDispersionExtension(extensions.KHR_materials_dispersion, parsedMaterial);
  parseClearcoatExtension(
    device,
    extensions.KHR_materials_clearcoat,
    parsedMaterial,
    gltf,
    attributes
  );
  parseSheenExtension(device, extensions.KHR_materials_sheen, parsedMaterial, gltf, attributes);
  parseIridescenceExtension(
    device,
    extensions.KHR_materials_iridescence,
    parsedMaterial,
    gltf,
    attributes
  );
  parseAnisotropyExtension(
    device,
    extensions.KHR_materials_anisotropy,
    parsedMaterial,
    gltf,
    attributes
  );
  parseEmissiveStrengthExtension(extensions.KHR_materials_emissive_strength, parsedMaterial);
}

function hasMaterialExtensionShading(extensions: GLTFMaterialExtensions): boolean {
  return Boolean(
    extensions.KHR_materials_specular ||
      extensions.KHR_materials_ior ||
      extensions.EXT_materials_bump ||
      extensions.KHR_materials_transmission ||
      extensions.KHR_materials_diffuse_transmission ||
      extensions.KHR_materials_volume ||
      extensions.KHR_materials_volume_scatter ||
      extensions.KHR_materials_dispersion ||
      extensions.KHR_materials_clearcoat ||
      extensions.KHR_materials_sheen ||
      extensions.KHR_materials_iridescence ||
      extensions.KHR_materials_anisotropy
  );
}

function parseSpecularExtension(
  device: Device,
  extension: GLTFMaterialSpecularExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  if (extension.specularColorFactor) {
    parsedMaterial.uniforms.specularColorFactor = extension.specularColorFactor;
  }
  if (extension.specularFactor !== undefined) {
    parsedMaterial.uniforms.specularIntensityFactor = extension.specularFactor;
  }
  if (extension.specularColorTexture) {
    addTexture(device, extension.specularColorTexture, 'pbr_specularColorSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_SPECULARCOLORMAP',
        enabledUniformName: 'specularColorMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'specularColor'
    });
  }
  if (extension.specularTexture) {
    addTexture(device, extension.specularTexture, 'pbr_specularIntensitySampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_SPECULARINTENSITYMAP',
        enabledUniformName: 'specularIntensityMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'specularIntensity'
    });
  }
}

function parseIorExtension(
  extension: GLTFMaterialIorExtension | undefined,
  parsedMaterial: ParsedPBRMaterial
): void {
  if (extension?.ior !== undefined) {
    parsedMaterial.uniforms.ior = extension.ior;
  }
}

function parseTransmissionExtension(
  device: Device,
  extension: GLTFMaterialTransmissionExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  if (extension.transmissionFactor !== undefined) {
    parsedMaterial.uniforms.transmissionFactor = extension.transmissionFactor;
  }
  if (extension.transmissionTexture) {
    addTexture(device, extension.transmissionTexture, 'pbr_transmissionSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_TRANSMISSIONMAP',
        enabledUniformName: 'transmissionMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'transmission'
    });
  }

  if (
    !parsedMaterial.defines['USE_TRANSMISSION_FRAMEBUFFER'] &&
    ((extension.transmissionFactor ?? 0) > 0 || extension.transmissionTexture)
  ) {
    log.warn(
      'KHR_materials_transmission uses a premultiplied-alpha blending approximation and may require mesh sorting'
    )();
    applyTransmissionBlendApproximation(parsedMaterial);
  }
}

function parseBumpExtension(
  device: Device,
  extension: GLTFMaterialBumpExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  parsedMaterial.uniforms.bumpFactor = Math.max(extension.bumpFactor ?? 1, 0);
  if (extension.bumpTexture) {
    addTexture(device, extension.bumpTexture, 'pbr_bumpSampler', parsedMaterial, {
      featureOptions: {define: 'HAS_BUMPMAP', enabledUniformName: 'bumpMapEnabled'},
      gltf,
      attributes,
      textureTransformSlot: 'bump'
    });
  }
}

function parseDiffuseTransmissionExtension(
  device: Device,
  extension: GLTFMaterialDiffuseTransmissionExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  parsedMaterial.uniforms.diffuseTransmissionFactor = Math.min(
    Math.max(extension.diffuseTransmissionFactor ?? 0, 0),
    1
  );
  parsedMaterial.uniforms.diffuseTransmissionColorFactor =
    extension.diffuseTransmissionColorFactor || [1, 1, 1];
  if (extension.diffuseTransmissionTexture) {
    addTexture(
      device,
      extension.diffuseTransmissionTexture,
      'pbr_diffuseTransmissionSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_DIFFUSETRANSMISSIONMAP',
          enabledUniformName: 'diffuseTransmissionMapEnabled'
        },
        gltf,
        attributes,
        textureTransformSlot: 'diffuseTransmission'
      }
    );
  }
  if (extension.diffuseTransmissionColorTexture) {
    addTexture(
      device,
      extension.diffuseTransmissionColorTexture,
      'pbr_diffuseTransmissionColorSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_DIFFUSETRANSMISSIONCOLORMAP',
          enabledUniformName: 'diffuseTransmissionColorMapEnabled'
        },
        gltf,
        attributes,
        textureTransformSlot: 'diffuseTransmissionColor'
      }
    );
  }
}

function parseVolumeExtension(
  device: Device,
  extension: GLTFMaterialVolumeExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  if (extension.thicknessFactor !== undefined) {
    parsedMaterial.uniforms.thicknessFactor = extension.thicknessFactor;
  }
  if (extension.thicknessTexture) {
    addTexture(device, extension.thicknessTexture, 'pbr_thicknessSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_THICKNESSMAP'
      },
      gltf,
      attributes,
      textureTransformSlot: 'thickness'
    });
  }
  if (extension.attenuationDistance !== undefined) {
    parsedMaterial.uniforms.attenuationDistance = extension.attenuationDistance;
  }
  if (extension.attenuationColor) {
    parsedMaterial.uniforms.attenuationColor = extension.attenuationColor;
  }
}

function parseVolumeScatterExtension(
  device: Device,
  extension: GLTFMaterialVolumeScatterExtension | undefined,
  volumeExtension: GLTFMaterialVolumeExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension || !volumeExtension) {
    return;
  }

  parsedMaterial.uniforms.multiscatterColorFactor = extension.multiscatterColorFactor ||
    extension.multiscatterColor || [0, 0, 0];
  parsedMaterial.uniforms.scatterAnisotropy = Math.min(
    Math.max(extension.scatterAnisotropy ?? 0, -0.999),
    0.999
  );
  if (extension.multiscatterColorTexture) {
    addTexture(
      device,
      extension.multiscatterColorTexture,
      'pbr_multiscatterColorSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_MULTISCATTERCOLORMAP',
          enabledUniformName: 'multiscatterColorMapEnabled'
        },
        gltf,
        attributes,
        textureTransformSlot: 'multiscatterColor'
      }
    );
  }
}

function parseDispersionExtension(
  extension: GLTFMaterialDispersionExtension | undefined,
  parsedMaterial: ParsedPBRMaterial
): void {
  if (extension?.dispersion !== undefined) {
    parsedMaterial.uniforms.dispersion = Math.max(extension.dispersion, 0);
  }
}

function parseClearcoatExtension(
  device: Device,
  extension: GLTFMaterialClearcoatExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  if (extension.clearcoatFactor !== undefined) {
    parsedMaterial.uniforms.clearcoatFactor = extension.clearcoatFactor;
  }
  if (extension.clearcoatRoughnessFactor !== undefined) {
    parsedMaterial.uniforms.clearcoatRoughnessFactor = extension.clearcoatRoughnessFactor;
  }
  if (extension.clearcoatTexture) {
    addTexture(device, extension.clearcoatTexture, 'pbr_clearcoatSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_CLEARCOATMAP',
        enabledUniformName: 'clearcoatMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'clearcoat'
    });
  }
  if (extension.clearcoatRoughnessTexture) {
    addTexture(
      device,
      extension.clearcoatRoughnessTexture,
      'pbr_clearcoatRoughnessSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_CLEARCOATROUGHNESSMAP',
          enabledUniformName: 'clearcoatRoughnessMapEnabled'
        },
        gltf,
        attributes,
        textureTransformSlot: 'clearcoatRoughness'
      }
    );
  }
  if (extension.clearcoatNormalTexture) {
    addTexture(
      device,
      extension.clearcoatNormalTexture,
      'pbr_clearcoatNormalSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_CLEARCOATNORMALMAP'
        },
        gltf,
        attributes,
        textureTransformSlot: 'clearcoatNormal'
      }
    );
  }
}

function parseSheenExtension(
  device: Device,
  extension: GLTFMaterialSheenExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  if (extension.sheenColorFactor) {
    parsedMaterial.uniforms.sheenColorFactor = extension.sheenColorFactor;
  }
  if (extension.sheenRoughnessFactor !== undefined) {
    parsedMaterial.uniforms.sheenRoughnessFactor = extension.sheenRoughnessFactor;
  }
  if (extension.sheenColorTexture) {
    addTexture(device, extension.sheenColorTexture, 'pbr_sheenColorSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_SHEENCOLORMAP',
        enabledUniformName: 'sheenColorMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'sheenColor'
    });
  }
  if (extension.sheenRoughnessTexture) {
    addTexture(
      device,
      extension.sheenRoughnessTexture,
      'pbr_sheenRoughnessSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_SHEENROUGHNESSMAP',
          enabledUniformName: 'sheenRoughnessMapEnabled'
        },
        gltf,
        attributes,
        textureTransformSlot: 'sheenRoughness'
      }
    );
  }
}

function parseIridescenceExtension(
  device: Device,
  extension: GLTFMaterialIridescenceExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  if (extension.iridescenceFactor !== undefined) {
    parsedMaterial.uniforms.iridescenceFactor = extension.iridescenceFactor;
  }
  if (extension.iridescenceIor !== undefined) {
    parsedMaterial.uniforms.iridescenceIor = extension.iridescenceIor;
  }
  if (
    extension.iridescenceThicknessMinimum !== undefined ||
    extension.iridescenceThicknessMaximum !== undefined
  ) {
    parsedMaterial.uniforms.iridescenceThicknessRange = [
      extension.iridescenceThicknessMinimum ?? 100,
      extension.iridescenceThicknessMaximum ?? 400
    ];
  }
  if (extension.iridescenceTexture) {
    addTexture(device, extension.iridescenceTexture, 'pbr_iridescenceSampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_IRIDESCENCEMAP',
        enabledUniformName: 'iridescenceMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'iridescence'
    });
  }
  if (extension.iridescenceThicknessTexture) {
    addTexture(
      device,
      extension.iridescenceThicknessTexture,
      'pbr_iridescenceThicknessSampler',
      parsedMaterial,
      {
        featureOptions: {
          define: 'HAS_IRIDESCENCETHICKNESSMAP'
        },
        gltf,
        attributes,
        textureTransformSlot: 'iridescenceThickness'
      }
    );
  }
}

function parseAnisotropyExtension(
  device: Device,
  extension: GLTFMaterialAnisotropyExtension | undefined,
  parsedMaterial: ParsedPBRMaterial,
  gltf?: GLTFPostprocessed,
  attributes: Record<string, any> = {}
): void {
  if (!extension) {
    return;
  }

  if (extension.anisotropyStrength !== undefined) {
    parsedMaterial.uniforms.anisotropyStrength = extension.anisotropyStrength;
  }
  if (extension.anisotropyRotation !== undefined) {
    parsedMaterial.uniforms.anisotropyRotation = extension.anisotropyRotation;
  }
  if (extension.anisotropyTexture) {
    addTexture(device, extension.anisotropyTexture, 'pbr_anisotropySampler', parsedMaterial, {
      featureOptions: {
        define: 'HAS_ANISOTROPYMAP',
        enabledUniformName: 'anisotropyMapEnabled'
      },
      gltf,
      attributes,
      textureTransformSlot: 'anisotropy'
    });
  }
}

function parseEmissiveStrengthExtension(
  extension: GLTFMaterialEmissiveStrengthExtension | undefined,
  parsedMaterial: ParsedPBRMaterial
): void {
  if (extension?.emissiveStrength !== undefined) {
    parsedMaterial.uniforms.emissiveStrength = extension.emissiveStrength;
  }
}

/** Create a texture from a glTF texture/sampler/image combo and add it to bindings */
function addTexture(
  device: Device,
  gltfTexture: GLTFTexture,
  uniformName: keyof PBRMaterialBindings,
  parsedMaterial: ParsedPBRMaterial,
  textureParseOptions: TextureParseOptions = {}
): void {
  const {featureOptions = {}, gltf, attributes = {}, textureTransformSlot} = textureParseOptions;
  const {define, enabledUniformName} = featureOptions;
  const textureCoordinateSet = resolveTextureCoordinateSet(gltfTexture as Record<string, any>);
  if (textureCoordinateSet > 1) {
    log.warn(
      `Skipping ${String(uniformName)} because ${textureCoordinateSet} is not supported; only TEXCOORD_0 and TEXCOORD_1 are currently available`
    )();
    return;
  }
  if (textureCoordinateSet === 1 && !hasGLTFAttribute(attributes, 'TEXCOORD_1')) {
    log.warn(
      `Skipping ${String(uniformName)} because it requires TEXCOORD_1 but the primitive does not provide TEXCOORD_1`
    )();
    return;
  }

  const resolvedTextureInfo = resolveTextureInfo(gltfTexture, gltf);
  const image = resolvedTextureInfo.texture?.source?.image;
  if (!image) {
    log.warn(`Skipping unresolved glTF texture for ${String(uniformName)}`)();
    return;
  }

  const baseOptions = {
    id: resolvedTextureInfo.uniformName || resolvedTextureInfo.id,
    sampler: {
      addressModeU: 'repeat',
      addressModeV: 'repeat',
      minFilter: 'linear',
      magFilter: 'linear',
      ...convertSampler(resolvedTextureInfo.texture.sampler)
    } satisfies SamplerProps
  };

  const sourceTexture = resolvedTextureInfo.texture;
  let texture = parsedMaterial.textureCache?.get(sourceTexture);
  if (!texture) {
    texture = createGLTFTexture(device, image, baseOptions);
    parsedMaterial.textureCache?.set(sourceTexture, texture);
    parsedMaterial.generatedTextures.push(texture);
  }

  parsedMaterial.bindings[uniformName] = texture;
  if (define) parsedMaterial.defines[define] = true;
  if (enabledUniformName) {
    parsedMaterial.uniforms[enabledUniformName] = true;
  }
  if (textureTransformSlot) {
    const textureTransformSlotDefinition = getTextureTransformSlotDefinition(textureTransformSlot);
    (parsedMaterial.uniforms as Record<string, any>)[textureTransformSlotDefinition.uvSetUniform] =
      textureCoordinateSet;
    (parsedMaterial.uniforms as Record<string, any>)[
      textureTransformSlotDefinition.uvTransformUniform
    ] = getTextureTransformMatrix(resolveTextureTransform(gltfTexture as Record<string, any>));
  }
}

/** Portable glTF image/sampler settings shared by format parsing and retained-scene importers. */
export type CreateGLTFTextureOptions = {
  id: string;
  sampler: SamplerProps;
  colorSpace?: 'srgb' | 'linear';
  width?: number;
  height?: number;
};

/** Uploads a source image and materializes any authored mipmap chain without duplicating loaders. */
export function createGLTFTexture(
  device: Device,
  image: ExternalImage | CompressedImage,
  options: CreateGLTFTextureOptions
): Texture {
  if ('compressed' in image) {
    return createCompressedTexture(device, image, {
      id: options.id,
      sampler: options.sampler
    });
  }

  const dimensions =
    options.width !== undefined && options.height !== undefined
      ? {width: options.width, height: options.height}
      : device.getExternalImageSize(image);
  const usesMipmaps =
    options.sampler.mipmapFilter === 'nearest' || options.sampler.mipmapFilter === 'linear';
  const mipLevels = usesMipmaps ? device.getMipLevelCount(dimensions.width, dimensions.height) : 1;
  const texture = device.createTexture({
    id: options.id,
    sampler: options.sampler,
    width: dimensions.width,
    height: dimensions.height,
    mipLevels,
    ...(usesMipmaps
      ? {usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_DST | Texture.COPY_SRC}
      : {}),
    ...(options.colorSpace
      ? {format: options.colorSpace === 'srgb' ? 'rgba8unorm-srgb' : 'rgba8unorm'}
      : {}),
    data: image
  });

  if (mipLevels > 1) {
    if (device.type === 'webgl') {
      texture.generateMipmapsWebGL();
    } else if (device.type === 'webgpu') {
      device.generateMipmapsWebGPU(texture);
    }
  }

  return texture;
}

function resolveTextureInfo(gltfTexture: GLTFTexture, gltf?: GLTFPostprocessed): GLTFTexture {
  if (gltfTexture.texture || gltfTexture.index === undefined || !gltf?.textures) {
    return gltfTexture;
  }

  const resolvedTextureEntry = gltf.textures[gltfTexture.index] as
    | Partial<GLTFTexture>
    | GLTFTexture['texture']
    | undefined;
  if (!resolvedTextureEntry) {
    return gltfTexture;
  }

  if ('texture' in resolvedTextureEntry && resolvedTextureEntry.texture) {
    return {
      ...resolvedTextureEntry,
      ...gltfTexture,
      texture: resolvedTextureEntry.texture
    } as GLTFTexture;
  }

  if (!('source' in resolvedTextureEntry)) {
    return gltfTexture;
  }

  return {
    ...gltfTexture,
    texture: resolvedTextureEntry
  };
}

function createCompressedTextureFallback(
  device: Device,
  baseOptions: {id: string; sampler: SamplerProps}
): Texture {
  return device.createTexture({
    ...baseOptions,
    format: 'rgba8unorm',
    width: 1,
    height: 1,
    mipLevels: 1
  });
}

function resolveCompressedTextureFormat(level: CompressedMipLevel): TextureFormat | undefined {
  return level.textureFormat;
}

/**
 * Maximum mip levels that can be filled for a compressed texture.
 * texStorage2D allocates level i at (baseW >> i) × (baseH >> i).
 * Compressed formats can't upload data for levels smaller than one block,
 * so we stop before either dimension drops below the block size.
 */
function getMaxCompressedMipLevels(
  baseWidth: number,
  baseHeight: number,
  format: TextureFormat
): number {
  const {blockWidth = 1, blockHeight = 1} = textureFormatDecoder.getInfo(format);
  let count = 1;
  for (let i = 1; ; i++) {
    const w = Math.max(1, baseWidth >> i);
    const h = Math.max(1, baseHeight >> i);
    if (w < blockWidth || h < blockHeight) break;
    count++;
  }
  return count;
}

/**
 * Create a texture from compressed image data produced by loaders.gl.
 * Handles current loaders.gl compressed image layouts:
 *
 *   current:      {compressed, mipmaps: true, data: [{data, width, height, textureFormat}, ...]}
 *   forward:      {compressed, mipmaps: [{data, width, height, textureFormat}, ...]}
 */
export function createCompressedTexture(
  device: Device,
  image: CompressedImage,
  baseOptions: {id: string; sampler: SamplerProps}
): Texture {
  // Normalize mip levels from all known loaders.gl formats
  let levels: CompressedMipLevel[];

  if (Array.isArray((image as any).data) && (image as any).data[0]?.data) {
    // loaders.gl current format: image.data is Array of mip-level objects
    levels = (image as CompressedImageDataArray).data;
  } else if ('mipmaps' in image && Array.isArray((image as CompressedImageMipmapArray).mipmaps)) {
    // Hypothetical future format: image.mipmaps is an Array
    levels = (image as CompressedImageMipmapArray).mipmaps;
  } else {
    levels = [];
  }

  if (levels.length === 0 || !levels[0]?.data) {
    log.warn(
      'createCompressedTexture: compressed image has no valid mip levels, creating fallback'
    )();
    return createCompressedTextureFallback(device, baseOptions);
  }

  const baseLevel = levels[0];
  const baseWidth = baseLevel.width ?? (image as any).width ?? 0;
  const baseHeight = baseLevel.height ?? (image as any).height ?? 0;

  if (baseWidth <= 0 || baseHeight <= 0) {
    log.warn('createCompressedTexture: base level has invalid dimensions, creating fallback')();
    return createCompressedTextureFallback(device, baseOptions);
  }

  const format = resolveCompressedTextureFormat(baseLevel);

  if (!format) {
    log.warn('createCompressedTexture: compressed image has no textureFormat, creating fallback')();
    return createCompressedTextureFallback(device, baseOptions);
  }

  if (!device.isTextureFormatSupported(format)) {
    log.warn(
      `createCompressedTexture: ${device.type} device does not support '${format}', creating fallback`
    )();
    return createCompressedTextureFallback(device, baseOptions);
  }

  // Validate mip levels: truncate chain at first invalid level.
  // Levels must be contiguous, so we stop at the first level that has
  // a format mismatch, missing data, non-positive dimensions, or
  // dimensions that don't match what texStorage2D will allocate.
  //
  // For block-compressed formats (ASTC, BC, ETC2), texStorage2D allocates
  // mip levels down to 1×1 texels, but compressed data can't be smaller
  // than one block (e.g. 4×4 for ASTC-4x4). Cap the chain so we never
  // try to upload data whose block-aligned size exceeds the allocated level.
  const maxMipLevels = getMaxCompressedMipLevels(baseWidth, baseHeight, format);
  const levelLimit = Math.min(levels.length, maxMipLevels);

  let validLevelCount = 1;
  for (let i = 1; i < levelLimit; i++) {
    const level = levels[i];
    if (!level.data || level.width <= 0 || level.height <= 0) {
      log.warn(`createCompressedTexture: mip level ${i} has invalid data/dimensions, truncating`)();
      break;
    }
    const levelFormat = resolveCompressedTextureFormat(level);
    if (levelFormat && levelFormat !== format) {
      log.warn(
        `createCompressedTexture: mip level ${i} format '${levelFormat}' differs from base '${format}', truncating`
      )();
      break;
    }
    const expectedW = Math.max(1, baseWidth >> i);
    const expectedH = Math.max(1, baseHeight >> i);
    if (level.width !== expectedW || level.height !== expectedH) {
      log.warn(
        `createCompressedTexture: mip level ${i} dimensions ${level.width}x${level.height} ` +
          `don't match expected ${expectedW}x${expectedH}, truncating`
      )();
      break;
    }
    validLevelCount++;
  }

  const texture = device.createTexture({
    ...baseOptions,
    format,
    usage: Texture.TEXTURE | Texture.COPY_DST,
    width: baseWidth,
    height: baseHeight,
    mipLevels: validLevelCount,
    data: baseLevel.data
  });

  // Upload additional validated mip levels
  for (let i = 1; i < validLevelCount; i++) {
    texture.writeData(levels[i].data, {
      width: levels[i].width,
      height: levels[i].height,
      mipLevel: i
    });
  }

  return texture;
}

/*
/**
 * Parses a GLTF material definition into uniforms and parameters for the PBR shader module
 *
export class PBRMaterialParser {
  readonly device: Device;

  readonly defines: Record<string, boolean>;
  readonly bindings: Record<string, Binding>;
  readonly uniforms: Record<string, any>;
  readonly parameters: Record<string, any>;

  /** Hold on to generated textures, we destroy them in the destroy method *
  readonly generatedTextures: Texture[];

  constructor(device: Device, props: PBRMaterialParserProps) {
    const {attributes, material, pbrDebug, imageBasedLightingEnvironment, lights, useTangents} =
      props;
    this.device = device;

    this.defines = {
      // TODO: Use EXT_sRGB if available (Standard in WebGL 2.0)
      MANUAL_SRGB: true,
      SRGB_FAST_APPROXIMATION: true
    };

    if (this.device.features.has('glsl-texture-lod')) {
      this.defines.USE_TEX_LOD = true;
    }

    this.uniforms = {
      // TODO: find better values?
      camera: [0, 0, 0], // Model should override

      metallicRoughnessValues: [1, 1] // Default is 1 and 1
    };

    this.bindings = {};

    this.parameters = {};
    this.generatedTextures = [];

    if (imageBasedLightingEnvironment) {
      this.bindings.pbr_diffuseEnvSampler = imageBasedLightingEnvironment.getDiffuseEnvSampler();
      this.bindings.pbr_specularEnvSampler = imageBasedLightingEnvironment.getSpecularEnvSampler();
      this.bindings.pbr_brdfLUT = imageBasedLightingEnvironment.getBrdfTexture();
      this.uniforms.scaleIBLAmbient = [1, 1];
    }

    if (pbrDebug) {
      // Override final color for reference app visualization
      // of various parameters in the lighting equation.
      this.uniforms.scaleDiffBaseMR = [0, 0, 0, 0];
      this.uniforms.scaleFGDSpec = [0, 0, 0, 0];
    }

    this.defineIfPresent(hasGLTFAttribute(attributes, 'NORMAL'), 'HAS_NORMALS');
    this.defineIfPresent(hasGLTFAttribute(attributes, 'TANGENT') && useTangents, 'HAS_TANGENTS');
    this.defineIfPresent(hasGLTFAttribute(attributes, 'TEXCOORD_0'), 'HAS_UV');
    this.defineIfPresent(hasGLTFAttribute(attributes, 'COLOR_0'), 'HAS_COLORS');

    this.defineIfPresent(imageBasedLightingEnvironment, 'USE_IBL');
    this.defineIfPresent(lights, 'USE_LIGHTS');
    this.defineIfPresent(pbrDebug, 'PBR_DEBUG');

    if (material) {
      this.parseMaterial(material);
    }
  }

  /**
   * Destroy all generated resources to release memory.
   *
  destroy(): void {
    this.generatedTextures.forEach(texture => texture.destroy());
  }

  /** Add a define if the the value is non-nullish *
  defineIfPresent(value: unknown, name: string): void {
    if (value) {
      this.defines[name] = 1;
    }
  }

  /** Parse GLTF material record *
  parseMaterial(material) {
    this.uniforms.unlit = Boolean(material.unlit);

    if (material.pbrMetallicRoughness) {
      this.parsePbrMetallicRoughness(material.pbrMetallicRoughness);
    }
    if (material.normalTexture) {
      this.addTexture(material.normalTexture, 'pbr_normalSampler', 'HAS_NORMALMAP');

      const {scale = 1} = material.normalTexture;
      this.uniforms.normalScale = scale;
    }
    if (material.occlusionTexture) {
      this.addTexture(material.occlusionTexture, 'pbr_occlusionSampler', 'HAS_OCCLUSIONMAP');

      const {strength = 1} = material.occlusionTexture;
      this.uniforms.occlusionStrength = strength;
    }
    if (material.emissiveTexture) {
      this.addTexture(material.emissiveTexture, 'pbr_emissiveSampler', 'HAS_EMISSIVEMAP');
      this.uniforms.emissiveFactor = material.emissiveFactor || [0, 0, 0];
    }
    if (material.alphaMode === 'MASK') {
      const {alphaCutoff = 0.5} = material;
      this.defines.ALPHA_CUTOFF = true;
      this.uniforms.u_AlphaCutoff = alphaCutoff;
    } else if (material.alphaMode === 'BLEND') {
      log.warn('BLEND alphaMode might not work well because it requires mesh sorting')();
      Object.assign(this.parameters, {
        blend: true,
        blendEquation: GLEnum.FUNC_ADD,
        blendFunc: [
          GLEnum.SRC_ALPHA,
          GLEnum.ONE_MINUS_SRC_ALPHA,
          GLEnum.ONE,
          GLEnum.ONE_MINUS_SRC_ALPHA
        ]
      });
    }
  }

  /** Parse GLTF material sub record *
  parsePbrMetallicRoughness(pbrMetallicRoughness) {
    if (pbrMetallicRoughness.baseColorTexture) {
      this.addTexture(
        pbrMetallicRoughness.baseColorTexture,
        'pbr_baseColorSampler',
        'HAS_BASECOLORMAP'
      );
    }
    this.uniforms.baseColorFactor = pbrMetallicRoughness.baseColorFactor || [1, 1, 1, 1];

    if (pbrMetallicRoughness.metallicRoughnessTexture) {
      this.addTexture(
        pbrMetallicRoughness.metallicRoughnessTexture,
        'pbr_metallicRoughnessSampler',
        'HAS_METALROUGHNESSMAP'
      );
    }
    const {metallicFactor = 1, roughnessFactor = 1} = pbrMetallicRoughness;
    this.uniforms.metallicRoughnessValues = [metallicFactor, roughnessFactor];
  }

  /** Create a texture from a glTF texture/sampler/image combo and add it to bindings *
  addTexture(gltfTexture, name, define = null) {
    const parameters = gltfTexture?.texture?.sampler?.parameters || {};

    const image = gltfTexture.texture.source.image;
    let textureOptions;
    let specialTextureParameters = {};
    if (image.compressed) {
      textureOptions = image;
      specialTextureParameters = {
        [GLEnum.TEXTURE_MIN_FILTER]:
          image.data.length > 1 ? GLEnum.LINEAR_MIPMAP_NEAREST : GLEnum.LINEAR
      };
    } else {
      // Texture2D accepts a promise that returns an image as data (Async Textures)
      textureOptions = {data: image};
    }

    const texture: Texture = this.device.createTexture({
      id: gltfTexture.name || gltfTexture.id,
      parameters: {
        ...parameters,
        ...specialTextureParameters
      },
      pixelStore: {
        [GLEnum.UNPACK_FLIP_Y_WEBGL]: false
      },
      ...textureOptions
    });
    this.bindings[name] = texture;
    this.defineIfPresent(define, define);
    this.generatedTextures.push(texture);
  }
}
*/
