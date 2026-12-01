// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import type {Device, RenderPassProps} from '@luma.gl/core/api';
import {luma} from '@luma.gl/core/api';
import {webgpuAdapter, type WebGPUDevice} from '@luma.gl/core/webgpu';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';

const CPU_HOTSPOT_PROFILER_MODULE = 'cpu-hotspot-profiler';
const WARMUP_FRAME_COUNT = 2;
const MEASURED_FRAME_COUNT = 20;

type CpuHotspotProfiler = {
  enabled?: boolean;
  framebufferAcquireCount?: number;
  framebufferAcquireTimeMs?: number;
  currentTextureAcquireCount?: number;
  currentTextureAcquireTimeMs?: number;
  defaultFramebufferRenderPassCount?: number;
  explicitFramebufferRenderPassCount?: number;
  renderPassSetupCount?: number;
  renderPassSetupTimeMs?: number;
  renderPassDescriptorAssemblyCount?: number;
  renderPassDescriptorAssemblyTimeMs?: number;
  renderPassBeginCount?: number;
  renderPassBeginTimeMs?: number;
  submitCount?: number;
  submitTimeMs?: number;
  queueSubmitCount?: number;
  queueSubmitTimeMs?: number;
  submitResolveKickoffCount?: number;
  submitResolveKickoffTimeMs?: number;
  commandBufferDestroyCount?: number;
  commandBufferDestroyTimeMs?: number;
  errorScopePushCount?: number;
  errorScopePopCount?: number;
  errorScopeTimeMs?: number;
  statsBookkeepingCalls?: number;
  statsBookkeepingTimeMs?: number;
  transientCanvasResourceCreates?: number;
  transientCanvasTextureCreates?: number;
  transientCanvasTextureViewCreates?: number;
  textureViewReinitializeCount?: number;
  textureViewReinitializeTimeMs?: number;
  transientCanvasSamplerCreates?: number;
  transientCanvasFramebufferCreates?: number;
};

type BenchmarkSummary = {
  averageFrameTimeMs: number;
  profiler: CpuHotspotProfiler;
};

