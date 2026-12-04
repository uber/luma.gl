// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {readFile} from 'node:fs/promises';
import {parse} from '@loaders.gl/core';
import {GLTFLoader} from '@loaders.gl/scene/gltf';
import {postProcessGLTF} from '@luma.gl/engine/gltf';
import {ModelNode} from '@luma.gl/engine/scenegraph';
import {GLTFSceneRenderer} from '@luma.gl/engine/gltf';
import {Matrix4} from '@math.gl/core/matrix';
import {NullDevice} from '@luma.gl/core/test-utils';
import {expect, test, vi} from 'vitest';
import GLTFViewer from '../../examples/tutorials/hello-gltf/app';

function mockNode<ModelType>(model: ModelType, transmission = false) {
  return Object.assign(Object.create(ModelNode.prototype), {
    model,
    matrix: new Matrix4(),
    bounds: null,
    userData: {gltfTransmissionFramebuffer: transmission}
  });
}

test('glTF viewer teardown releases the registered scenegraphs and notifies controls once', async () => {
  const source = await readFile(
    new URL('../../modules/engine/test/gltf/data/SimpleInstancing.glb', import.meta.url)
  );
  const gltf = postProcessGLTF(await parse(source, GLTFLoader, {gltf: {loadImages: false}}));
  const device = new NullDevice({});
  const renderer = new GLTFSceneRenderer(device, gltf);
  const {scenegraphs} = renderer;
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
    renderer,
    scenegraphsFromGLTF: scenegraphs,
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
    parameters: {},
    shaderInputs: {setProps() {}},
    draw: () => false,
    pipeline: {isErrored: true}
  };
  const pending = {
    parameters: {},
    shaderInputs: {setProps() {}},
    draw: vi.fn(() => false),
    pipeline: {isErrored: false, isPending: true},
    vertexArray: {getDrawValidationError: () => null}
  };
  const primitives = [failed, pending];
  const scene = {
    traverse(visit: (node: {model: typeof failed}, context: {worldMatrix: Matrix4}) => void) {
      for (const model of primitives) visit(mockNode(model), {worldMatrix: new Matrix4()});
    }
  };
  Object.assign(viewer, {
    firstFrameStatus: 'loading',
    renderer: Object.assign(Object.create(GLTFSceneRenderer.prototype), {
      device,
      scenegraphs: {scenes: [scene], gltf: {scenes: []}, lights: []}
    }),
    scenegraphsFromGLTF: {scenes: [scene]},
    viewerOptions: {animate: false},
    orbitControls: {update() {}, distance: 4, getEyePosition: () => [0, 0, 4]},
    cameraHeight: 0,
    center: [0, 0, 0],
    sceneRadius: 1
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
test('the inline glTF viewer captures zero-factor transmission materials and follows live edits', () => {
  const viewer: GLTFViewer = Object.create(GLTFViewer.prototype);
  const device = new NullDevice({});
  const captureTexture = device.createTexture({width: 4, height: 4});
  const target = device.createFramebuffer({
    width: 4,
    height: 4,
    colorAttachments: [captureTexture]
  });
  // NullFramebuffer leaves its resolved attachment views empty.
  target.colorAttachments = [captureTexture.view];
  const beginPass = vi.spyOn(device, 'beginRenderPass');
  const createTexture = vi.spyOn(device, 'createTexture');
  let backdropFactor: number | undefined;
  const backdrop = {
    material: {
      shaderInputs: {
        getUniformValues: () => ({pbrMaterial: {transmissionFactor: backdropFactor}})
      }
    },
    parameters: {blend: false},
    shaderInputs: {setProps: vi.fn()},
    draw: vi.fn(() => true),
    pipeline: {isErrored: false, isPending: false}
  };
  const glass = {
    ...backdrop,
    material: {
      shaderInputs: {getUniformValues: () => ({pbrMaterial: {transmissionFactor: 1}})}
    },
    shaderInputs: {setProps: vi.fn()},
    draw: vi.fn(() => true)
  };
  const scene = {
    traverse(
      visit: (
        node: {model: typeof backdrop; userData: {gltfTransmissionFramebuffer: boolean}},
        context: {worldMatrix: Matrix4}
      ) => void
    ) {
      for (const model of [backdrop, glass]) {
        visit(mockNode(model, true), {worldMatrix: new Matrix4()});
      }
    }
  };
  Object.assign(viewer, {
    device,
    firstFrameStatus: 'loading',
    renderer: Object.assign(Object.create(GLTFSceneRenderer.prototype), {
      device,
      getTransmissionTarget: () => target,
      scenegraphs: {scenes: [scene], gltf: {scenes: []}, lights: []}
    }),
    scenegraphsFromGLTF: {scenes: [scene]},
    viewerOptions: {animate: false},
    orbitControls: {update() {}, distance: 4, getEyePosition: () => [0, 0, 4]},
    cameraHeight: 0,
    center: [0, 0, 0],
    sceneRadius: 1
  });
  const frame = {device, aspect: 1, time: 0} as Parameters<GLTFViewer['onRender']>[0];
  try {
    for (const factor of [undefined, 0, 0.5, 0]) {
      backdropFactor = factor;
      beginPass.mockClear();
      backdrop.draw.mockClear();
      backdrop.shaderInputs.setProps.mockClear();
      glass.draw.mockClear();
      glass.shaderInputs.setProps.mockClear();

      viewer.onRender(frame);

      const capturePass = beginPass.mock.results[0].value;
      const surfacePass = beginPass.mock.results[1].value;
      expect(beginPass.mock.calls[0][0]?.framebuffer).toBe(target);
      expect(glass.draw.mock.calls).toEqual([[surfacePass]]);
      expect(
        glass.shaderInputs.setProps.mock.calls[0][0].pbrScene.pbr_transmissionFramebufferSampler
      ).toBe(captureTexture);
      if (factor === 0.5) {
        expect(backdrop.draw.mock.calls).toEqual([[surfacePass]]);
        expect(
          backdrop.shaderInputs.setProps.mock.calls[0][0].pbrScene
            .pbr_transmissionFramebufferSampler
        ).toBe(captureTexture);
      } else {
        expect(backdrop.draw.mock.calls).toEqual([[capturePass], [surfacePass]]);
        const binding =
          backdrop.shaderInputs.setProps.mock.calls[0][0].pbrScene
            .pbr_transmissionFramebufferSampler;
        expect(binding).toBeDefined();
        expect(binding).not.toBe(captureTexture);
      }
    }
  } finally {
    target.destroy();
    createTexture.mock.results[0]?.value?.destroy();
    captureTexture.destroy();
    device.destroy();
  }
});

test('cancelling a page-owned asset before viewer teardown leaves the loading status intact', async () => {
  const controller = new AbortController();
  const data = new Promise<never>((_, reject) =>
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason))
  );
  const viewer: GLTFViewer = Object.create(GLTFViewer.prototype);
  Object.assign(viewer, {
    device: {getDefaultCanvasContext: () => ({canvas: {style: {}}})},
    firstFrameStatus: 'loading',
    viewerOptions: {asset: {data, signal: controller.signal}}
  });
  vi.stubGlobal('document', {getElementById: () => null});
  try {
    const loading = viewer.loadGLTF();
    controller.abort();
    await loading;
    expect(viewer.firstFrameStatus).toBe('loading');
  } finally {
    vi.unstubAllGlobals();
  }
});
