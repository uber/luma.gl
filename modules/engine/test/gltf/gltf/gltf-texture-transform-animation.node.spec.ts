// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {parse} from '@loaders.gl/core';
import {GLTFLoader, type GLTFLoaderOptions} from '@loaders.gl/scene/gltf';
import {NullDevice} from '@luma.gl/core/test-utils';
import {
  createScenegraphsFromGLTF,
  postProcessGLTF,
  type GLTFScenegraphs
} from '@luma.gl/engine/gltf';
import {expect, test} from 'vitest';

type TextureCoordinate = [number, number];

/** Pointer to the animated rotation of the emissive texture. */
const ROTATION_POINTER = '/materials/0/emissiveTexture/extensions/KHR_texture_transform/rotation';
/** The authored transform that the animation starts from. */
const AUTHORED_TEXTURE_TRANSFORM = {offset: [0.5, 0.5], rotation: Math.PI / 2};
/**
 * Animation keys in seconds. The first key equals the authored rotation. The clip loops, so the
 * last key returns to the first rotation and the key at 1 second is an interior key.
 */
const KEY_TIMES = [0, 1, 2];
/** Animated rotations at each key. */
const KEY_ROTATIONS = [Math.PI / 2, (3 * Math.PI) / 2, Math.PI / 2];

/** Positions of the triangle. */
const POSITIONS = [0, 0, 0, 1, 0, 0, 0, 1, 0];
/** Every vertex has the UV (0.25, 0.25). */
const TEXTURE_COORDINATES = [0.25, 0.25, 0.25, 0.25, 0.25, 0.25];

/**
 * Makes a glTF triangle whose emissive texture has the authored transform and an animated
 * rotation with the keys above.
 */
function makeGLTFJSON(): string {
  const arrays = [POSITIONS, TEXTURE_COORDINATES, KEY_TIMES, KEY_ROTATIONS];
  const data = new Float32Array(arrays.flat());
  let byteOffset = 0;
  const bufferViews = arrays.map(array => {
    const bufferView = {buffer: 0, byteOffset, byteLength: array.length * 4};
    byteOffset += bufferView.byteLength;
    return bufferView;
  });
  return JSON.stringify({
    asset: {version: '2.0'},
    extensionsUsed: ['KHR_texture_transform', 'KHR_animation_pointer'],
    buffers: [
      {
        byteLength: data.byteLength,
        uri: `data:application/octet-stream;base64,${globalThis.Buffer.from(data.buffer).toString('base64')}`
      }
    ],
    bufferViews,
    accessors: [
      {bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0]},
      {bufferView: 1, componentType: 5126, count: 3, type: 'VEC2'},
      {bufferView: 2, componentType: 5126, count: 3, type: 'SCALAR', min: [0], max: [2]},
      {bufferView: 3, componentType: 5126, count: 3, type: 'SCALAR'}
    ],
    textures: [{}],
    materials: [
      {
        emissiveFactor: [1, 1, 1],
        emissiveTexture: {
          index: 0,
          extensions: {KHR_texture_transform: AUTHORED_TEXTURE_TRANSFORM}
        }
      }
    ],
    meshes: [{primitives: [{attributes: {POSITION: 0, TEXCOORD_0: 1}, material: 0}]}],
    nodes: [{mesh: 0}],
    scenes: [{nodes: [0]}],
    scene: 0,
    animations: [
      {
        channels: [
          {
            sampler: 0,
            target: {
              path: 'pointer',
              extensions: {KHR_animation_pointer: {pointer: ROTATION_POINTER}}
            }
          }
        ],
        samplers: [{input: 2, output: 3, interpolation: 'LINEAR'}]
      }
    ]
  });
}

/** Loads the triangle through GLTFLoader and builds its scenegraph on a NullDevice. */
async function loadScenegraphs(gltfOptions: GLTFLoaderOptions['gltf']): Promise<GLTFScenegraphs> {
  const gltf = postProcessGLTF(
    await parse(makeGLTFJSON(), GLTFLoader, {gltf: {loadImages: false, ...gltfOptions}})
  );
  // The material parser binds a texture slot only when its image resolves.
  gltf.textures[0].source = {
    id: 'image',
    image: {
      compressed: true,
      data: [{data: new Uint8Array(16), width: 4, height: 4, textureFormat: 'bc7-rgba-unorm'}]
    }
  } as any;
  return createScenegraphsFromGLTF(new NullDevice({}), gltf);
}

/** Returns the UV that the emissive texture samples at the first vertex. */
function getSampledTextureCoordinate(scenegraphs: GLTFScenegraphs): TextureCoordinate {
  const {emissiveUVSet, emissiveUVTransform: matrix} =
    scenegraphs.materials[0].shaderInputs.getUniformValues()['pbrMaterial'] as {
      emissiveUVSet: number;
      emissiveUVTransform: number[];
    };
  const attributes = scenegraphs.gltf.meshes[0].primitives[0].attributes;
  const [u, v] = attributes[`TEXCOORD_${emissiveUVSet}`].value as Float32Array;
  return [
    Number((matrix[0] * u + matrix[3] * v + matrix[6]).toFixed(5)),
    Number((matrix[1] * u + matrix[4] * v + matrix[7]).toFixed(5))
  ];
}

// The extension turns (0.25, 0.25) a quarter turn counter-clockwise in glTF's V-down texture
// space, to (0.25, -0.25), and then offsets it to (0.75, 0.25). Three quarter turns give
// (-0.25, 0.25) and then (0.25, 0.75).
const AUTHORED_TEXTURE_COORDINATE: TextureCoordinate = [0.75, 0.25];
const LATER_KEY_TEXTURE_COORDINATE: TextureCoordinate = [0.25, 0.75];

test('KHR_animation_pointer animates an unbaked KHR_texture_transform from the authored transform', async () => {
  const scenegraphs = await loadScenegraphs({excludeExtensions: ['KHR_texture_transform']});
  try {
    expect(
      scenegraphs.gltf.materials[0].emissiveTexture?.extensions?.['KHR_texture_transform'],
      'the loader leaves the transform to luma.gl'
    ).toEqual(AUTHORED_TEXTURE_TRANSFORM);
    expect(getSampledTextureCoordinate(scenegraphs), 'static material').toEqual(
      AUTHORED_TEXTURE_COORDINATE
    );

    scenegraphs.animator.setTime(KEY_TIMES[0] * 1000);
    expect(
      getSampledTextureCoordinate(scenegraphs),
      'a first key equal to the authored rotation keeps the static UV'
    ).toEqual(AUTHORED_TEXTURE_COORDINATE);

    scenegraphs.animator.setTime(KEY_TIMES[1] * 1000);
    expect(
      getSampledTextureCoordinate(scenegraphs),
      'a later key replaces the rotation and keeps the authored offset'
    ).toEqual(LATER_KEY_TEXTURE_COORDINATE);
  } finally {
    scenegraphs.destroy();
  }
});

test('GLTFLoader bakes KHR_texture_transform in the direction luma.gl applies it', async () => {
  const scenegraphs = await loadScenegraphs({});
  try {
    expect(
      scenegraphs.gltf.materials[0].emissiveTexture?.extensions?.['KHR_texture_transform'],
      'the loader removes the transform it bakes'
    ).toBeUndefined();
    expect(
      getSampledTextureCoordinate(scenegraphs),
      'baked UVs with an identity matrix sample the same UV as the unbaked material'
    ).toEqual(AUTHORED_TEXTURE_COORDINATE);
  } finally {
    scenegraphs.destroy();
  }
});