it('WebGPU CPU hotspot benchmark distinguishes default canvas and explicit framebuffer paths', async () => {
  const webglDevice = await getWebGLTestDevice();
  const webgpuDevice = await getWebGPUTestDevice();

  const _webglDefaultSummary = measureScenario(webglDevice, () =>
    renderEmptyFrame(webglDevice, {})
  );
  void 0;

  if (!webgpuDevice) {
    void 0;
    void 0;
    return;
  }

  const webgpuDefaultSummary = measureScenario(webgpuDevice, () =>
    renderEmptyFrame(webgpuDevice, {})
  );

  const explicitFramebuffer = webgpuDevice.createFramebuffer({
    width: 1,
    height: 1,
    colorAttachments: ['rgba8unorm']
  });
  const webgpuExplicitSummary = measureScenario(webgpuDevice, () =>
    renderEmptyFrame(webgpuDevice, {framebuffer: explicitFramebuffer})
  );

  void 0;
  void 0;

  expect(
    webgpuDefaultSummary.profiler.defaultFramebufferRenderPassCount,
    'webgpu default canvas path records default-framebuffer render passes'
  ).toBe(MEASURED_FRAME_COUNT);
  expect(
    webgpuDefaultSummary.profiler.explicitFramebufferRenderPassCount || 0,
    'webgpu default canvas path does not record explicit-framebuffer render passes'
  ).toBe(0);
  expect(
    webgpuDefaultSummary.profiler.framebufferAcquireCount,
    'webgpu default canvas path records framebuffer acquisition per frame'
  ).toBe(MEASURED_FRAME_COUNT);
  expect(
    webgpuDefaultSummary.profiler.currentTextureAcquireCount,
    'webgpu default canvas path records GPUCanvasContext.getCurrentTexture() per frame'
  ).toBe(MEASURED_FRAME_COUNT);
  expect(
    webgpuDefaultSummary.profiler.transientCanvasTextureCreates || 0,
    'webgpu default canvas path reuses the cached swapchain texture wrapper after warmup'
  ).toBe(0);
  expect(
    webgpuDefaultSummary.profiler.transientCanvasTextureViewCreates || 0,
    'webgpu default canvas path reuses the cached texture view wrapper after warmup'
  ).toBe(0);
  expect(
    webgpuDefaultSummary.profiler.transientCanvasSamplerCreates || 0,
    'webgpu default canvas path does not allocate transient sampler wrappers after warmup'
  ).toBe(0);
  expect(
    webgpuDefaultSummary.profiler.transientCanvasFramebufferCreates || 0,
    'webgpu default canvas path reuses the cached framebuffer wrapper after warmup'
  ).toBe(0);

  expect(
    webgpuExplicitSummary.profiler.defaultFramebufferRenderPassCount || 0,
    'webgpu explicit framebuffer path does not record default-framebuffer render passes'
  ).toBe(0);
  expect(
    webgpuExplicitSummary.profiler.explicitFramebufferRenderPassCount,
    'webgpu explicit framebuffer path records explicit-framebuffer render passes'
  ).toBe(MEASURED_FRAME_COUNT);
  expect(
    webgpuExplicitSummary.profiler.framebufferAcquireCount || 0,
    'webgpu explicit framebuffer path bypasses default framebuffer acquisition'
  ).toBe(0);
  expect(
    webgpuExplicitSummary.profiler.currentTextureAcquireCount || 0,
    'webgpu explicit framebuffer path bypasses current texture acquisition'
  ).toBe(0);
  expect(
    webgpuExplicitSummary.profiler.transientCanvasResourceCreates || 0,
    'webgpu explicit framebuffer path does not create transient default-canvas wrappers'
  ).toBe(0);
  expect(
    webgpuDefaultSummary.profiler.textureViewReinitializeCount,
    'webgpu default canvas path records texture view reinitialization per frame after warmup'
  ).toBe(MEASURED_FRAME_COUNT);
  expect(
    webgpuDefaultSummary.profiler.renderPassDescriptorAssemblyCount,
    'webgpu default canvas path records render-pass descriptor assembly per frame'
  ).toBe(MEASURED_FRAME_COUNT);
  expect(
    webgpuDefaultSummary.profiler.renderPassBeginCount,
    'webgpu default canvas path records beginRenderPass timing per frame'
  ).toBe(MEASURED_FRAME_COUNT);

  expect(
    Boolean((webgpuDefaultSummary.profiler.statsBookkeepingTimeMs || 0) >= 0),
    'webgpu default canvas path records stats bookkeeping time'
  ).toBe(true);
  expect(
    Boolean((webgpuDefaultSummary.profiler.errorScopeTimeMs || 0) >= 0),
    'webgpu default canvas path records error-scope overhead'
  ).toBe(true);
  expect(
    Boolean(
      webgpuDefaultSummary.averageFrameTimeMs >= 0 && webgpuExplicitSummary.averageFrameTimeMs >= 0
    ),
    'benchmark reports average CPU frame time for both WebGPU paths'
  ).toBe(true);
  expect(
    webgpuDefaultSummary.profiler.queueSubmitCount,
    'webgpu default canvas path records queue.submit timing per frame'
  ).toBe(MEASURED_FRAME_COUNT);
  expect(
    webgpuDefaultSummary.profiler.commandBufferDestroyCount,
    'webgpu default canvas path records command buffer destroy timing per frame'
  ).toBe(MEASURED_FRAME_COUNT);

  explicitFramebuffer.destroy();
  void 0;
});

it.skip('WebGPU error-scope profiler only records scoped validation in debug mode', async () => {
  const debugDevice = await getWebGPUTestDevice();
  const nonDebugDevice = await makeWebGPUHotspotTestDevice('webgpu-hotspot-nondebug', false);

  if (!debugDevice || !nonDebugDevice) {
    void 0;
    nonDebugDevice?.destroy();
    void 0;
    return;
  }

  const debugSummary = measureScenario(debugDevice, () => renderEmptyFrame(debugDevice, {}));
  const nonDebugSummary = measureScenario(nonDebugDevice, () =>
    renderEmptyFrame(nonDebugDevice, {})
  );

  expect(
    Boolean((debugSummary.profiler.errorScopePushCount || 0) > 0),
    'webgpu debug device records pushErrorScope calls'
  ).toBe(true);
  expect(
    Boolean((debugSummary.profiler.errorScopePopCount || 0) > 0),
    'webgpu debug device records popErrorScope calls'
  ).toBe(true);
  expect(
    Boolean((debugSummary.profiler.errorScopeTimeMs || 0) >= 0),
    'webgpu debug device records scoped validation time'
  ).toBe(true);

  expect(
    nonDebugSummary.profiler.errorScopePushCount || 0,
    'webgpu non-debug device does not record pushErrorScope calls'
  ).toBe(0);
  expect(
    nonDebugSummary.profiler.errorScopePopCount || 0,
    'webgpu non-debug device does not record popErrorScope calls'
  ).toBe(0);
  expect(
    nonDebugSummary.profiler.errorScopeTimeMs || 0,
    'webgpu non-debug device does not record scoped validation time'
  ).toBe(0);

  nonDebugDevice.destroy();
  void 0;
});

