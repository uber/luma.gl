// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {
  Device,
  Framebuffer,
  RenderPass,
  RenderPipeline,
  RenderPipelineParameters,
  TextureFormatColor,
  TextureFormatDepthStencil
} from '@luma.gl/core/api';
import type {Model} from '@luma.gl/engine/api';

/** Selects a cached splat pipeline compatible with the caller's render targets. */
export function bindSplatPipeline(
  device: Device,
  model: Model,
  renderPass: RenderPass,
  pipelines: Map<string, RenderPipeline>,
  parameters?: RenderPipelineParameters
): void {
  const framebuffer =
    (renderPass as RenderPass & {framebuffer?: Framebuffer}).framebuffer ??
    renderPass.props.framebuffer;
  const colorAttachmentFormats = framebuffer?.colorAttachments.map(attachment =>
    attachment ? (attachment.texture.format as TextureFormatColor) : null
  ) ?? [device.preferredColorFormat];
  const depthStencilAttachmentFormat = framebuffer?.depthStencilAttachment?.texture.format as
    | TextureFormatDepthStencil
    | undefined;
  const resolvedParameters: RenderPipelineParameters = {
    ...model.pipeline.props.parameters,
    ...parameters,
    sampleCount: framebuffer?.props.samples ?? 1
  };
  if (depthStencilAttachmentFormat) {
    resolvedParameters.depthFormat = depthStencilAttachmentFormat;
  }
  for (const key of Object.keys(resolvedParameters) as (keyof RenderPipelineParameters)[]) {
    if (
      (!depthStencilAttachmentFormat && /^(depth|stencil)/.test(key)) ||
      (resolvedParameters.blend === false && key !== 'blend' && key.startsWith('blend'))
    ) {
      delete resolvedParameters[key];
    }
  }
  const key = JSON.stringify([
    colorAttachmentFormats,
    depthStencilAttachmentFormat,
    resolvedParameters
  ]);
  let pipeline = pipelines.get(key);
  if (!pipeline) {
    pipeline = model.pipelineFactory.createRenderPipeline({
      ...model.pipeline.props,
      colorAttachmentFormats,
      depthStencilAttachmentFormat,
      parameters: resolvedParameters
    });
    pipelines.set(key, pipeline);
  }
  renderPass.setPipeline(pipeline);
}
