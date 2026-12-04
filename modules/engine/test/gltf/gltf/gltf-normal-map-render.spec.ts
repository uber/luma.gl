// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GLTFPostprocessed} from '@luma.gl/engine/gltf';
import {Buffer, Texture} from '@luma.gl/core';
import {ModelNode} from '@luma.gl/engine';
import {pbrMaterial, skin} from '@luma.gl/shaders';
import {getTestDevices, getWebGLTestDevice} from '@luma.gl/core/test-utils';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, test} from 'vitest';
import {createScenegraphsFromGLTF} from '../../../src/gltf/gltf/create-scenegraph-from-gltf';

/**
 * Makes a gray triangle facing +Z without TANGENT, so the PBR shader derives its tangent frame from
 * screen-space derivatives. The optional normal map is a single flat texel. A screen-aligned normal
 * replaces the +Z vertex normal.
 */
function makeScene(
  normalMap: boolean,
  textureCoordinates: Float32Array | undefined,
  screenAlignedNormal: readonly number[] | undefined
): GLTFPostprocessed {
  const normal = screenAlignedNormal ?? [0, 0, 1];
  const material = {
    id: normalMap ? 'flat-normal-map' : 'untextured',
    ...(normalMap
      ? {
          normalTexture: {
            id: 'flat-normal',
            texture: {
              source: {image: new ImageData(new Uint8ClampedArray([128, 128, 255, 255]), 1, 1)},
              sampler: {parameters: {}}
            }
          }
        }
      : {}),
    pbrMetallicRoughness: {
      baseColorFactor: [0.5, 0.5, 0.5, 1],
      metallicFactor: 0,
      roughnessFactor: 1
    }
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
          NORMAL: {components: 3, value: new Float32Array([...normal, ...normal, ...normal])},
          ...(textureCoordinates ? {TEXCOORD_0: {components: 2, value: textureCoordinates}} : {})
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

test.each([
  ['without TEXCOORD_0', undefined, undefined],
  ['with collapsed TEXCOORD_0', new Float32Array(6), undefined],
  ['with collapsed TEXCOORD_0 and a screen-aligned normal', new Float32Array(6), [1, 0, 0]],
  ['with collapsed TEXCOORD_0 and a diagonal screen-aligned normal', new Float32Array(6), [1, 1, 0]]
] as const)('a flat normal map %s shades like the vertex normal on WebGL and WebGPU', async (_, textureCoordinates, screenAlignedNormal) => {
  const [webgl, webgpu] = await Promise.all([getWebGLTestDevice(), getTestDevices(['webgpu'])]);
  const devices = webgl ? [webgl, ...webgpu] : webgpu;
  expect(devices.length).toBeGreaterThan(0);
  const colors: Record<string, {untextured: number[]; normalMapped: number[]}> = {};
  for (const device of devices) {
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
    const render = async (normalMap: boolean): Promise<number[]> => {
      const scene = createScenegraphsFromGLTF(
        device,
        makeScene(normalMap, textureCoordinates, screenAlignedNormal),
        {
          modelOptions: {modules: [pbrMaterial, skin]}
        }
      );
      try {
        const pass = device.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 0], clearDepth: 1});
        scene.scenes[0].traverse(node => {
          if (!(node instanceof ModelNode)) return;
          node.model.shaderInputs.setProps({
            lighting: {
              lights: [
                {
                  type: 'directional',
                  direction: screenAlignedNormal?.map(value => -value) ?? [0, 0, -1],
                  color: [1, 1, 1],
                  intensity: 1
                }
              ],
              useByteColors: false
            },
            pbrProjection: {
              // Map the triangle's x axis, which is the screen x axis, onto a screen-aligned normal so
              // the fallback tangent is parallel to it.
              modelMatrix: screenAlignedNormal
                ? new Matrix4().setColumn(0, [...screenAlignedNormal, 0])
                : new Matrix4(),
              modelViewProjectionMatrix: new Matrix4(),
              normalMatrix: new Matrix4(),
              camera: screenAlignedNormal
                ? [3 * screenAlignedNormal[0], 3 * screenAlignedNormal[1], 3]
                : [0, 0, 3]
            }
          });
          node.model.draw(pass);
        });
        pass.end();
        device.submit();
        color.readBuffer({width: 32, height: 32}, readback);
        const pixels = await readback.readAsync(0, layout.byteLength);
        const offset = 16 * layout.bytesPerRow + 16 * layout.bytesPerPixel;
        return Array.from(pixels.subarray(offset, offset + 4));
      } finally {
        scene.destroy();
      }
    };
    try {
      colors[device.type] = {untextured: await render(false), normalMapped: await render(true)};
    } finally {
      readback.destroy();
      framebuffer.destroy();
      color.destroy();
      depth.destroy();
    }
  }
  // With constant texture coordinates the derivative tangent frame has no orientation. A flat
  // texel must still leave the vertex normal in place instead of producing NaN shading, so the
  // lit untextured triangle and the normal-mapped one should match on every backend.
  const mismatchedBackends = Object.entries(colors)
    .filter(
      ([, {untextured, normalMapped}]) =>
        untextured[0] < 32 ||
        untextured.some((value, channel) => Math.abs(value - normalMapped[channel]) > 2)
    )
    .map(([deviceType]) => deviceType);
  expect(mismatchedBackends, JSON.stringify(colors)).toEqual([]);
});
