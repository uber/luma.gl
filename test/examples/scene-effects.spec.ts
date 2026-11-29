// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {AnimationLoop, type AnimationProps} from '@luma.gl/engine';
import SceneEffectsExample from '../../examples/experimental/gpu-scene-graph/scene-effects-app';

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
  const example = new SceneEffectsExample(frame);
  const handle = device.type === 'webgpu' ? (device.handle as GPUDevice) : undefined;
  handle?.pushErrorScope('validation');
  try {
    canvasContext.setDrawingBufferSize(frame.width, frame.height);
    example.onRender(frame);
    canvasContext.setDrawingBufferSize(67, 51);
    example.onRender({...frame, width: 67, height: 51, aspect: 67 / 51, time: 1100});
  } finally {
    const error = await handle?.popErrorScope();
    example.onFinalize();
    canvasContext.setDrawingBufferSize(...previousSize);
    animationLoop.destroy();
    expect(error).toBe(handle ? null : undefined);
  }
});
