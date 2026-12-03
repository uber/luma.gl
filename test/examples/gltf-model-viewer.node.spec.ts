// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {readFile} from 'node:fs/promises';
import {parse} from '@loaders.gl/core';
import {GLTFLoader} from '@loaders.gl/scene/gltf';
import {postProcessGLTF} from '@luma.gl/engine/gltf';
import {ModelNode} from '@luma.gl/engine/scenegraph';
import {createScenegraphsFromGLTF} from '@luma.gl/engine/gltf';
import {Matrix4} from '@math.gl/core/matrix';
import {NullDevice} from '@luma.gl/core/test-utils';
import {expect, test, vi} from 'vitest';
import GLTFViewer from '../../examples/tutorials/hello-gltf/app';

test('glTF viewer teardown releases the registered scenegraphs and notifies controls once', async () => {
  const source = await readFile(
    new URL('../../modules/engine/test/gltf/data/SimpleInstancing.glb', import.meta.url)
  );
  const gltf = postProcessGLTF(await parse(source, GLTFLoader, {gltf: {loadImages: false}}));
  const device = new NullDevice({});
  const scenegraphs = createScenegraphsFromGLTF(device, gltf);
  const onUnload = vi.fn();
  const modelNodes: ModelNode[] = [];
  for (const scene of scenegraphs.scenes) {
    scene.traverse(node => {
      if (node instanceof ModelNode) {
        modelNodes.push(node);
      }
    });
  }
  const destroyModels = modelNodes.map(node => vi.spyOn(node.model, 'destroy'));

  // Exercise teardown without starting browser input handlers or an asset fetch.
  const viewer: GLTFViewer = Object.create(GLTFViewer.prototype);
  const canvas = {style: {opacity: '0.2'}};
  Object.assign(viewer, {
    device: {getDefaultCanvasContext: () => ({canvas})},
    originalCanvasOpacity: '',
    orbitControls: {destroy() {}},
    scenegraphsFromGLTF: scenegraphs,
    modelLights: [],
    viewerOptions: {onUnload}
  });

  try {
    viewer.onFinalize();
    expect(canvas.style.opacity).toBe('');
    expect(viewer.scenegraphsFromGLTF).toBeUndefined();
    expect(onUnload).toHaveBeenCalledTimes(1);
    expect(onUnload).toHaveBeenCalledWith(scenegraphs);
    expect(destroyModels.length).toBeGreaterThan(0);
    for (const destroyModel of destroyModels) {
      expect(destroyModel).toHaveBeenCalledTimes(1);
    }

    viewer.onFinalize();
    expect(onUnload).toHaveBeenCalledTimes(1);
  } finally {
    device.destroy();
  }
});

test('an inline glTF preview waits for a drawable primitive and reports terminal failures', () => {
  const viewer: GLTFViewer = Object.create(GLTFViewer.prototype);
  const device = new NullDevice({});
  const failed = {
    shaderInputs: {setProps() {}},
    draw: () => false,
    pipeline: {isErrored: true}
  };
  const pending = {
    shaderInputs: {setProps() {}},
    draw: vi.fn(() => false),
    pipeline: {isErrored: false, isPending: true},
    vertexArray: {getDrawValidationError: () => null}
  };
  const primitives = [failed, pending];
  const scene = {
    traverse(visit: (node: {model: typeof failed}, context: {worldMatrix: Matrix4}) => void) {
      for (const model of primitives) visit({model}, {worldMatrix: new Matrix4()});
    }
  };
  Object.assign(viewer, {
    firstFrameStatus: 'loading',
    scenegraphsFromGLTF: {scenes: [scene]},
    viewerOptions: {animate: false},
    orbitControls: {update() {}, distance: 4, getEyePosition: () => [0, 0, 4]},
    cameraHeight: 0,
    center: [0, 0, 0],
    sceneRadius: 1,
    modelLights: []
  });
  const frame = {device, aspect: 1, time: 0} as Parameters<GLTFViewer['onRender']>[0];
  try {
    viewer.onRender(frame);
    expect(viewer.firstFrameStatus).toBe('loading');
    pending.draw.mockReturnValue(true);
    viewer.onRender(frame);
    expect(viewer.firstFrameStatus).toBe('loading');
    pending.pipeline.isPending = false;
    viewer.onRender(frame);
    expect(viewer.firstFrameStatus).toBe('ready');
    viewer.firstFrameStatus = 'loading';
    // Production WebGL skips shader status queries after a successful draw.
    Object.defineProperty(device, 'type', {value: 'webgl'});
    pending.pipeline.isPending = true;
    viewer.onRender(frame);
    expect(viewer.firstFrameStatus).toBe('ready');
    viewer.firstFrameStatus = 'loading';
    primitives.pop();
    viewer.onRender(frame);
    expect(viewer.firstFrameStatus).toEqual(
      new Error('The glTF render pipeline failed to initialize.')
    );
  } finally {
    device.destroy();
  }
});

test('glTF viewer releases the loading mesh when the asset has no scenes', () => {
  const device = new NullDevice({});
  const destroy = vi.fn();
  const viewer: GLTFViewer = Object.create(GLTFViewer.prototype);
  Object.assign(viewer, {
    firstFrameStatus: 'loading',
    scenegraphsFromGLTF: {scenes: []},
    loadingModel: {destroy},
    loadingVisualDrawn: true
  });
  const frame = {device, aspect: 1, time: 0} as Parameters<GLTFViewer['onRender']>[0];
  try {
    viewer.onRender(frame);
    viewer.onRender(frame);
    expect(viewer.firstFrameStatus).toEqual(
      new Error('The glTF asset contains no scene to render.')
    );
    expect(viewer.loadingVisualDrawn).toBe(false);
    expect(destroy).toHaveBeenCalledOnce();
  } finally {
    device.destroy();
  }
});
