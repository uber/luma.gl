// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device, Texture} from '@luma.gl/core/api';

/** Position shared by the preview mask and the focused light-shafts controls. */
export const OPTICAL_PREVIEW_LIGHT_POSITION = [0.65, 0.36] as const;

/** Preview emission and visibility fields borrowed by the gallery effects. */
type OpticalPreviewTextures = {highlightTexture: Texture; lightShaftsMask: Texture};

/** Generates the selected highlights and the occluded light-source mask for the gallery. */
export function makeOpticalPreviewTextures(device: Device): OpticalPreviewTextures {
  const size = 64;
  const highlights = new Uint8Array(size * size * 4);
  const visibility = new Uint8Array(size * size);
  const [lightX, lightY] = OPTICAL_PREVIEW_LIGHT_POSITION;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const x = (column + 0.5) / size;
      const textureY = (row + 0.5) / size;
      const y = device.type === 'webgl' ? 1 - textureY : textureY;
      const distance = Math.hypot(x - lightX, y - lightY);
      const mainGlow = Math.exp(-520 * distance * distance);
      const secondaryGlow = 0.5 * Math.exp(-960 * ((x - 0.37) ** 2 + (y - 0.56) ** 2));
      const pixel = row * size + column;
      highlights.set(
        [
          255 * mainGlow + 45 * secondaryGlow,
          170 * mainGlow + 170 * secondaryGlow,
          96 * mainGlow + 255 * secondaryGlow,
          255
        ],
        pixel * 4
      );
      const angle = Math.atan2(y - lightY, x - lightX);
      const openSector = Math.sin(angle * 8) > -0.55;
      visibility[pixel] = openSector ? 255 * Math.max(0, 1 - distance / 0.14) : 0;
    }
  }
  const sampler = {
    minFilter: 'linear',
    magFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge'
  } as const;
  return {
    highlightTexture: device.createTexture({
      id: 'postprocessing-highlight-field',
      width: size,
      height: size,
      format: 'rgba8unorm',
      data: highlights,
      sampler
    }),
    lightShaftsMask: device.createTexture({
      id: 'postprocessing-shafts-visibility',
      width: size,
      height: size,
      format: 'r8unorm',
      data: visibility,
      sampler
    })
  };
}
