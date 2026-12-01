// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  assert,
  type RenderPipeline,
  type RenderPassProps,
  type ShaderLayout,
  type TextureFormatColor,
  type TextureFormatDepthStencil
} from '@luma.gl/core/api';
import {scanWGSLInterface} from '@luma.gl/core/wgsl';
import {RenderKernel} from '../execution/compute/render-kernel';
import type {GPUCommandGraphRenderNode, GPUGraphTextureView} from './gpu-command-graph-types';
import {GPURenderInputs, type GPURenderInputsProps} from './gpu-render-inputs';

/** Shared fullscreen triangle, with top-left UV coordinates at location zero. */
export const fullscreenVertexWGSL = `
struct GraphShaderPassVertex {
  @builtin(position) position: vec4<f32>,
  @location(0) textureCoordinates: vec2<f32>
};
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> GraphShaderPassVertex {
  let position = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  var result: GraphShaderPassVertex;
  result.position = vec4<f32>(position * 2.0 - 1.0, 0.0, 1.0);
  result.textureCoordinates = vec2<f32>(position.x, 1.0 - position.y);
  return result;
}`;

/** Fragment stage for a graph-owned fullscreen pipeline. Color formats follow its attachments. */
type FullscreenFragment = {
  /**
   * WGSL fragment module. It receives the generated fullscreen vertex stage's top-left-origin
   * UV coordinates at location zero.
   */
  source: string;
  /** Name of the fragment function in the module. Defaults to `fragmentMain`. */
  entryPoint?: string;
  /** Explicit layout for the fragment bindings. Omit it to infer the layout from WGSL. */
  shaderLayout?: ShaderLayout;
};

/** Declare a WebGPU fullscreen triangle using graph-owned attachments and named resource bindings. */
export type GPUGraphFullscreenDrawNode<Parameters = void> = Pick<
  GPUCommandGraphRenderNode<Parameters>,
  'id' | 'condition' | 'dependsOn' | 'publication' | 'description' | 'requiresFrame' | 'workload'
> & {
  /** Selects one fullscreen triangle drawn into graph-managed attachments. */
  readonly command: 'drawFullscreen';
  /**
   * Graph-owned attachment references that determine the pass formats, sample count, and
   * render dependencies.
   */
  readonly attachments: {
    /** Ordered output views, indexed by the fragment output location. */
    readonly colorAttachments: readonly GPUGraphTextureView<TextureFormatColor>[];
    /**
     * Optional single-sample targets, aligned with the color attachment array. A null entry
     * skips that slot.
     */
    readonly resolveTargets?: readonly (GPUGraphTextureView<TextureFormatColor> | null)[];
    /** Optional graph depth or stencil view used by the pass. */
    readonly depthStencilAttachment?: GPUGraphTextureView<TextureFormatDepthStencil>;
  };
  /**
   * Shader inputs resolved from current graph resources at encode time. The generated triangle
   * needs no vertex attributes.
   */
  readonly inputs?: Omit<GPURenderInputsProps, 'attributes'>;
  /** Attachment load/clear and viewport settings, evaluated for the current frame. */
  readonly pass?:
    | Omit<RenderPassProps, 'framebuffer' | 'resolveTargets'>
    | ((parameters: Parameters) => Omit<RenderPassProps, 'framebuffer' | 'resolveTargets'>);
} & (
    | {
        /**
         * Caller-owned fullscreen render pipeline. It must belong to the same device and generate
         * vertices from their indices.
         */
        readonly pipeline: RenderPipeline;
        /** Only present in the other form of this descriptor. */
        readonly fragment?: never;
      }
    | {
        /** Fragment shader configuration used to create a graph-owned fullscreen pipeline. */
        readonly fragment: FullscreenFragment;
        /** Only present in the other form of this descriptor. */
        readonly pipeline?: never;
      }
  );

/** Create the executable lazily. The command borrows caller pipelines and owns its generated kernel. */
export function lowerFullscreenDraw<Parameters>({
  command: _command,
  pipeline,
  fragment: fragmentDescriptor,
  inputs: declarations,
  pass,
  attachments: targets,
  ...node
}: GPUGraphFullscreenDrawNode<Parameters>): GPUCommandGraphRenderNode<Parameters> {
  const attachments = {
    colorAttachments: [...targets.colorAttachments],
    resolveTargets: targets.resolveTargets && [...targets.resolveTargets],
    depthStencilAttachment: targets.depthStencilAttachment
  };
  const inputs = new GPURenderInputs(declarations ?? {});
  const fragment = fragmentDescriptor && {...fragmentDescriptor};
  return {
    ...node,
    type: 'render',
    attachments,
    inputs,
    workload: {operation: 'drawFullscreen', ...node.workload, commandCount: 1},
    compile: ({device}) => {
      // Fullscreen commands use the WebGPU vertex index and do not bind vertex attributes.
      assert(device.type === 'webgpu' && (!pipeline || pipeline.device === device));
      const shaderLayout =
        fragment &&
        (fragment.shaderLayout ??
          scanWGSLInterface(fragment.source, {scanVertexAttributes: false}));
      // Fragment stages outside the WGSL scanner's supported subset require an explicit layout.
      assert(!fragment || shaderLayout);
      const kernel =
        fragment &&
        new RenderKernel(device, {
          id: node.id,
          vertexSource: fullscreenVertexWGSL,
          vertexEntryPoint: 'vertexMain',
          fragmentSource: fragment.source,
          fragmentEntryPoint: fragment.entryPoint ?? 'fragmentMain',
          shaderLayout: shaderLayout!,
          topology: 'triangle-list',
          colorAttachmentFormats: attachments.colorAttachments.map(view => view.format),
          ...(attachments.depthStencilAttachment
            ? {depthStencilAttachmentFormat: attachments.depthStencilAttachment.format}
            : {}),
          parameters: {
            depthWriteEnabled: false,
            sampleCount: (attachments.colorAttachments[0] ?? attachments.depthStencilAttachment!)
              .texture.samples
          }
        });
      return {
        getRenderPassProps: ({parameters}) => ({
          id: node.id,
          ...(typeof pass === 'function' ? pass(parameters) : pass)
        }),
        encode: context => {
          // Async graph compilation populates the kernel pipeline before the first encoding.
          const activePipeline = pipeline ?? kernel!.pipeline;
          context.renderPass.setPipeline(activePipeline);
          context.renderPass.setBindings(
            inputs.resolveBindings(activePipeline.shaderLayout, context)
          );
          context.renderPass.draw({vertexCount: 3});
        },
        destroy: () => kernel?.destroy()
      };
    }
  };
}
