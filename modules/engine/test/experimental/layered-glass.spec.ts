// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, Texture} from '@luma.gl/core';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {encodeLayeredGlass} from '@luma.gl/engine/experimental-materials';
import {expect, it} from 'vitest';

it('snapshots the accumulated color before compositing each glass layer', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) return context.skip();
  const usage = Texture.COPY_SRC | Texture.COPY_DST | Texture.RENDER;
  const extent = {width: 1, height: 1, format: 'rgba8unorm', usage} as const;
  const color = device.createTexture({...extent, data: new Uint8Array([255, 0, 0, 255])});
  const refraction = device.createTexture(extent);
  const composed = device.createTexture({...extent, data: new Uint8Array([0, 255, 0, 255])});
  const backfaces = device.createFramebuffer({
    width: 1,
    height: 1,
    colorAttachments: ['rgba8unorm'],
    depthStencilAttachment: 'depth24plus'
  });
  const {byteLength, bytesPerRow} = refraction.computeMemoryLayout();
  const readbacks = [0, 1].map(() =>
    device.createBuffer({byteLength, usage: Buffer.COPY_DST | Buffer.MAP_READ})
  );
  const encoder = device.createCommandEncoder();
  const events: string[] = [];
  try {
    const final = encodeLayeredGlass(encoder, {
      layers: [0, 1],
      sourceTexture: color,
      refractionTexture: refraction,
      backfaceFramebuffer: backfaces,
      prepareBackfaces: layer => {
        events.push('prepare' + layer);
      },
      drawBackfaces: layer => {
        events.push('backfaces' + layer);
      },
      compose: (layer, source, commandEncoder) => {
        events.push('compose' + layer);
        expect(source).toBe(layer === 0 ? color : composed);
        commandEncoder.copyTextureToBuffer({
          sourceTexture: refraction,
          destinationBuffer: readbacks[layer],
          bytesPerRow,
          width: 1,
          height: 1
        });
        return composed;
      }
    });
    expect(final).toBe(composed);
    expect(events).toEqual([
      'prepare0',
      'backfaces0',
      'compose0',
      'prepare1',
      'backfaces1',
      'compose1'
    ]);
    device.submit(encoder.finish());
    expect((await readbacks[0].readAsync()).slice(0, 4)).toEqual(new Uint8Array([255, 0, 0, 255]));
    expect((await readbacks[1].readAsync()).slice(0, 4)).toEqual(new Uint8Array([0, 255, 0, 255]));
  } finally {
    encoder.destroy();
    for (const buffer of readbacks) buffer.destroy();
    backfaces.destroy();
    color.destroy();
    refraction.destroy();
    composed.destroy();
  }
});
