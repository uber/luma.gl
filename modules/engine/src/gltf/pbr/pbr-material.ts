// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Texture, Parameters} from '@luma.gl/core/api';
import {
  IBLBindings,
  PBRMaterialBindings,
  PBRMaterialUniforms,
  PBRProjectionProps,
  PBRSceneUniforms
} from '@luma.gl/shaders';

type ParsedPBRMaterialUniforms = Partial<
  PBRProjectionProps &
    PBRMaterialUniforms &
    Pick<PBRSceneUniforms, 'environmentIntensity' | 'environmentRotation' | 'environmentMipCount'>
> & {
  clearcoatRoughnessMapEnabled?: boolean;
  sheenRoughnessMapEnabled?: boolean;
};

/** Material state extracted from a glTF primitive for consumption by the PBR shader module. */
export type ParsedPBRMaterial = {
  /** Shader defines inferred from geometry and material features. */
  readonly defines: Record<string, boolean>;
  /** Texture and sampler bindings for the PBR shader module. */
  readonly bindings: Partial<PBRMaterialBindings<Texture> & IBLBindings<Texture>>;
  /** Uniform values for the projection, PBR material and PBR scene shader modules. */
  readonly uniforms: ParsedPBRMaterialUniforms;
  /** Render pipeline parameters derived from the glTF material. */
  readonly parameters: Parameters;
  /** @deprecated Use parameters */
  readonly glParameters: Record<string, any>;
  /** @internal Shared by material slots during a single scene parse. */
  readonly textureCache?: Map<object, Texture>;
  /** List of all generated textures, makes it easy to destroy them later */
  readonly generatedTextures: Texture[];
};
