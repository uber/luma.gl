// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device, Texture} from '@luma.gl/core/api';

/** Loads the reference SMAA area and packed search lookup textures for the gallery. */
export async function loadSMAALookups(device: Device): Promise<Record<string, Texture>> {
  const requests = [
    {
      name: 'smaaAreaTexture',
      url: new URL('./assets/smaa-area.bin', import.meta.url),
      width: 160,
      height: 560,
      format: 'rg8unorm'
    },
    {
      name: 'smaaSearchTexture',
      url: new URL('./assets/smaa-search.bin', import.meta.url),
      width: 64,
      height: 16,
      format: 'r8unorm'
    }
  ] as const;
  const data = await Promise.all(
    requests.map(async ({url}) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Could not load SMAA lookup ' + url);
      return new Uint8Array(await response.arrayBuffer());
    })
  );
  const textures: Record<string, Texture> = {};
  try {
    requests.forEach(({name, width, height, format}, index) => {
      textures[name] = device.createTexture({
        id: name,
        width,
        height,
        format,
        data: data[index],
        sampler: {
          minFilter: 'linear',
          magFilter: 'linear',
          addressModeU: 'clamp-to-edge',
          addressModeV: 'clamp-to-edge'
        }
      });
    });
    return textures;
  } catch (error) {
    for (const texture of Object.values(textures)) texture.destroy();
    throw error;
  }
}
