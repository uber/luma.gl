// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GLTFPostprocessed} from '@luma.gl/engine/gltf';
import {Buffer, Texture} from '@luma.gl/core';
import {ModelNode} from '@luma.gl/engine';
import {Matrix4} from '@math.gl/core/matrix';
import {getTestDevice} from '@luma.gl/core/test-utils';
import {expect, test} from 'vitest';
import {createScenegraphsFromGLTF} from '../../../src/gltf/gltf/create-scenegraph-from-gltf';

const WIDTH = 64;
const HEIGHT = 32;

/** Makes a document whose square mesh is drawn from two nodes, left and right of the origin. */
function makeSharedMeshGLTF(): GLTFPostprocessed {
  const mesh = {
    id: 'square',
    primitives: [
      {
        attributes: {
          POSITION: {
            components: 3,
            value: new Float32Array([
              -0.25, -0.25, 0, 0.25, -0.25, 0, 0.25, 0.25, 0, -0.25, -0.25, 0, 0.25, 0.25, 0, -0.25,
              0.25, 0
            ]),
            min: [-0.25, -0.25, 0],
            max: [0.25, 0.25, 0]
          }
        }
      }
    ]
  };
  const nodes = [
    {id: 'left', mesh, translation: [-0.5, 0, 0]},
    {id: 'right', mesh, translation: [0.5, 0, 0]}
  ];
  return {
    asset: {version: '2.0'},
    accessors: [],
    animations: [],
    buffers: [],
    bufferViews: [],
    cameras: [],
    images: [],
    materials: [],
    meshes: [mesh],
    nodes,
    samplers: [],
    scenes: [{id: 'scene', nodes}],
    skins: [],
    textures: []
  } as unknown as GLTFPostprocessed;
}

for (const deviceType of ['webgl', 'webgpu'] as const) {
  test(`draws a mesh referenced by two nodes at both node transforms in one ${deviceType} render pass`, async context => {
    const device = await getTestDevice(deviceType);
    if (!device) return context.skip(`${deviceType} unavailable`);
    const scenegraphs = createScenegraphsFromGLTF(device, makeSharedMeshGLTF(), {lights: false});
    const texture = device.createTexture({
      width: WIDTH,
      height: HEIGHT,
      format: 'rgba8unorm',
      usage: Texture.RENDER | Texture.COPY_SRC
    });
    const depthTexture = device.createTexture({
      width: WIDTH,
      height: HEIGHT,
      format: 'depth24plus',
      usage: Texture.RENDER
    });
    const framebuffer = device.createFramebuffer({
      width: WIDTH,
      height: HEIGHT,
      colorAttachments: [texture],
      depthStencilAttachment: depthTexture
    });
    const layout = texture.computeMemoryLayout({width: WIDTH, height: HEIGHT});
    const readback = device.createBuffer({
      byteLength: layout.byteLength,
      usage: Buffer.COPY_DST | Buffer.MAP_READ
    });
    try {
      // With an identity view and projection, the node centers land on pixel columns 16 and 48.
      const pass = device.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 0], clearDepth: 1});
      // Like a renderer, set the transform of each draw just before it, all in one pass.
      scenegraphs.scenes[0].traverse((node, {worldMatrix}) => {
        if (!(node instanceof ModelNode)) return;
        const modelMatrix = new Matrix4(worldMatrix).multiplyRight(node.matrix);
        node.model.setParameters({depthCompare: 'always', cullMode: 'none'});
        node.model.shaderInputs.setProps({
          lighting: {lights: []},
          pbrProjection: {
            modelMatrix,
            modelViewProjectionMatrix: modelMatrix,
            normalMatrix: new Matrix4(),
            camera: [0, 0, 2]
          }
        });
        node.model.draw(pass);
      });
      pass.end();
      device.submit();
      texture.readBuffer({width: WIDTH, height: HEIGHT}, readback);
      const pixels = await readback.readAsync(0, layout.byteLength);
      const getAlpha = (x: number) =>
        pixels[(HEIGHT / 2) * layout.bytesPerRow + x * layout.bytesPerPixel + 3];
      expect(getAlpha(16), `${deviceType} draws the left node`).toBeGreaterThan(0);
      expect(getAlpha(48), `${deviceType} draws the right node`).toBeGreaterThan(0);
      expect(getAlpha(32), `${deviceType} leaves the gap between the nodes empty`).toBe(0);
    } finally {
      readback.destroy();
      framebuffer.destroy();
      texture.destroy();
      depthTexture.destroy();
      scenegraphs.destroy();
    }
  });
}