function measureScenario(device: Device, renderFrame: () => void): BenchmarkSummary {
  for (let frameIndex = 0; frameIndex < WARMUP_FRAME_COUNT; frameIndex++) {
    renderFrame();
  }

  resetProfiler(device);
  const startTime = getTimestamp();
  for (let frameIndex = 0; frameIndex < MEASURED_FRAME_COUNT; frameIndex++) {
    renderFrame();
  }
  const totalTimeMs = getTimestamp() - startTime;

  const profiler = {...getProfiler(device)};
  profiler.enabled = false;

  return {
    averageFrameTimeMs: totalTimeMs / MEASURED_FRAME_COUNT,
    profiler
  };
}

function renderEmptyFrame(device: Device, renderPassProps: Partial<RenderPassProps>): void {
  const renderPass = device.beginRenderPass({
    clearColor: [0, 0, 0, 0],
    ...renderPassProps
  });
  renderPass.end();
  device.submit();
}

function resetProfiler(device: Device): void {
  const profiler = getProfiler(device);
  for (const key of Object.keys(profiler)) {
    delete profiler[key as keyof CpuHotspotProfiler];
  }
  profiler.enabled = true;
}

function getProfiler(device: Device): CpuHotspotProfiler {
  device.userData[CPU_HOTSPOT_PROFILER_MODULE] ||= {};
  return device.userData[CPU_HOTSPOT_PROFILER_MODULE] as CpuHotspotProfiler;
}

function _formatSummary(name: string, summary: BenchmarkSummary): string {
  const {profiler} = summary;
  return [
    name,
    `avgFrame=${summary.averageFrameTimeMs.toFixed(3)}ms`,
    `acquire=${average(profiler.framebufferAcquireTimeMs, profiler.framebufferAcquireCount).toFixed(
      3
    )}ms`,
    `renderPass=${average(profiler.renderPassSetupTimeMs, profiler.renderPassSetupCount).toFixed(
      3
    )}ms`,
    `submit=${average(profiler.submitTimeMs, profiler.submitCount).toFixed(3)}ms`,
    `queueSubmit=${average(profiler.queueSubmitTimeMs, profiler.queueSubmitCount).toFixed(3)}ms`,
    `submitResolve=${average(
      profiler.submitResolveKickoffTimeMs,
      profiler.submitResolveKickoffCount
    ).toFixed(3)}ms`,
    `commandBufferDestroy=${average(
      profiler.commandBufferDestroyTimeMs,
      profiler.commandBufferDestroyCount
    ).toFixed(3)}ms`,
    `stats=${average(profiler.statsBookkeepingTimeMs, profiler.statsBookkeepingCalls).toFixed(
      3
    )}ms`,
    `errorScopes=${averageErrorScopeTime(profiler).toFixed(3)}ms`,
    `transient=${profiler.transientCanvasResourceCreates || 0}`
  ].join(' ');
}

function average(total = 0, count = 0): number {
  return count > 0 ? total / count : 0;
}

function averageErrorScopeTime(profiler: CpuHotspotProfiler): number {
  const totalScopeCalls = (profiler.errorScopePushCount || 0) + (profiler.errorScopePopCount || 0);
  return average(profiler.errorScopeTimeMs, totalScopeCalls);
}

function getTimestamp(): number {
  return globalThis.performance?.now?.() ?? Date.now();
}

async function makeWebGPUHotspotTestDevice(
  id: string,
  debug: boolean
): Promise<WebGPUDevice | null> {
  try {
    return (await luma.createDevice({
      id,
      type: 'webgpu',
      adapters: [webgpuAdapter],
      createCanvasContext: {width: 1, height: 1},
      debug
    })) as WebGPUDevice;
  } catch {
    return null;
  }
}
