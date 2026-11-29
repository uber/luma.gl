// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/**
 * Named scene textures consumed by fullscreen effects.
 *
 * Use borrowed textures with EffectRenderer or GPUSimpleGraph, graph texture
 * views with GPUCommandGraph, and logical texture names with GPUGraph.
 * Destructure color as the input and pass the remaining properties as bindings.
 * Supply the optional fields required by the selected effect stack.
 */
export type SceneEffectAttachments<TextureBinding, ColorBinding = TextureBinding> = {
  /** Scene color in the effect chain's working color space. */
  color: ColorBinding;
  /** Sampleable hardware depth from the projection used to render color. */
  depthTexture?: TextureBinding;
  /** View-space unit normal encoded in RGB as normal * 0.5 + 0.5, with roughness in A. */
  normalTexture?: TextureBinding;
  /** Current-minus-previous unjittered top-left UV motion in RG at render resolution. */
  velocityTexture?: TextureBinding;
  /** Selection coverage in R. Resolve discrete object IDs before constructing this mask. */
  selectionTexture?: TextureBinding;
  /** Sampleable exposure state, in the format required by its consumer. */
  exposureTexture?: TextureBinding;
};
