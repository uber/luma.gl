// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GLTFPostprocessed} from '@luma.gl/engine/gltf';
import {Buffer, Texture} from '@luma.gl/core';
import {ModelNode} from '@luma.gl/engine';
import {pbrMaterial, pbrScene, skin} from '@luma.gl/shaders';
import {getTestDevices, getWebGLTestDevice} from '@luma.gl/core/test-utils';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, test} from 'vitest';
import {createScenegraphsFromGLTF} from '../../../src/gltf/gltf/create-scenegraph-from-gltf';

/** glTF's `NEAREST` sampler filter. */
const NEAREST_FILTER = 9728;

/**
 * Makes a black triangle whose emissive texture is sampled at UV (0.25, 0.25) through a quarter
 * turn and an offset of (0.5, 0.5). The 2 x 2 texture holds red, green, blue and white texels in
 * reading order, so the untransformed UV, each rotation direction and a missing rotation each
 * sample a different color.
 */
function makeScene(): GLTFPostprocessed {
  const material = {
    id: 'rotated-emissive',
    emissiveFactor: [1, 1, 1],
    emissiveTexture: {
      id: 'quadrant-texture',
      texture: {
        source: {
          image: new ImageData(
            new Uint8ClampedArray([
              255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255
            ]),
            2,
            2
          )
        },
        sampler: {magFilter: NEAREST_FILTER, minFilter: NEAREST_FILTER}
      },
      extensions: {KHR_texture_transform: {offset: [0.5, 0.5], rotation: Math.PI / 2}}
    },
    pbrMetallicRoughness: {baseColorFactor: [0, 0, 0, 1], metallicFactor: 0, roughnessFactor: 1}
  };
  const mesh = {
    id: 'mesh',
    primitives: [
      {
        material,
        attributes: {
          POSITION: {
            components: 3,
            value: new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]),
            min: [-1, -1, 0],
            max: [1, 1, 0]
          },
          NORMAL: {components: 3, value: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])},
          TEXCOORD_0: {
            components: 2,
            value: new Float32Array([0.25, 0.25, 0.25, 0.25, 0.25, 0.25])
          }
        }
      }
    ]
  };
  const node = {id: 'node', mesh};
  return {
    asset: {version: '2.0'},
    accessors: [],
    animations: [],
    buffers: [],
    bufferViews: [],
    cameras: [],
    images: [],
    materials: [material],
    meshes: [mesh],
    nodes: [node],
    samplers: [],
    scenes: [{id: 'scene', nodes: [node]}],
    skins: [],
    textures: []
  } as unknown as GLTFPostprocessed;
}

test('KHR_texture_transform rotation turns UVs counter-clockwise on WebGL and WebGPU', async () => {
  const [webgl, webgpu] = await Promise.all([getWebGLTestDevice(), getTestDevices(['webgpu'])]);
  const devices = webgl ? [webgl, ...webgpu] : webgpu;
  expect(devices.length).toBeGreaterThan(0);
  const sampledColors: Record<string, number[]> = {};
  for (const device of devices) {
    const scene = createScenegraphsFromGLTF(device, makeScene(), {
      modelOptions: {
        modules: [pbrScene, pbrMaterial, skin],
        defines: {USE_SCENE_COLOR_MANAGEMENT: true}
      }
    });
    const color = device.createTexture({
      width: 32,
      height: 32,
      format: 'rgba8unorm',
      usage: Texture.RENDER | Texture.COPY_SRC
    });
    const depth = device.createTexture({
      width: 32,
      height: 32,
      format: 'depth24plus',
      usage: Texture.RENDER
    });
    const framebuffer = device.createFramebuffer({
      width: 32,
      height: 32,
      colorAttachments: [color],
      depthStencilAttachment: depth
    });
    const layout = color.computeMemoryLayout({width: 32, height: 32});
    const readback = device.createBuffer({
      byteLength: layout.byteLength,
      usage: Buffer.COPY_DST | Buffer.MAP_READ
    });
    try {
      const pass = device.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 0], clearDepth: 1});
      scene.scenes[0].traverse(node => {
        if (!(node instanceof ModelNode)) return;
        node.model.shaderInputs.setProps({
          lighting: {
            lights: [{type: 'ambient', color: [0, 0, 0], intensity: 0}],
            useByteColors: false
          },
          pbrScene: {exposure: 1, toneMapMode: 0, outputEncoding: 0},
          pbrProjection: {
            modelMatrix: new Matrix4(),
            modelViewProjectionMatrix: new Matrix4(),
            normalMatrix: new Matrix4(),
            camera: [0, 0, 3]
          }
        });
        node.model.draw(pass);
      });
      pass.end();
      device.submit();
      color.readBuffer({width: 32, height: 32}, readback);
      const pixels = await readback.readAsync(0, layout.byteLength);
      const offset = 16 * layout.bytesPerRow + 16 * layout.bytesPerPixel;
      sampledColors[device.type] = Array.from(pixels.subarray(offset, offset + 3));
    } finally {
      readback.destroy();
      framebuffer.destroy();
      color.destroy();
      depth.destroy();
      scene.destroy();
    }
  }
  // The rotated UV is (0.75, 0.25), the green texel. The opposite direction would give
  // (0.25, 0.75), the blue texel, and a missing rotation would give the white texel.
  expect(sampledColors, 'each backend samples the green texel').toEqual(
    Object.fromEntries(devices.map(device => [device.type, [0, 255, 0]]))
  );
});
