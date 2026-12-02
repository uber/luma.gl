// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {CommandEncoder, Framebuffer, RenderPass, Texture} from '@luma.gl/core';

/** Per-frame inputs for ordered raster glass capture and compositing. */
export type LayeredGlassProps<Layer> = {
  /** Ordered groups, far to near. The application decides group boundaries and sort order. */
  layers: Iterable<Layer>;
  /** Opaque scene color before the first layer. It must support texture copies. */
  sourceTexture: Texture;
  /** Borrowed refraction snapshot, distinct from all layer outputs. */
  refractionTexture: Texture;
  /** Borrowed backface color and depth target, cleared before each layer. */
  backfaceFramebuffer: Framebuffer;
  /** Upload the backface draw's resources before starting its render pass. */
  prepareBackfaces?(layer: Layer, commandEncoder: CommandEncoder): void;
  /** Draw backface normals and depth with the material's backface pipeline. */
  drawBackfaces(layer: Layer, renderPass: RenderPass): void;
  /**
   * Composite a layer using the freshly captured backfaces and refraction snapshot.
   * Record into the same encoder and return the color for the next layer.
   * This callback can use A-buffer, weighted blending, or ordered alpha.
   */
  compose(layer: Layer, sourceTexture: Texture, commandEncoder: CommandEncoder): Texture;
};

/**
 * Capture backfaces, snapshot the accumulated color, and composite each glass group.
 *
 * This packages the ordered raster-glass sequence used by MRC Packet Spraying.
 * The caller owns all textures, material bindings, depth tests, and submission.
 * Ordering is between groups. Surfaces within a group read the same snapshot.
 */
export function encodeLayeredGlass<Layer>(
  commandEncoder: CommandEncoder,
  props: LayeredGlassProps<Layer>
): Texture {
  let output = props.sourceTexture;
  for (const layer of props.layers) {
    props.prepareBackfaces?.(layer, commandEncoder);
    const backfaces = commandEncoder.beginRenderPass({
      framebuffer: props.backfaceFramebuffer,
      clearColor: [0, 0, 0, 0],
      clearDepth: 0
    });
    try {
      props.drawBackfaces(layer, backfaces);
    } finally {
      backfaces.end();
    }
    commandEncoder.copyTextureToTexture({
      sourceTexture: output,
      destinationTexture: props.refractionTexture
    });
    output = props.compose(layer, output, commandEncoder);
  }
  return output;
}
