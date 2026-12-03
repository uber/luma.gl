// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Texture} from '@luma.gl/core/api';
import {NullDevice} from '@luma.gl/core/test-utils';
import {GPUGraphFrame, GPUGraphFrameHistory} from '../../src/gpu-core/gpu-graph-frame-history';
import {GPUTextureHistory} from '../../src/gpu-core/gpu-texture-history';
import {expect, test, vi} from 'vitest';

test('graph frames settle texture roles and CPU state together and retain invalidation on discard', () => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  const color = new GPUTextureHistory(device, {
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    usage: Texture.SAMPLE
  });
  const depth = new GPUTextureHistory(device, {
    width: 1,
    height: 1,
    format: 'r32float',
    usage: Texture.SAMPLE
  });
  const originalColor = color.previousTexture;
  const originalDepth = depth.previousTexture;
  const history = new GPUGraphFrameHistory(
    device,
    [
      {history: color, previous: 'previousColor', current: 'color'},
      {history: depth, previous: 'previousDepth', current: 'depth'}
    ],
    {camera: 0}
  );
  const independent = new GPUGraphFrameHistory(device, [], {phase: 0});
  try {
    {
      using frame = new GPUGraphFrame(device.createCommandEncoder());
      expect(() => new GPUGraphFrame(frame.commandEncoder)).toThrow(/unclaimed/);
      const previous = history.beginFrame(frame, {camera: 1});
      independent.beginFrame(frame, {phase: 1});
      expect(previous.valid).toBe(false);
      expect(previous.textures['previousColor']).toBe(originalColor);
      expect(() => color.advance()).toThrow(/pending/);
      frame.submit();
      expect(history.previousState.camera).toBe(0);
    }
    expect(history.previousState.camera).toBe(1);
    expect(independent.previousState.phase).toBe(1);
    expect(color.previousTexture).not.toBe(originalColor);
    expect(depth.previousTexture).not.toBe(originalDepth);

    history.invalidate();
    const submit = vi.spyOn(device, 'submit').mockImplementationOnce(() => {
      throw new Error('submission failed');
    });
    try {
      using frame = new GPUGraphFrame(device.createCommandEncoder());
      expect(history.beginFrame(frame, {camera: 2}).valid).toBe(false);
      independent.beginFrame(frame, {phase: 2});
      expect(() => frame.submit()).toThrow('submission failed');
    } finally {
      submit.mockRestore();
    }

    const frame = new GPUGraphFrame(device.createCommandEncoder());
    const retry = history.beginFrame(frame, {camera: 3});
    expect(retry.valid).toBe(false);
    expect(retry.previousState.camera).toBe(1);
    expect(independent.previousState.phase).toBe(1);
    expect(retry.textures['previousColor']).toBe(color.previousTexture);
    frame.complete();
    frame.complete();
    expect(history.previousState.camera).toBe(1);
  } finally {
    color.destroy();
    depth.destroy();
    device.destroy();
  }
});
