// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, Texture} from '@luma.gl/core/api';
import {getTestDevice} from '@luma.gl/core/test-utils';
import {
  BackgroundTextureModel,
  EffectRenderer,
  getRenderRegionParameters
} from '@luma.gl/engine/api';
import {sepiaEffect} from '@luma.gl/engine/effects';
import {expect, it} from 'vitest';

for (const backend of ['webgpu', 'webgl'] as const) {
  it(`renders an isolated effect into a clipped region on ${backend}`, async context => {
    const device = await getTestDevice(backend);
    if (!device) return context.skip();
    const targetTexture = device.createTexture({
      width: 6,
      height: 4,
      format: 'rgba8unorm',
      usage: Texture.RENDER | Texture.COPY_SRC
    });
    const target = device.createFramebuffer({
      width: 6,
      height: 4,
      colorAttachments: [targetTexture]
    });
    const localColor = device.createTexture({
      width: 2,
      height: 2,
      format: 'rgba8unorm',
      usage: Texture.COPY_DST | Texture.SAMPLE,
      data: new Uint8Array(
        backend === 'webgpu'
          ? [255, 0, 0, 255, 0, 255, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255]
          : [255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255]
      )
    });
    const sceneModel = new BackgroundTextureModel(device, {
      backgroundTexture: localColor,
      flipY: backend === 'webgpu'
    });
    const renderer = new EffectRenderer(device, {
      effects: [sepiaEffect],
      colorFormat: 'rgba8unorm'
    });
    const region = {bounds: [1, 0, 2, 2], clip: [2, 0, 4, 4]} as const;
    const commandEncoder = device.createCommandEncoder();
    const buffer = device.createBuffer({
      byteLength: targetTexture.computeMemoryLayout({width: 1, height: 1}).byteLength,
      usage: Buffer.COPY_DST | Buffer.MAP_READ
    });
    try {
      const topRow = backend === 'webgl' ? 3 : 0;
      const bottomRow = backend === 'webgl' ? 2 : 1;
      expect(getRenderRegionParameters(device, target, region)).toEqual({
        viewport: [1, backend === 'webgl' ? bottomRow : topRow, 2, 2],
        scissorRect: [2, backend === 'webgl' ? bottomRow : topRow, 1, 2]
      });
      commandEncoder.beginRenderPass({framebuffer: target, clearColor: [0, 0, 1, 1]}).end();
      sceneModel.predraw(commandEncoder);
      const scenePass = commandEncoder.beginRenderPass({
        framebuffer: target,
        parameters: getRenderRegionParameters(device, target, {bounds: region.bounds}),
        clearColor: false,
        clearDepth: false,
        clearStencil: false
      });
      sceneModel.draw(scenePass);
      scenePass.end();
      expect(
        renderer.renderToRegion({
          sourceTexture: localColor,
          target,
          region,
          commandEncoder
        })
      ).toBe(true);
      device.submit(commandEncoder.finish());
      async function readPixel(x: number, y: number) {
        targetTexture.readBuffer({x, y, width: 1, height: 1}, buffer);
        return Array.from((await buffer.readAsync()).subarray(0, 4));
      }
      expect(await readPixel(1, topRow)).toEqual([255, 0, 0, 255]);
      expect(await readPixel(2, 3 - topRow)).toEqual([0, 0, 255, 255]);
      expect(await readPixel(1, bottomRow)).toEqual([255, 255, 255, 255]);
      expect(await readPixel(2, bottomRow)).toEqual([0, 0, 0, 255]);
      const adjusted = await readPixel(2, topRow);
      // The clip shows the green half of the image while leaving the red half untouched.
      expect(adjusted[1]).toBeGreaterThan(adjusted[0]);
      expect(adjusted[1]).toBeGreaterThan(150);
    } finally {
      sceneModel.destroy();
      buffer.destroy();
      renderer.destroy();
      localColor.destroy();
      target.destroy();
      targetTexture.destroy();
    }
  });
}

for (const strategy of ['shared renderer', 'per-view renderers', 'submit before resize'] as const) {
  it(`preserves two differently sized regions on WebGPU with ${strategy}`, async context => {
    const device = await getTestDevice('webgpu');
    if (!device) return context.skip();

    const first = new EffectRenderer(device, {effects: [sepiaEffect], colorFormat: 'rgba8unorm'});
    const second =
      strategy === 'per-view renderers'
        ? new EffectRenderer(device, {effects: [sepiaEffect], colorFormat: 'rgba8unorm'})
        : first;
    const sourceTexture = device.createTexture({
      width: 1,
      height: 1,
      format: 'rgba8unorm',
      data: new Uint8Array([255, 0, 0, 255]),
      usage: Texture.SAMPLE | Texture.COPY_DST
    });
    const color = device.createTexture({
      width: 6,
      height: 2,
      format: 'rgba8unorm',
      usage: Texture.RENDER | Texture.COPY_SRC
    });
    const target = device.createFramebuffer({width: 6, height: 2, colorAttachments: [color]});
    const buffer = device.createBuffer({
      byteLength: color.computeMemoryLayout({width: 6, height: 1}).byteLength,
      usage: Buffer.COPY_DST | Buffer.MAP_READ
    });
    try {
      let commandEncoder = device.createCommandEncoder();
      commandEncoder.beginRenderPass({framebuffer: target, clearColor: [0, 0, 1, 1]}).end();
      expect(
        first.renderToRegion({
          commandEncoder,
          sourceTexture,
          target,
          region: {bounds: [0, 0, 2, 2]}
        })
      ).toBe(true);
      if (strategy === 'submit before resize') {
        device.submit(commandEncoder.finish());
        commandEncoder = device.createCommandEncoder();
      }
      expect(
        second.renderToRegion({
          commandEncoder,
          sourceTexture,
          target,
          region: {bounds: [3, 0, 3, 2]}
        })
      ).toBe(true);
      device.submit(commandEncoder.finish());
      color.readBuffer({width: 6, height: 1}, buffer);
      const pixels = await buffer.readAsync();
      expect(Array.from(pixels.slice(8, 12)), 'gap retains the submitted background clear').toEqual(
        [0, 0, 255, 255]
      );
      for (const column of [0, 1, 3, 4, 5]) {
        expect(pixels[column * 4]).toBeGreaterThan(50);
        expect(pixels[column * 4 + 1]).toBeGreaterThan(10);
      }
    } finally {
      buffer.destroy();
      target.destroy();
      color.destroy();
      sourceTexture.destroy();
      first.destroy();
      if (second !== first) second.destroy();
    }
  });
}
