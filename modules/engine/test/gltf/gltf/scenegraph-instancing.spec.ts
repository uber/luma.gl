// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {load} from '@loaders.gl/core';
import {GLTFLoader} from '@loaders.gl/scene/gltf';
import {getTestDevices} from '@luma.gl/core/test-utils';
import {Scenegraph} from '@luma.gl/engine/scenegraph';
import {
  createScenegraphAssetFromGLTF,
  GLTFAnimatedCrowd,
  postProcessGLTF
} from '@luma.gl/engine/gltf';
import {Model} from '@luma.gl/engine/api';
import {Matrix4} from '@math.gl/core/matrix';
import {it, expect, vi} from 'vitest';

it('renders 100 then 50 placements with one shared primitive model', async () => {
  const source = postProcessGLTF(
    await load('/examples/anari/scenes/public/gltf/SimpleSkin.gltf', GLTFLoader)
  );
  // The animated joint starts at identity in the first clip. Author a half turn instead.
  source.nodes[2].rotation = [0, 0, 1, 0];
  const devices = await getTestDevices(['webgl', 'webgpu']);
  expect(devices.length).toBeGreaterThan(0);
  for (const device of devices) {
    const graph = new Scenegraph();
    const asset = createScenegraphAssetFromGLTF(device, source, {capacity: 100});
    // Allocate the render target before tracking resources owned by the imported batch.
    const framebuffer = device.createFramebuffer({
      width: 32,
      height: 32,
      colorAttachments: [device.preferredColorFormat],
      depthStencilAttachment: 'depth24plus'
    });
    const textures = vi.spyOn(device, 'createTexture');
    const draw = vi.spyOn(Model.prototype, 'draw');
    const addActors = vi.spyOn(GLTFAnimatedCrowd.prototype, 'addActors');
    const buffers = vi.spyOn(device, 'createBuffer');
    try {
      const placements = Array.from({length: 100}, (_, index) => {
        const placement = graph.instantiate(asset);
        placement.setMatrix(new Matrix4().translate([index, 0, 0]));
        return placement;
      });
      const render = () => {
        const pass = device.beginRenderPass({framebuffer});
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
      const actor = addActors.mock.results[0].value[0];
      expect(actor.getNode(2)?.matrix[0]).toBeCloseTo(-1);
      expect(source.animations.length).toBeGreaterThan(0);
      const model = draw.mock.contexts[0];
      expect(model.instanceCount).toBe(100);
      for (const placement of placements.slice(0, 50)) placement.destroy();
      placements[50].setMatrix(new Matrix4().translate([0, 1, 0]));
      render();
      expect(draw.mock.contexts[1]).toBe(model);
      expect(model.instanceCount).toBe(50);
      const transformBuffers = () =>
        buffers.mock.results.flatMap(result =>
          result.type === 'return' && result.value.id.includes('instanceModelMatrixCol')
            ? [result.value]
            : []
        );
      const originalBuffers = transformBuffers();
      expect(originalBuffers).toHaveLength(4);
      for (const placement of placements.slice(50)) placement.destroy();
      placements[99].destroy();
      expect(originalBuffers.every(buffer => buffer.destroyed)).toBe(true);
      expect(graph.ownedResources).toHaveLength(0);
      graph.instantiate(asset);
      graph.instantiate(asset);
      graph.root.destroy();
      expect(graph.ownedResources).toHaveLength(0);
      const replacement = graph.instantiate(asset);
      render();
      expect(draw.mock.contexts[2].instanceCount).toBe(1);
      graph.root.remove(replacement);
      graph.destroy();
      graph.destroy();
      expect(transformBuffers()).toHaveLength(12);
      expect(transformBuffers().every(buffer => buffer.destroyed)).toBe(true);
      expect(
        buffers.mock.results.every(result => result.type === 'return' && result.value.destroyed)
      ).toBe(true);
      expect(
        textures.mock.results.every(result => result.type === 'return' && result.value.destroyed)
      ).toBe(true);
      expect(asset.destroyed).toBe(false);
    } finally {
      textures.mockRestore();
      buffers.mockRestore();
      draw.mockRestore();
      addActors.mockRestore();
      graph.destroy();
      asset.destroy();
      framebuffer.destroy();
    }
  }
});
