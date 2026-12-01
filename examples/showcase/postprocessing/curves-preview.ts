// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device, Texture} from '@luma.gl/core/api';

/** Creates a small example curve texture with separate RGB color adjustments. */
export function makeCurvesPreviewTexture(device: Device): Texture {
  const width = 256;
  const data = new Uint8Array(width * 4);
  for (let index = 0; index < width; index++) {
    const input = index / (width - 1);
    data.set(
      [
        Math.round(255 * input ** 0.65),
        Math.round(255 * input ** 0.92),
        Math.round(255 * (input * 0.7 + 0.08)),
        index
      ],
      index * 4
    );
  }
  return device.createTexture({
    id: 'postprocessing-curves-preview',
    width,
    height: 1,
    format: 'rgba8unorm',
    data,
    sampler: {minFilter: 'linear', magFilter: 'linear'}
  });
}
