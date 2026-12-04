// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it, vi} from 'vitest';
import {
  Buffer,
  Texture,
  type Device,
  type Framebuffer,
  type TextureFormatDepthStencil
} from '@luma.gl/core/api';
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

it('Model draws without depth state into a pass that has no depth attachment on WebGPU', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const reportedErrors = vi.spyOn(device, 'reportError');
  const depthTarget = createTarget(device, 'depth24plus');
  const colorOnlyTarget = createTarget(device);
  // Without depth writes the model is valid in both passes, so only its pipeline must change.
  const model = new Model(device, {
    id: 'model-color-only-pass-test',
    source: POINT_WGSL,
    topology: 'point-list',
    vertexCount: 1,
    parameters: {depthFormat: 'depth24plus', depthWriteEnabled: false}
  });
  try {
    const depthPass = device.beginRenderPass({
      framebuffer: depthTarget.framebuffer,
      clearColor: [0, 0, 0, 0],
      clearDepth: 1
    });
    expect(model.draw(depthPass)).toBe(true);
    depthPass.end();
    const depthPipeline = model.pipeline;

    const colorOnlyPass = device.beginRenderPass({
      framebuffer: colorOnlyTarget.framebuffer,
      clearColor: [0, 0, 0, 0]
    });
    expect(model.draw(colorOnlyPass)).toBe(true);
    colorOnlyPass.end();
    device.submit();

    // The cache key must not hand the depth pass pipeline to the color-only pass.
    expect(model.pipeline).not.toBe(depthPipeline);
    expect(await readRedChannel(depthTarget.texture)).toBe(255);
    expect(await readRedChannel(colorOnlyTarget.texture)).toBe(255);
    expect(reportedErrors.mock.calls.map(([error]) => error.message)).toEqual([]);
  } finally {
    reportedErrors.mockRestore();
    model.destroy();
    depthTarget.framebuffer.destroy();
    depthTarget.texture.destroy();
    colorOnlyTarget.framebuffer.destroy();
    colorOnlyTarget.texture.destroy();
  }
});

it('Model draws without depth state into a render bundle without a depth attachment on WebGPU', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const reportedErrors = vi.spyOn(device, 'reportError');
  const colorOnlyTarget = createTarget(device);
  const model = new Model(device, {
    id: 'model-color-only-bundle-test',
    source: POINT_WGSL,
    topology: 'point-list',
    vertexCount: 1,
    parameters: {depthFormat: 'depth24plus', depthWriteEnabled: false}
  });
  const renderBundleEncoder = device.createRenderBundleEncoder({
    colorAttachmentFormats: ['rgba8unorm'],
    depthStencilAttachmentFormat: false
  });
  try {
    expect(model.draw(renderBundleEncoder)).toBe(true);
    const renderBundle = renderBundleEncoder.finish();
    const renderPass = device.beginRenderPass({
      framebuffer: colorOnlyTarget.framebuffer,
      clearColor: [0, 0, 0, 0]
    });
    renderPass.executeBundles([renderBundle]);
    renderPass.end();
    device.submit();
    renderBundle.destroy();

    expect(await readRedChannel(colorOnlyTarget.texture)).toBe(255);
    expect(reportedErrors.mock.calls.map(([error]) => error.message)).toEqual([]);
  } finally {
    reportedErrors.mockRestore();
    model.destroy();
    colorOnlyTarget.framebuffer.destroy();
    colorOnlyTarget.texture.destroy();
  }
});

/** Creates a 1x1 readable color target, with a depth attachment when a format is given. */
function createTarget(
  device: Device,
  depthStencilAttachment?: TextureFormatDepthStencil
): {framebuffer: Framebuffer; texture: Texture} {
  const texture = device.createTexture({
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    usage: Texture.RENDER_ATTACHMENT | Texture.COPY_SRC
  });
  const framebuffer = device.createFramebuffer({
    width: 1,
    height: 1,
    colorAttachments: [texture],
    ...(depthStencilAttachment ? {depthStencilAttachment} : {})
  });
  return {framebuffer, texture};
}

/** Reads the red channel of the single pixel of a 1x1 rgba8unorm texture. */
async function readRedChannel(texture: Texture): Promise<number> {
  const layout = texture.computeMemoryLayout({width: 1, height: 1});
  const buffer = texture.device.createBuffer({
    byteLength: layout.byteLength,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  try {
    texture.readBuffer({width: 1, height: 1}, buffer);
    const bytes = await buffer.readAsync(0, layout.byteLength);
    return bytes[0];
  } finally {
    buffer.destroy();
  }
}
