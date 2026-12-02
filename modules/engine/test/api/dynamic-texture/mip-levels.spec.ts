// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGLTestDevice} from '@luma.gl/core/test-utils';
import {DynamicTexture} from '../../../src/api/index';

// Verify that specifying mipLevels: 0 is clamped to at least 1
// See issue or commit reference for details.
it('DynamicTexture#mipLevels clamped to minimum 1', async () => {
  const device = await getWebGLTestDevice();
  const texture = new DynamicTexture(device, {
    data: {data: new Uint8Array(4), width: 1, height: 1},
    mipLevels: 0
  });
  await texture.ready;
  expect(texture.texture.mipLevels, 'mipLevels set to 1 when specified as 0').toBe(1);
  texture.destroy();
  void 0;
});
