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

/** Adds one morph target, which moves the triangle along z, to every primitive of a mesh. */
function addMorphTarget(mesh: TestMesh): TestMesh {
  for (const primitive of mesh.primitives) {
    primitive.targets = [
      {POSITION: {components: 3, value: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])}}
    ] as unknown as typeof primitive.targets;
  }
  return mesh;
}

/**
 * Makes a document that draws a triangle mesh first from a node with `EXT_mesh_gpu_instancing`,
 * which gets its own copy of the mesh, then from an ordinary node.
 */
function makeInstancedThenOrdinaryGLTF(
  mesh: TestMesh,
  instancedNodeScale = [1, 1, 1]
): GLTFPostprocessed {
  const translations = {
    components: 3,
    count: 2,
    type: 'VEC3',
    value: new Float32Array([-1, 0, 0, 1, 0, 0])
  };
  return makeGLTF([mesh], [
    {
      id: 'instanced',
      mesh,
      scale: instancedNodeScale,
      extensions: {EXT_mesh_gpu_instancing: {attributes: {TRANSLATION: translations}}}
    },
    {id: 'ordinary', mesh, translation: [0, 2, 0]}
  ] as TestNode[]);
}

/**
 * Makes a document that draws one triangle mesh unmirrored, mirrored by a negative scale, and
 * mirrored twice (a negative scale under a mirroring matrix), then a second mesh only under a
 * mirroring matrix.
 */
function makeMirroredNodesGLTF(): GLTFPostprocessed {
  const sharedMesh = makeTriangleMesh('shared-triangle');
  const mirroredMesh = makeTriangleMesh('mirrored-triangle');
  const twiceMirroredNode = {id: 'twice-mirrored', mesh: sharedMesh, scale: [1, 1, -1]};
  const nodes = [
    {id: 'unmirrored', mesh: sharedMesh},
    {id: 'scaled', mesh: sharedMesh, scale: [-1, 1, 1]},
    {
      id: 'mirroring-parent',
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1],
      children: [twiceMirroredNode]
    },
    twiceMirroredNode,
    {
      id: 'mirrored-only',
      mesh: mirroredMesh,
      matrix: [-2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 5, 0, 0, 1]
    }
  ] as TestNode[];
  return makeGLTF([sharedMesh, mirroredMesh], nodes, [nodes[0], nodes[1], nodes[2], nodes[4]]);
}

/**
 * Makes a document with a joint at the origin and, beside it, a mesh node that the joint skins and
 * a negative scale mirrors. The first triangle of the mesh is fully weighted to the joint, whose
 * inverse bind matrix is the identity. The second triangle has no skin attributes.
 */
function makeSkinnedMirroredMeshGLTF(): GLTFPostprocessed {
  const [skinnedPrimitive] = makeTriangleMesh('skinned').primitives;
  skinnedPrimitive.attributes['JOINTS_0'] = {components: 4, value: new Uint8Array(12)} as never;
  skinnedPrimitive.attributes['WEIGHTS_0'] = {
    components: 4,
    value: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])
  } as never;
  const [rigidPrimitive] = makeTriangleMesh('rigid').primitives;
  const mesh = {id: 'skinned-mesh', primitives: [skinnedPrimitive, rigidPrimitive]} as TestMesh;
  const gltf = makeGLTF([mesh], [
    {id: 'joint'},
    {id: 'mirrored-mesh-node', mesh, skin: 0, scale: [-1, 1, 1]}
  ] as TestNode[]);
  gltf.skins = [
    {
      id: 'skin',
      joints: [0],
      inverseBindMatrices: {
        value: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
      }
    }
  ] as unknown as GLTFPostprocessed['skins'];
  return gltf;
}

/** One draw of a scene: its model, and whether its world transform has a negative determinant. */
type TestDraw = {model: Model; mirrored: boolean};

