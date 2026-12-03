// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GLTFPostprocessed} from '@luma.gl/engine/gltf';
import {Buffer, type Device, Texture} from '@luma.gl/core/api';
import {ModelNode} from '@luma.gl/engine/scenegraph';
import type {PBRMaterialUniforms} from '@luma.gl/shaders/modules';
import {getTestDevices, getWebGLTestDevice} from '@luma.gl/core/test-utils';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, test} from 'vitest';
import {createScenegraphsFromGLTF} from '../../../src/gltf/gltf/create-scenegraph-from-gltf';

/** One PBR texture slot whose `pbrMaterial` enable flag the shaders must honor. */
type MaterialMapCase = {
  /** Uniform that enables sampling of the slot's texture. */
  flagName: 'baseColorMapEnabled' | 'normalMapEnabled' | 'metallicRoughnessMapEnabled';
  /** Metallic factor of the material; the metallic-roughness texel changes it from 1 to 0. */
  metallicFactor: number;
  /** One RGBA8 texel that visibly changes the lit color when the texture is sampled. */
  texel: [number, number, number, number];
};

/** Slots whose texture was sampled whenever bound, whatever the value of its enable flag. */
const MATERIAL_MAP_CASES: MaterialMapCase[] = [
  {flagName: 'baseColorMapEnabled', metallicFactor: 0, texel: [255, 0, 0, 255]},
  // Tangent-space normal tilted 45 degrees away from the light.
  {flagName: 'normalMapEnabled', metallicFactor: 0, texel: [218, 128, 218, 255]},
  // Green is roughness and blue is metallic: a rough dielectric instead of a rough metal.
  {flagName: 'metallicRoughnessMapEnabled', metallicFactor: 1, texel: [0, 255, 0, 255]}
];

/** Edge length of the square render target in pixels. */
const TARGET_SIZE = 32;

/** Makes a texture reference to a 1x1 image holding one texel. */
function makeTextureInfo(id: string, texel: MaterialMapCase['texel']) {
  return {
    id,
    texture: {
      source: {image: new ImageData(new Uint8ClampedArray(texel), 1, 1)},
      sampler: {parameters: {}}
    }
  };
}

/** Makes a lit triangle facing the camera, with the case's texture when `withTexture` is set. */
function makeScene(materialMapCase: MaterialMapCase, withTexture: boolean): GLTFPostprocessed {
  const {flagName, metallicFactor, texel} = materialMapCase;
  const textureInfo = withTexture ? makeTextureInfo(`${flagName}-texture`, texel) : undefined;
  const material = {
    id: flagName,
    ...(flagName === 'normalMapEnabled' && textureInfo ? {normalTexture: textureInfo} : {}),
    pbrMetallicRoughness: {
      baseColorFactor: [1, 1, 1, 1],
      metallicFactor,
      roughnessFactor: 1,
      ...(flagName === 'baseColorMapEnabled' && textureInfo ? {baseColorTexture: textureInfo} : {}),
      ...(flagName === 'metallicRoughnessMapEnabled' && textureInfo
        ? {metallicRoughnessTexture: textureInfo}
        : {})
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
          NORMAL: {components: 3, value: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])},
          TEXCOORD_0: {components: 2, value: new Float32Array([0, 0, 1, 0, 0.5, 1])}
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

/** Draws a scene into a small target and returns the RGBA bytes of its center pixel. */
async function renderCenterPixel(
  device: Device,
  scene: GLTFPostprocessed,
  uniforms: Partial<PBRMaterialUniforms> = {}
): Promise<number[]> {
  const scenegraphs = createScenegraphsFromGLTF(device, scene);
  const color = device.createTexture({
    width: TARGET_SIZE,
    height: TARGET_SIZE,
    format: 'rgba8unorm',
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const depth = device.createTexture({
    width: TARGET_SIZE,
    height: TARGET_SIZE,
    format: 'depth24plus',
    usage: Texture.RENDER
  });
  const framebuffer = device.createFramebuffer({
    width: TARGET_SIZE,
    height: TARGET_SIZE,
    colorAttachments: [color],
    depthStencilAttachment: depth
  });
  const layout = color.computeMemoryLayout({width: TARGET_SIZE, height: TARGET_SIZE});
  const readback = device.createBuffer({
    byteLength: layout.byteLength,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  try {
    const pass = device.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 0], clearDepth: 1});
    scenegraphs.scenes[0].traverse(node => {
      if (!(node instanceof ModelNode)) {
        return;
      }
      node.model.material!.setProps({pbrMaterial: uniforms});
      node.model.shaderInputs.setProps({
        lighting: {
          lights: [{type: 'directional', direction: [0, 0, -1], color: [1, 1, 1], intensity: 1}],
          useByteColors: false
        },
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
    color.readBuffer({width: TARGET_SIZE, height: TARGET_SIZE}, readback);
    const pixels = await readback.readAsync(0, layout.byteLength);
    const offset = (TARGET_SIZE / 2) * layout.bytesPerRow + (TARGET_SIZE / 2) * 4;
    return Array.from(pixels.subarray(offset, offset + 4));
  } finally {
    readback.destroy();
    framebuffer.destroy();
    color.destroy();
    depth.destroy();
    scenegraphs.destroy();
  }
}

/** Returns the largest per-channel difference between two pixels. */
function getLargestChannelDifference(pixel: number[], otherPixel: number[]): number {
  return Math.max(...pixel.map((value, channel) => Math.abs(value - otherPixel[channel])));
}

test('PBR texture enable flags switch base color, normal, and metallic-roughness maps', async () => {
  const webgl = await getWebGLTestDevice();
  const webgpu = await getTestDevices(['webgpu-core']);
  const devices = webgl ? [webgl, ...webgpu] : webgpu;
  expect(devices.length).toBeGreaterThan(0);
  for (const device of devices) {
    for (const materialMapCase of MATERIAL_MAP_CASES) {
      const {flagName} = materialMapCase;
      const untextured = await renderCenterPixel(device, makeScene(materialMapCase, false));
      const enabled = await renderCenterPixel(device, makeScene(materialMapCase, true), {
        [flagName]: true
      });
      const disabled = await renderCenterPixel(device, makeScene(materialMapCase, true), {
        [flagName]: false
      });
      const label = `${device.type} ${flagName}`;
      expect(untextured[3], `${label} draws the triangle`).toBe(255);
      expect(getLargestChannelDifference(enabled, untextured), label).toBeGreaterThan(10);
      // A disabled map must draw exactly like a material without the texture.
      expect(getLargestChannelDifference(disabled, untextured), label).toBeLessThanOrEqual(1);
    }
  }
});
