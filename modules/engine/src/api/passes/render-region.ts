// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device, RenderPassParameters} from '@luma.gl/core/api';

/** Rectangle expressed as top-left origin and size in pixels. */
type PixelRect = readonly [left: number, top: number, width: number, height: number];

/** Destination-relative rectangles in top-left integer framebuffer pixels. */
export type RenderRegion = {
  /** Viewport fully contained in the destination. */
  bounds: PixelRect;
  /** Optional additional write restriction in destination coordinates. */
  clip?: PixelRect;
};

/** Resolve dynamic viewport and scissor parameters. Load attachments when drawing over other views. */
export function getRenderRegionParameters(
  device: Device,
  target: {width: number; height: number},
  region: RenderRegion
): RenderPassParameters {
  const [left, top, width, height] = region.bounds;
  const right = left + width;
  const bottom = top + height;
  if (
    !region.bounds.every(Number.isSafeInteger) ||
    left < 0 ||
    top < 0 ||
    width <= 0 ||
    height <= 0 ||
    right > target.width ||
    bottom > target.height
  ) {
    throw new RangeError('Invalid render region bounds');
  }
  const clip = region.clip ?? region.bounds;
  if (!clip.every(Number.isSafeInteger) || clip[2] < 0 || clip[3] < 0) {
    throw new RangeError('Invalid render region clip');
  }
  const clipLeft = Math.min(right, Math.max(left, clip[0]));
  const clipTop = Math.min(bottom, Math.max(top, clip[1]));
  const clipWidth = Math.max(0, Math.min(right, clip[0] + clip[2]) - clipLeft);
  const clipHeight = Math.max(0, Math.min(bottom, clip[1] + clip[3]) - clipTop);
  const bottomUp = device.type === 'webgl';
  return {
    viewport: [left, bottomUp ? target.height - bottom : top, width, height],
    scissorRect: [
      clipLeft,
      bottomUp ? target.height - clipTop - clipHeight : clipTop,
      clipWidth,
      clipHeight
    ]
  };
}
