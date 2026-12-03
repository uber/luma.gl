// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import type {Framebuffer} from '@luma.gl/core/api';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {AnimationLoop, type AnimationProps} from '@luma.gl/engine/api';
import SceneEffectsExample from '../../examples/experimental/scene-effect-attachments/app';

/** Runs the scene through its presentation pass without a native swapchain. */
class OffscreenSceneEffectsExample extends SceneEffectsExample {
  /** Presents into the test's borrowed target. */
  constructor(frame: AnimationProps, target: Framebuffer) {
    super(frame);
    this.presentationTarget = target;
  }
}

it.each([
  ['WebGPU', getWebGPUTestDevice],
  ['WebGL', getWebGLTestDevice]
] as const)('captures and finishes a scene on %s', async (_backend, getDevice, context) => {
  const device = await getDevice();
  if (!device) return context.skip();
  const canvasContext = device.getCanvasContext();
  const previousSize = canvasContext.getDrawingBufferSize();
  const animationLoop = new AnimationLoop({device});
  const frame = {
    device,
    canvasContext,
    canvas: canvasContext.canvas,
    animationLoop,
    width: 64,
    height: 48,
    aspect: 64 / 48,
    time: 1000,
    startTime: 0,
    engineTime: 1000,
    tick: 1,
    tock: 1,
    timeline: null,
    animationFrame: null
  } satisfies AnimationProps;
  const target = device.createFramebuffer({
    width: frame.width,
    height: frame.height,
    colorAttachments: ['rgba8unorm']
  });
  const example = new OffscreenSceneEffectsExample(frame, target);
  const handle = device.type === 'webgpu' ? (device.handle as GPUDevice) : undefined;
  handle?.pushErrorScope('validation');
  try {
    canvasContext.setDrawingBufferSize(frame.width, frame.height);
    example.onRender(frame);
    canvasContext.setDrawingBufferSize(67, 51);
    example.onRender({...frame, width: 67, height: 51, aspect: 67 / 51, time: 1100});
  } finally {
    try {
      expect(await handle?.popErrorScope()).toBe(handle ? null : undefined);
    } finally {
      example.onFinalize();
      target.destroy();
      canvasContext.setDrawingBufferSize(...previousSize);
      animationLoop.destroy();
    }
  }
});
