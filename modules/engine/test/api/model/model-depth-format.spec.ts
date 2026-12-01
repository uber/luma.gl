// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it, vi} from 'vitest';
import {Model} from '@luma.gl/engine/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';

/** Draws one point at the center of clip space with a constant color. */
const POINT_WGSL = /* WGSL */ `
@vertex fn vertexMain() -> @builtin(position) vec4<f32> {
  return vec4<f32>(0.0, 0.0, 0.5, 1.0);
}

@fragment fn fragmentMain() -> @location(0) vec4<f32> {
  return vec4<f32>(1.0, 1.0, 1.0, 1.0);
}
`;

it('Model follows the depth attachment of the pass over parameters.depthFormat on WebGPU', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const reportedErrors = vi.spyOn(device, 'reportError');
  // glTF models carry depthFormat 'depth24plus'; shadow maps are 'depth32float'.
  const framebuffer = device.createFramebuffer({
    width: 1,
    height: 1,
    colorAttachments: ['rgba8unorm'],
    depthStencilAttachment: 'depth32float'
  });
  const model = new Model(device, {
    id: 'model-depth-format-test',
    source: POINT_WGSL,
    topology: 'point-list',
    vertexCount: 1,
    parameters: {depthFormat: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal'}
  });
  try {
    const renderPass = device.beginRenderPass({
      framebuffer,
      clearColor: [0, 0, 0, 0],
      clearDepth: 1
    });
    expect(model.draw(renderPass)).toBe(true);
    renderPass.end();
    device.submit();
    await device.handle.queue.onSubmittedWorkDone();
    // An incompatible pipeline fails SetPipeline and invalidates the whole command buffer.
    expect(reportedErrors.mock.calls.map(([error]) => error.message)).toEqual([]);
  } finally {
    reportedErrors.mockRestore();
    model.destroy();
    framebuffer.destroy();
  }
});
