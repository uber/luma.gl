// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {load} from '@loaders.gl/core';
import {GLTFLoader} from '@loaders.gl/scene/gltf';
import {Buffer, Texture} from '@luma.gl/core/api';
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
    // Allocate the render target before tracking resources owned by the imported batch.
    const framebuffer = device.createFramebuffer({
      width: 32,
      height: 32,
      colorAttachments: [device.preferredColorFormat],
      depthStencilAttachment: 'depth24plus'
    });
    const textures = vi.spyOn(device, 'createTexture');
    const draw = vi.spyOn(Model.prototype, 'draw');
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
      expect(transformBuffers()).toHaveLength(8);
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
      graph.destroy();
      asset.destroy();
      framebuffer.destroy();
    }
  }
});

it('replays independent WebGPU camera slots in either order within one render pass', async context => {
  const [device] = await getTestDevices(['webgpu']);
  if (!device) return context.skip();
  const source = postProcessGLTF(
    await load('/examples/anari/scenes/public/gltf/SimpleSkin.gltf', GLTFLoader)
  );
  const graph = new Scenegraph();
  const asset = createScenegraphAssetFromGLTF(device, source, {capacity: 2});
  const target = device.createTexture({
    width: 64,
    height: 32,
    format: 'rgba8unorm',
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const framebuffer = device.createFramebuffer({
    width: 64,
    height: 32,
    colorAttachments: [target],
    depthStencilAttachment: 'depth24plus'
  });
  const readback = device.createBuffer({
    byteLength: 64 * 32 * 4,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  const recordings = vi.spyOn(device, 'createRenderBundleEncoder');
  try {
    graph.instantiate(asset);
    for (const reverse of [false, true]) {
      const pass = device.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 0], clearDepth: 1});
      for (const index of reverse ? [1, 0] : [0, 1]) {
        pass.setParameters({viewport: [index * 32, 0, 32, 32]});
        const visible = reverse ? index === 1 : index === 0;
        graph.draw(pass, {
          id: String(index),
          viewProjectionMatrix: new Matrix4().translate([visible ? 0 : 10, -0.5, 0.5]),
          cameraPosition: [0, 0, 4]
        });
      }
      pass.end();
      device.submit();
      target.readBuffer({width: 64, height: 32}, readback);
      const pixels = await readback.readAsync();
      const covered = [0, 0];
      for (let pixel = 0; pixel < 64 * 32; pixel++) {
        if (pixels[pixel * 4 + 3]) covered[Number(pixel % 64 >= 32)]++;
      }
      expect(covered[reverse ? 1 : 0]).toBeGreaterThan(0);
      expect(covered[reverse ? 0 : 1]).toBe(0);
      expect(recordings).toHaveBeenCalledTimes(2);
    }
    graph.instantiate(asset);
    const resizedPass = device.beginRenderPass({framebuffer});
    try {
      expect(
        graph.draw(resizedPass, {
          id: '0',
          viewProjectionMatrix: new Matrix4(),
          cameraPosition: [0, 0, 4]
        })
      ).toBe(1);
    } finally {
      resizedPass.end();
      device.submit();
    }
    // A count change invalidates only the slot being drawn.
    expect(recordings).toHaveBeenCalledTimes(3);
    graph.releaseView('0');
    expect(graph.ownedResources).toHaveLength(1);
  } finally {
    recordings.mockRestore();
    graph.destroy();
    asset.destroy();
    readback.destroy();
    framebuffer.destroy();
    target.destroy();
  }
});
