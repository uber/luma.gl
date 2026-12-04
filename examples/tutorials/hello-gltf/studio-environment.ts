// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';
import {createPrefilteredEnvironment} from '@luma.gl/engine/lighting';

/** Neutral studio walls and two broad softboxes reveal the material's own reflection colors. */
export function createStudioEnvironment(device: Device) {
  const width = 64;
  const height = 32;
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const softbox =
        row > 4 && row < 19 && ((column > 7 && column < 18) || (column > 39 && column < 55));
      const brightness = softbox ? 255 : row < height / 2 ? 75 : 24;
      data.set([brightness, brightness, brightness, 255], (row * width + column) * 4);
    }
  }
  const source = device.createTexture({width, height, format: 'rgba8unorm', data});
  try {
    return createPrefilteredEnvironment(device, {
      source,
      format: 'rgba8unorm',
      size: 32,
      irradianceSize: 8,
      brdfLUTSize: 32,
      sampleCount: 32
    });
  } finally {
    source.destroy();
  }
}
