// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Binding, Device, Texture} from '@luma.gl/core/api';
import type {Material} from '../api/material/material';
import {MaterialFactory} from '../api/material/material-factory';
import {type TextureBindingSource} from '@luma.gl/core/dynamic';
import {type PBRMaterialBindings, type PBRMaterialUniforms, pbrMaterial} from '@luma.gl/shaders';

/** Concrete or deferred texture resources accepted by the shared PBR material factory. */
export type PBRMaterialResources = Record<string, Binding | TextureBindingSource>;

/** Typed material instance backed by the canonical shaders PBR module. */
export type PBRMaterial = Material<{pbrMaterial: PBRMaterialUniforms}, PBRMaterialResources>;

/** Options used to create a reusable physically based material. */
export type CreatePBRMaterialOptions = {
  /** Optional application-provided material identifier. */
  id?: string;
  /** Canonical glTF-compatible physically based material uniforms. */
  uniforms?: PBRMaterialUniforms;
  /** Material-scoped borrowed texture bindings; absent maps do not allocate fallback resources. */
  bindings?: Partial<PBRMaterialBindings<Texture>> | PBRMaterialResources;
  /** Existing compatible factory reused across materials in the same scene. */
  factory?: MaterialFactory<{pbrMaterial: PBRMaterialUniforms}, PBRMaterialResources>;
};

/** Creates a material factory that owns the canonical PBR group-3 binding schema. */
export function createPBRMaterialFactory(
  device: Device
): MaterialFactory<{pbrMaterial: PBRMaterialUniforms}, PBRMaterialResources> {
  return new MaterialFactory(device, {modules: [pbrMaterial]});
}

/** Creates a typed shared PBR material without introducing a format-specific material runtime. */
export function createPBRMaterial(
  device: Device,
  options: CreatePBRMaterialOptions = {}
): PBRMaterial {
  const materialFactory = options.factory || createPBRMaterialFactory(device);
  const bindings: PBRMaterialResources = {};

  for (const [bindingName, binding] of Object.entries(options.bindings || {})) {
    if (binding && materialFactory.ownsBinding(bindingName)) {
      bindings[bindingName] = binding;
    }
  }

  const material = materialFactory.createMaterial({id: options.id, bindings});
  material.setProps({
    pbrMaterial: {
      ...getPBRMaterialMapUniforms(bindings),
      ...options.uniforms
    }
  });
  return material;
}

/** Returns texture-presence flags matching the canonical PBR shader bindings. */
export function getPBRMaterialMapUniforms(
  bindings: Partial<PBRMaterialBindings<Texture>> | PBRMaterialResources
): Partial<PBRMaterialUniforms> {
  return {
    baseColorMapEnabled: Boolean(bindings.pbr_baseColorSampler),
    normalMapEnabled: Boolean(bindings.pbr_normalSampler),
    lightmapMapEnabled: Boolean(bindings.pbr_lightmapSampler),
    emissiveMapEnabled: Boolean(bindings.pbr_emissiveSampler),
    metallicRoughnessMapEnabled: Boolean(bindings.pbr_metallicRoughnessSampler),
    occlusionMapEnabled: Boolean(bindings.pbr_occlusionSampler),
    specularColorMapEnabled: Boolean(bindings.pbr_specularColorSampler),
    specularIntensityMapEnabled: Boolean(bindings.pbr_specularIntensitySampler),
    transmissionMapEnabled: Boolean(bindings.pbr_transmissionSampler),
    clearcoatMapEnabled: Boolean(bindings.pbr_clearcoatSampler),
    clearcoatRoughnessMapEnabled: Boolean(bindings.pbr_clearcoatRoughnessSampler),
    sheenColorMapEnabled: Boolean(bindings.pbr_sheenColorSampler),
    sheenRoughnessMapEnabled: Boolean(bindings.pbr_sheenRoughnessSampler),
    iridescenceMapEnabled: Boolean(bindings.pbr_iridescenceSampler),
    anisotropyMapEnabled: Boolean(bindings.pbr_anisotropySampler),
    bumpMapEnabled: Boolean(bindings.pbr_bumpSampler),
    diffuseTransmissionMapEnabled: Boolean(bindings.pbr_diffuseTransmissionSampler),
    diffuseTransmissionColorMapEnabled: Boolean(bindings.pbr_diffuseTransmissionColorSampler),
    multiscatterColorMapEnabled: Boolean(bindings.pbr_multiscatterColorSampler)
  };
}