/** Returns every draw of a scene, in traversal order. */
function getDraws(scene: GroupNode): TestDraw[] {
  const draws: TestDraw[] = [];
  scene.traverse((node, {worldMatrix}) => {
    if (node instanceof ModelNode) {
      draws.push({model: node.model, mirrored: worldMatrix.determinant() < 0});
    }
  });
  return draws;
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

/** Returns the model of every model node under a scenegraph node, in traversal order. */
function getModels(root: GroupNode): Model[] {
  const models: Model[] = [];
  root.traverse(node => {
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
  // gltf-node-meshes-render.spec.ts checks that each node draws at its own transform on WebGPU.
  test('releases every model of a mesh drawn from several nodes on WebGPU', () => {
    const device = createWebGPUNullDevice();
    const initialBufferCount = getActiveBufferCount(device);
    const scenegraphs = createScenegraphsFromGLTF(device, makeSharedMeshGLTF(), {lights: false});
    try {
      expect(getModels(scenegraphs.scenes[0])).toHaveLength(2);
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
      const models = getModels(scenegraphs.scenes[0]);
      expect(models).toHaveLength(2);
      expect(models[0]).toBe(models[1]);
    } finally {
      scenegraphs.destroy();
      device.destroy();
    }
  });

  test.each([
    {name: 'on WebGPU', createDevice: createWebGPUNullDevice, mesh: makeTriangleMesh('triangle')},
    {
      name: 'with morph targets',
      createDevice: () => new NullDevice({}),
      mesh: addMorphTarget(makeTriangleMesh('triangle'))
    },
    {
      name: 'that is mirrored',
      createDevice: () => new NullDevice({}),
      mesh: makeTriangleMesh('triangle'),
      instancedNodeScale: [-1, 1, 1]
    }
  ])('draws the prebuilt mesh from an ordinary node after an instanced one $name', ({
    createDevice,
    mesh,
    instancedNodeScale
  }) => {
    const device = createDevice();
    const initialBufferCount = getActiveBufferCount(device);
    const gltf = makeInstancedThenOrdinaryGLTF(mesh, instancedNodeScale);
    const scenegraphs = createScenegraphsFromGLTF(device, gltf, {lights: false});
    try {
      const drawnModels = getModels(scenegraphs.scenes[0]);
      expect(drawnModels).toHaveLength(2);
      // The instanced node draws its own copy, so the ordinary node takes the prebuilt mesh
      // instead of leaving it allocated and undrawn.
      for (const prebuiltModel of getModels(scenegraphs.gltfMeshIdToNodeMap.get('triangle')!)) {
        expect(drawnModels).toContain(prebuiltModel);
      }
    } finally {
      scenegraphs.destroy();
    }
    expect(getActiveBufferCount(device)).toBe(initialBufferCount);
    device.destroy();
  });
});

describe('parseGLTF front faces under mirrored nodes', () => {
  test('winds models clockwise under mirrored nodes and shares a model per winding', () => {
    const device = new NullDevice({});
    const scenegraphs = createScenegraphsFromGLTF(device, makeMirroredNodesGLTF(), {
      lights: false
    });
    try {
      const draws = getDraws(scenegraphs.scenes[0]);
      expect(draws.map(({mirrored}) => mirrored)).toEqual([false, true, false, true]);
      // glTF 2.0, section 3.7.4: triangles under a negative determinant wind clockwise.
      expect(draws.map(({model}) => model.parameters.frontFace)).toEqual([
        undefined,
        'cw',
        undefined,
        'cw'
      ]);
      // A model has one front face, so the shared mesh needs one model per winding.
      expect(draws[2].model).toBe(draws[0].model);
      expect(new Set(draws.map(({model}) => model)).size).toBe(3);
    } finally {
      scenegraphs.destroy();
      device.destroy();
    }
  });

  test.each([
    {name: 'the default', baseline: undefined, frontFaces: [undefined, 'cw', undefined, 'cw']},
    {name: "an explicit 'ccw'", baseline: 'ccw', frontFaces: ['ccw', 'cw', 'ccw', 'cw']},
    {name: "an explicit 'cw'", baseline: 'cw', frontFaces: ['cw', 'ccw', 'cw', 'ccw']}
  ] as const)('flips $name baseline front face under mirrored nodes', ({baseline, frontFaces}) => {
    const device = new NullDevice({});
    const scenegraphs = createScenegraphsFromGLTF(device, makeMirroredNodesGLTF(), {
      lights: false,
      // The default case passes `modelOptions: undefined`, as a caller forwarding an unset prop does.
      modelOptions: baseline && {parameters: {frontFace: baseline}}
    });
    try {
      const draws = getDraws(scenegraphs.scenes[0]);
      expect(draws.map(({mirrored}) => mirrored)).toEqual([false, true, false, true]);
      // A caller that compensates for a reflection outside the asset sets 'cw' for every node,
      // so a mirrored node, reflected once more, winds counter-clockwise.
      expect(draws.map(({model}) => model.parameters.frontFace)).toEqual(frontFaces);
    } finally {
      scenegraphs.destroy();
      device.destroy();
    }
  });

  test('keeps the front face of skinned primitives under a mirrored mesh node', () => {
    const device = new NullDevice({});
    const scenegraphs = createScenegraphsFromGLTF(device, makeSkinnedMirroredMeshGLTF(), {
      lights: false
    });
    try {
      const drawnModels = getModels(scenegraphs.scenes[0]);
      // The joint palette includes the inverse world matrix of the mesh node, so the skinned
      // triangle is drawn through the unmirrored joint and still winds counter-clockwise. The
      // triangle without skin attributes is mirrored by the mesh node.
      expect(drawnModels.map(model => model.parameters.frontFace)).toEqual([undefined, 'cw']);
      // The prebuilt mesh takes the same windings, so the mesh node draws it.
      for (const prebuiltModel of getModels(scenegraphs.gltfMeshIdToNodeMap.get('skinned-mesh')!)) {
        expect(drawnModels).toContain(prebuiltModel);
      }
    } finally {
      scenegraphs.destroy();
      device.destroy();
    }
  });

  test('gives every draw its own model with the winding of its node on WebGPU', () => {
    const device = createWebGPUNullDevice();
    const scenegraphs = createScenegraphsFromGLTF(device, makeMirroredNodesGLTF(), {
      lights: false
    });
    try {
      const draws = getDraws(scenegraphs.scenes[0]);
      expect(new Set(draws.map(({model}) => model)).size).toBe(draws.length);
      expect(draws.map(({model}) => model.parameters.frontFace === 'cw')).toEqual(
        draws.map(({mirrored}) => mirrored)
      );
    } finally {
      scenegraphs.destroy();
      device.destroy();
    }
  });
});
