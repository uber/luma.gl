// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {CreateGLTFScenegraphsOptions, GLTFPostprocessed} from '@luma.gl/engine/gltf';
import {Buffer, type Device, Texture} from '@luma.gl/core';
import {ModelNode} from '@luma.gl/engine';
import {Matrix4} from '@math.gl/core/matrix';
import {getTestDevice} from '@luma.gl/core/test-utils';
import {expect, test} from 'vitest';
import {createScenegraphsFromGLTF} from '../../../src/gltf/gltf/create-scenegraph-from-gltf';

const WIDTH = 64;
const HEIGHT = 32;
/** With an identity view and projection, x = -0.5 lands on this pixel column. */
const LEFT_COLUMN = 16;
/** With an identity view and projection, x = 0.5 lands on this pixel column. */
const RIGHT_COLUMN = 48;
/** With an identity view and projection, x = 0 lands on this pixel column. */
const MIDDLE_COLUMN = 32;

/** Makes a counter-clockwise square, a quarter of the clip-space height across, at the origin. */
function makeSquarePrimitive(attributes: Record<string, unknown> = {}) {
  return {
    attributes: {
      POSITION: {
        components: 3,
        value: new Float32Array([
          -0.25, -0.25, 0, 0.25, -0.25, 0, 0.25, 0.25, 0, -0.25, -0.25, 0, 0.25, 0.25, 0, -0.25,
          0.25, 0
        ]),
        min: [-0.25, -0.25, 0],
        max: [0.25, 0.25, 0]
      },
      ...attributes
    }
  };
}

/** Wraps meshes, nodes and skins in a post-processed glTF document whose scene draws `nodes`. */
function makeGLTF(meshes: object[], nodes: object[], skins: object[] = []): GLTFPostprocessed {
  return {
    asset: {version: '2.0'},
    accessors: [],
    animations: [],
    buffers: [],
    bufferViews: [],
    cameras: [],
    images: [],
    materials: [],
    meshes,
    nodes,
    samplers: [],
    scenes: [{id: 'scene', nodes}],
    skins,
    textures: []
  } as unknown as GLTFPostprocessed;
}

/** Makes a document whose square mesh is drawn from two nodes, left and right of the origin. */
function makeSharedMeshGLTF(): GLTFPostprocessed {
  const mesh = {id: 'square', primitives: [makeSquarePrimitive()]};
  return makeGLTF(
    [mesh],
    [
      {id: 'left', mesh, translation: [-0.5, 0, 0]},
      {id: 'right', mesh, translation: [0.5, 0, 0]}
    ]
  );
}

/** Makes a document whose square mesh is drawn on the left, and mirrored by a scale on the right. */
function makeMirroredSiblingsGLTF(): GLTFPostprocessed {
  const mesh = {id: 'square', primitives: [makeSquarePrimitive()]};
  return makeGLTF(
    [mesh],
    [
      {id: 'ordinary', mesh, translation: [-0.5, 0, 0]},
      {id: 'mirrored', mesh, translation: [0.5, 0, 0], scale: [-1, 1, 1]}
    ]
  );
}

/**
 * Makes a document with a joint on the left and a mesh node on the right that the joint skins and
 * a negative scale mirrors. The first square of the mesh is fully weighted to the joint, whose
 * inverse bind matrix is the identity, so it is drawn at the joint without a reflection. The
 * second square has no skin attributes, so it is drawn mirrored at the mesh node.
 */
function makeSkinnedMirroredMeshGLTF(): GLTFPostprocessed {
  const skinnedPrimitive = makeSquarePrimitive({
    JOINTS_0: {components: 4, value: new Uint8Array(24)},
    WEIGHTS_0: {
      components: 4,
      value: new Float32Array(Array.from({length: 6}, () => [1, 0, 0, 0]).flat())
    }
  });
  const mesh = {id: 'skinned-mesh', primitives: [skinnedPrimitive, makeSquarePrimitive()]};
  return makeGLTF(
    [mesh],
    [
      {id: 'joint', translation: [-0.5, 0, 0]},
      {id: 'mesh-node', mesh, skin: 0, translation: [0.5, 0, 0], scale: [-1, 1, 1]}
    ],
    [
      {
        id: 'skin',
        joints: [0],
        inverseBindMatrices: {value: new Float32Array(new Matrix4())}
      }
    ]
  );
}

