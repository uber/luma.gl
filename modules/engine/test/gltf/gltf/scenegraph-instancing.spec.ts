// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {load} from '@loaders.gl/core';
import {GLTFLoader} from '@loaders.gl/scene/gltf';
import {getTestDevices} from '@luma.gl/core/test-utils';
import {Scenegraph} from '@luma.gl/engine/scenegraph';
import {createScenegraphAssetFromGLTF, postProcessGLTF} from '@luma.gl/engine/gltf';
import {Model} from '@luma.gl/engine/api';
import {Matrix4} from '@math.gl/core/matrix';
import {it, expect, vi} from 'vitest';

it('renders 100 then 50 placements with one shared primitive model', async () => {
  const source = postProcessGLTF(
    await load('/examples/anari/scenes/public/gltf/SimpleSkin.gltf', GLTFLoader)
  );
  const devices = await getTestDevices(['webgl', 'webgpu']);
  expect(devices.length).toBeGreaterThan(0);
  for (const device of devices) {
    const graph = new Scenegraph();
    const asset = createScenegraphAssetFromGLTF(device, source, {capacity: 100});
    const draw = vi.spyOn(Model.prototype, 'draw');
    try {
      const placements = Array.from({length: 100}, (_, index) => {
        const placement = graph.instantiate(asset);
        placement.setMatrix(new Matrix4().translate([index, 0, 0]));
        return placement;
      });
      const render = () => {
        const pass = device.beginRenderPass();
        try {
          expect(
            graph.draw(pass, {viewProjectionMatrix: new Matrix4(), cameraPosition: [0, 0, 4]})
          ).toBe(1);
        } finally {
          pass.end();
          device.submit();
        }
      };
      render();
      const model = draw.mock.contexts[0];
      expect(model.instanceCount).toBe(100);
      for (const placement of placements.slice(0, 50)) placement.destroy();
      placements[50].setMatrix(new Matrix4().translate([0, 1, 0]));
      render();
      expect(draw.mock.contexts[1]).toBe(model);
      expect(model.instanceCount).toBe(50);
      graph.destroy();
      expect(asset.destroyed).toBe(false);
    } finally {
      draw.mockRestore();
      graph.destroy();
      asset.destroy();
    }
  }
});
