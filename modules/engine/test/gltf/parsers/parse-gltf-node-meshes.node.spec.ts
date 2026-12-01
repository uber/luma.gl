// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {createScenegraphsFromGLTF, type GLTFPostprocessed} from '@luma.gl/engine/gltf';
import {type GroupNode, type Model, ModelNode} from '@luma.gl/engine';
import {NullDevice} from '@luma.gl/core/test-utils';
import {describe, expect, test} from 'vitest';

/** A post-processed glTF mesh, as `parseGLTF` reads it. */
type TestMesh = GLTFPostprocessed['meshes'][number];
/** A post-processed glTF node, as `parseGLTF` reads it. */
type TestNode = GLTFPostprocessed['nodes'][number];

/** Makes a glTF mesh with one triangle in the z = 0 plane. */
function makeTriangleMesh(id: string): TestMesh {
  return {
    id,
    primitives: [
      {
        attributes: {
          POSITION: {
            components: 3,
            value: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
            min: [0, 0, 0],
            max: [1, 1, 0]
          }
        }
      }
    ]
  } as unknown as TestMesh;
}

/** Wraps meshes and nodes in a post-processed glTF document with one scene. */
function makeGLTF(meshes: TestMesh[], nodes: TestNode[], sceneNodes = nodes): GLTFPostprocessed {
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
    scenes: [{id: 'scene', nodes: sceneNodes}],
    skins: [],
    textures: []
  } as unknown as GLTFPostprocessed;
}

/** Makes a document whose triangle mesh is drawn from two nodes. */
function makeSharedMeshGLTF(): GLTFPostprocessed {
  const mesh = makeTriangleMesh('triangle');
  return makeGLTF([mesh], [
    {id: 'left', mesh, translation: [-1, 0, 0]},
    {id: 'right', mesh, translation: [1, 0, 0]}
  ] as TestNode[]);
}

/** Makes a `NullDevice` that reports WebGPU, so that glTF parsing takes its WebGPU path. */
function createWebGPUNullDevice(): NullDevice {
  const device = new NullDevice({});
  Object.defineProperties(device, {
    type: {value: 'webgpu'},
    info: {value: {...device.info, type: 'webgpu', shadingLanguage: 'wgsl'}}
  });
  return device;
}

/** Returns the model of every model node of a scene, in traversal order. */
function getDrawnModels(scene: GroupNode): Model[] {
  const models: Model[] = [];
  scene.traverse(node => {
    if (node instanceof ModelNode) {
      models.push(node.model);
    }
  });
  return models;
}

/** Returns the number of buffers that the device has created and not yet destroyed. */
function getActiveBufferCount(device: NullDevice): number {
  return device.statsManager.getStats('Resource Counts').get('Buffers Active').count;
}

describe('parseGLTF meshes drawn from several nodes', () => {
  test('gives every node its own model on WebGPU and releases the copies', () => {
    const device = createWebGPUNullDevice();
    const initialBufferCount = getActiveBufferCount(device);
    const scenegraphs = createScenegraphsFromGLTF(device, makeSharedMeshGLTF(), {lights: false});
    try {
      const models = getDrawnModels(scenegraphs.scenes[0]);
      expect(models).toHaveLength(2);
      // WebGPU uniform writes run before the pass, so one model drawn twice would land twice
      // at the transform of its last draw.
      expect(models[0]).not.toBe(models[1]);
    } finally {
      scenegraphs.destroy();
    }
    expect(getActiveBufferCount(device)).toBe(initialBufferCount);
    device.destroy();
  });

  test('keeps one model for the mesh on other devices', () => {
    const device = new NullDevice({});
    const scenegraphs = createScenegraphsFromGLTF(device, makeSharedMeshGLTF(), {lights: false});
    try {
      const models = getDrawnModels(scenegraphs.scenes[0]);
      expect(models).toHaveLength(2);
      expect(models[0]).toBe(models[1]);
    } finally {
      scenegraphs.destroy();
      device.destroy();
    }
  });
});