/**
 * Draws every model node of a document in one render pass, setting the transform of each draw just
 * before it as a renderer does, and returns the alpha at a pixel column of the middle row.
 */
async function drawGLTF(
  device: Device,
  gltf: GLTFPostprocessed,
  options: {viewProjection?: Matrix4; modelOptions?: CreateGLTFScenegraphsOptions['modelOptions']}
): Promise<(column: number) => number> {
  const {viewProjection = new Matrix4(), modelOptions = {}} = options;
  const scenegraphs = createScenegraphsFromGLTF(device, gltf, {lights: false, modelOptions});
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
    const pass = device.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 0], clearDepth: 1});
    scenegraphs.scenes[0].traverse((node, {worldMatrix}) => {
      if (!(node instanceof ModelNode)) return;
      const modelMatrix = new Matrix4(worldMatrix).multiplyRight(node.matrix);
      node.model.shaderInputs.setProps({
        lighting: {lights: []},
        pbrProjection: {
          modelMatrix,
          modelViewProjectionMatrix: new Matrix4(viewProjection).multiplyRight(modelMatrix),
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
    return column => pixels[(HEIGHT / 2) * layout.bytesPerRow + column * layout.bytesPerPixel + 3];
  } finally {
    readback.destroy();
    framebuffer.destroy();
    texture.destroy();
    depthTexture.destroy();
    scenegraphs.destroy();
  }
}

for (const deviceType of ['webgl', 'webgpu'] as const) {
  test(`draws a mesh referenced by two nodes at both node transforms in one ${deviceType} render pass`, async context => {
    const device = await getTestDevice(deviceType);
    if (!device) return context.skip(`${deviceType} unavailable`);
    const getAlpha = await drawGLTF(device, makeSharedMeshGLTF(), {});
    expect(getAlpha(LEFT_COLUMN), `${deviceType} draws the left node`).toBeGreaterThan(0);
    expect(getAlpha(RIGHT_COLUMN), `${deviceType} draws the right node`).toBeGreaterThan(0);
    expect(getAlpha(MIDDLE_COLUMN), `${deviceType} leaves the gap between the nodes empty`).toBe(0);
  });

  test(`keeps the outside of a mirrored node under back-face culling on ${deviceType}`, async context => {
    const device = await getTestDevice(deviceType);
    if (!device) return context.skip(`${deviceType} unavailable`);
    const getAlpha = await drawGLTF(device, makeMirroredSiblingsGLTF(), {});
    expect(getAlpha(LEFT_COLUMN), `${deviceType} draws the ordinary node`).toBeGreaterThan(0);
    expect(getAlpha(RIGHT_COLUMN), `${deviceType} draws the mirrored node`).toBeGreaterThan(0);
  });

  test(`flips a 'cw' caller front face for a mirrored node on ${deviceType}`, async context => {
    const device = await getTestDevice(deviceType);
    if (!device) return context.skip(`${deviceType} unavailable`);
    // The caller reflects the scene and compensates with a 'cw' front face. The reflection moves
    // the ordinary node to the right and the mirrored node, reflected twice, to the left.
    const getAlpha = await drawGLTF(device, makeMirroredSiblingsGLTF(), {
      viewProjection: new Matrix4().scale([-1, 1, 1]),
      modelOptions: {parameters: {frontFace: 'cw'}}
    });
    expect(getAlpha(RIGHT_COLUMN), `${deviceType} draws the ordinary node`).toBeGreaterThan(0);
    expect(getAlpha(LEFT_COLUMN), `${deviceType} draws the mirrored node`).toBeGreaterThan(0);
  });

  test(`keeps the front face of a skinned primitive under a mirrored mesh node on ${deviceType}`, async context => {
    const device = await getTestDevice(deviceType);
    if (!device) return context.skip(`${deviceType} unavailable`);
    const getAlpha = await drawGLTF(device, makeSkinnedMirroredMeshGLTF(), {});
    expect(getAlpha(LEFT_COLUMN), `${deviceType} draws the skinned square`).toBeGreaterThan(0);
    expect(getAlpha(RIGHT_COLUMN), `${deviceType} draws the rigid square`).toBeGreaterThan(0);
  });
}
