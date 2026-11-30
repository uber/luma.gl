// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer, Texture} from '@luma.gl/core';
import type {
  Binding,
  Device,
  Framebuffer,
  RenderPipeline,
  Sampler,
  Shader,
  ShaderLayout,
  TextureFormat,
  TextureFormatColor,
  TextureFormatDepthStencil,
  TextureView
} from '@luma.gl/core';
import {
  encodeSceneCapturePass,
  type SceneCapturePassDefinition
} from '../../passes/scene-capture-pass';
import {
  GPUGraphFrameHistory,
  GPUTextureHistory,
  type GPUGraphFrame,
  type GPUCommandGraph,
  type GraphTextureView
} from '@luma.gl/graph/gpu-graph';
import type {TemporalGraphHistory} from '../graph/temporal-graph-history';
import type {TemporalFrame} from '../passes/screen-space/temporal-frame';
import {DEFAULT_KERNEL_SHARPNESS, DEFAULT_RESPONSIVENESS} from './temporal-math';
import type {TemporalVector2} from './temporal-math';
import {
  temporalUpscaleVertex,
  temporalUpscaleAccumulate,
  temporalUpscaleSharpen
} from './temporal-upscale-shaders';

type TemporalUpscalePassFrame = {
  outputSize: TemporalVector2;
  pipeline: RenderPipeline;
  bindings: Record<string, Binding>;
  clear?: boolean;
};

const temporalUpscaleAccumulationPass = {
  name: 'temporal-upscale-accumulation',
  target: 'history',
  pass: {clearColor: false, clearDepth: false, clearStencil: false},
  getPassProps: ({outputSize}) => ({parameters: {viewport: [0, 0, ...outputSize]}}),
  draw: (renderPass, {pipeline, bindings}) => {
    renderPass.setPipeline(pipeline);
    renderPass.setBindings(bindings);
    renderPass.draw({vertexCount: 3});
  }
} as const satisfies SceneCapturePassDefinition<TemporalUpscalePassFrame, 'history'>;

const temporalUpscaleSharpenPass = {
  name: 'temporal-upscale-sharpen',
  target: 'output',
  pass: {clearDepth: false, clearStencil: false},
  getPassProps: ({outputSize, clear}) => ({
    parameters: {viewport: [0, 0, ...outputSize]},
    clearColor: clear === false ? false : [0, 0, 0, 0]
  }),
  draw: temporalUpscaleAccumulationPass.draw
} as const satisfies SceneCapturePassDefinition<TemporalUpscalePassFrame, 'output'>;

/** Construction settings for the independent two-pass temporal upscaler. */
export type TemporalUpscalerProps = {
  /** Resource label prefix. */
  id?: string;
  /** Low-resolution input dimensions. */
  renderSize: [number, number];
  /** Accumulation and target dimensions. */
  outputSize: [number, number];
  /** Target color format, default rgba8unorm; must be a renderable color format. */
  outputFormat?: TextureFormat;
};

/** Per-frame inputs, all single-sampled, with top-left UVs and standard (not reversed) depth. */
export type TemporalUpscalerRenderOptions = Pick<
  TemporalFrame,
  'currentJitter' | 'resetHistory'
> & {
  /** Jittered render-sized premultiplied RGBA, filterable float/unorm. */
  colorTexture: Texture;
  /** Render-sized device depth, zero near and one far. */
  depthTexture: Texture;
  /**
   * Render-sized rgba16float: xy = unjittered current UV minus previous UV, z = 1 - expected previous
   * device depth, w = validity.
   */
  velocityTexture: Texture;
  /** Output-sized framebuffer, or the current canvas framebuffer. Must not alias inputs/history. */
  target: Framebuffer | null;
  /** Sharpening strength in [0,1]; zero is an exact history copy (default). */
  sharpness?: number;
  /** Accumulation kernel sharpness in [0.5,1], clamped; default 0.85. Larger values narrow the kernel. */
  kernelSharpness?: number;
  /**
   * Forget a history whose luminance is outside the current neighbourhood range, in [0,1],
   * clamped. Only a frame with a sample close to the output pixel forgets. Default 0.5. 0 keeps the
   * plain accumulation. A higher value removes stale features sooner, and it keeps less of the
   * detail that is smaller than a render pixel.
   */
  responsiveness?: number;
  /** Maximum history contribution of a full-weight sample, default 0.95. */
  historyWeightMax?: number;
  /**
   * Keep the fine detail of a history that explains the nearest sample of the current frame,
   * and clip only an inconsistent history. Default true. `false` clips the history of each
   * pixel to the low-resolution neighbourhood (the usual TAA rule), which removes detail
   * smaller than a render pixel.
   */
  sampleValidation?: boolean;
  /** Diagnostic target output; accumulated history remains unchanged. */
  debugView?: 'none' | 'velocity' | 'disocclusion' | 'history-weight';
  /** Clear the final target before drawing, default true. */
  clear?: boolean;
};

/** Per-encoding tuning and shared temporal frame inputs. */
export type TemporalUpscalerGraphFrame = Omit<
  TemporalUpscalerRenderOptions,
  'colorTexture' | 'depthTexture' | 'velocityTexture' | 'target'
>;

/** Logical texture views for the two upscaling passes. */
export type TemporalUpscalerGraphViews = {
  /** Jittered, render-resolution color. */
  color: GraphTextureView;
  /** Render-resolution device depth. */
  depth: GraphTextureView;
  /** Motion, expected previous depth and validity, at render resolution. */
  velocity: GraphTextureView<'rgba16float'>;
  /** Borrowed output-resolution color history roles. */
  colorHistory: TemporalGraphHistory<'rgba16float'>;
  /** Borrowed output-resolution depth and weight history roles. */
  auxiliaryHistory: TemporalGraphHistory<'rg16float'>;
  /** Final output-resolution color attachment. */
  output: GraphTextureView<TextureFormatColor>;
};

/** Owned texture pairs and framebuffers for the two direct-render destinations. */
type DirectHistory = {
  color: GPUTextureHistory<'rgba16float'>;
  auxiliary: GPUTextureHistory<'rg16float'>;
  framebuffers: Map<Texture, Framebuffer>;
  publication: GPUGraphFrameHistory<undefined>;
};

/** Raw-core WebGPU implementation inspired by AMD FSR 2; independently authored, non-neural. */
export class TemporalUpscaler {
  /** Device owning all resources. */
  private readonly device: Device;
  /** Resource label prefix. */
  private readonly id: string;
  /** Current input dimensions. */
  private renderSize: TemporalVector2;
  /** Current output dimensions. */
  private outputSize: TemporalVector2;
  /** Hand-packed four-vec4 uniform block. */
  private readonly uniformBuffer: Buffer;
  /** Clamped bilinear history sampler. */
  private readonly sampler: Sampler;
  /** Owned shader modules. */
  private readonly shaders: Shader[];
  /** Accumulation pipeline with two color attachments. */
  private readonly accumulatePipeline: RenderPipeline;
  /** Final single-target pipelines, one for each attachment state of a target. */
  private readonly sharpenPipelines = new Map<string, RenderPipeline>();
  /** Binding layout of the final pass. */
  private readonly sharpenShaderLayout: ShaderLayout;
  /** Color format of a `null` target. */
  private readonly outputFormat: TextureFormatColor;
  private history?: DirectHistory;
  private pendingFrame = false;
  /** Whether the next frame must start from current color. */
  private needsReset = true;
  /** Whether owned resources have been released. */
  private destroyed = false;

  /** Returns true for WebGPU devices; no WebGL implementation is provided. */
  static isSupported(device: Device): boolean {
    return device.info.type === 'webgpu';
  }

  /** Allocates pipelines. Direct rendering allocates its private history on first use. */
  constructor(device: Device, props: TemporalUpscalerProps) {
    if (!TemporalUpscaler.isSupported(device)) throw new Error('WebGPU required');
    this.device = device;
    this.id = props.id ?? 'temporal-upscaler';
    this.renderSize = [...props.renderSize];
    this.outputSize = [...props.outputSize];
    this.uniformBuffer = device.createBuffer({
      id: `${this.id}-settings`,
      byteLength: 64,
      usage: Buffer.UNIFORM | Buffer.COPY_DST
    });
    this.sampler = device.createSampler({
      minFilter: 'linear',
      magFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    });
    this.shaders = [
      device.createShader({
        id: `${this.id}-vertex`,
        stage: 'vertex',
        source: temporalUpscaleVertex
      }),
      device.createShader({
        id: `${this.id}-accumulate`,
        stage: 'fragment',
        source: temporalUpscaleAccumulate
      }),
      device.createShader({
        id: `${this.id}-sharpen`,
        stage: 'fragment',
        source: temporalUpscaleSharpen
      })
    ];
    const bindings: ShaderLayout['bindings'] = [
      {name: 'settings', type: 'uniform', group: 0, location: 0, minBindingSize: 64},
      {name: 'colorTexture', type: 'texture', group: 0, location: 1, sampleType: 'float'},
      {name: 'depthTexture', type: 'texture', group: 0, location: 2, sampleType: 'depth'},
      {name: 'velocityTexture', type: 'texture', group: 0, location: 3, sampleType: 'float'},
      {name: 'historyColor', type: 'texture', group: 0, location: 4, sampleType: 'float'},
      {name: 'historyAux', type: 'texture', group: 0, location: 5, sampleType: 'float'},
      {name: 'linearSampler', type: 'sampler', group: 0, location: 6, samplerType: 'filtering'}
    ];
    this.accumulatePipeline = device.createRenderPipeline({
      id: `${this.id}-accumulate`,
      vs: this.shaders[0],
      fs: this.shaders[1],
      topology: 'triangle-list',
      shaderLayout: {attributes: [], bindings},
      colorAttachmentFormats: ['rgba16float', 'rg16float']
    });
    this.sharpenShaderLayout = {
      attributes: [],
      bindings: [
        ...bindings,
        {name: 'resolvedColor', type: 'texture', group: 0, location: 7, sampleType: 'float'}
      ]
    };
    // The public API accepts TextureFormat; the target contract requires a color format.
    this.outputFormat = (props.outputFormat ?? 'rgba8unorm') as TextureFormatColor;
  }

  /** Releases direct-render histories and resets accumulation. Submit pending work first. */
  setSize(renderSize: TemporalVector2, outputSize: TemporalVector2): void {
    this.destroyHistories();
    this.renderSize = [...renderSize];
    this.outputSize = [...outputSize];
    this.resetHistory();
  }

  private ensureHistory(): DirectHistory {
    assert(!this.destroyed);
    if (this.history) return this.history;
    const [width, height] = this.outputSize;
    const common = {width, height, usage: Texture.TEXTURE | Texture.RENDER_ATTACHMENT};
    const color = new GPUTextureHistory(this.device, {
      ...common,
      id: this.id + '-color',
      format: 'rgba16float'
    });
    let auxiliary: GPUTextureHistory<'rg16float'> | undefined;
    const framebuffers = new Map<Texture, Framebuffer>();
    try {
      auxiliary = new GPUTextureHistory(this.device, {
        ...common,
        id: this.id + '-auxiliary',
        format: 'rg16float'
      });
      const attachments = [
        [color.previousTexture, auxiliary.previousTexture],
        [color.currentTexture, auxiliary.currentTexture]
      ];
      for (const [index, [colorTexture, auxiliaryTexture]] of attachments.entries()) {
        framebuffers.set(
          colorTexture,
          this.device.createFramebuffer({
            id: `${this.id}-history-${index}`,
            width,
            height,
            colorAttachments: [colorTexture, auxiliaryTexture]
          })
        );
      }
      const publication = new GPUGraphFrameHistory<undefined>(
        this.device,
        [
          {history: color, previous: 'previousColor', current: 'currentColor'},
          {history: auxiliary, previous: 'previousAuxiliary', current: 'currentAuxiliary'}
        ],
        undefined
      );
      this.history = {color, auxiliary, framebuffers, publication};
      return this.history;
    } catch (error) {
      for (const framebuffer of framebuffers.values()) framebuffer.destroy();
      auxiliary?.destroy();
      color.destroy();
      throw error;
    }
  }

  /**
   * Encodes accumulation and sharpening. Supply a graph frame to publish both histories on
   * submission and completion. With the default encoder, submit before the next render or resize.
   */
  render(options: TemporalUpscalerRenderOptions, frame?: GPUGraphFrame): void {
    this.assertIdle();
    if (frame && frame.device !== this.device)
      throw new Error('Upscaler frame uses another device');
    try {
      this.encodeFrame(options, frame);
    } catch (error) {
      frame?.fail();
      throw error;
    }
  }

  private encodeFrame(
    options: TemporalUpscalerRenderOptions,
    frame: GPUGraphFrame | undefined
  ): void {
    const {color, auxiliary, framebuffers, publication} = this.ensureHistory();
    const commandEncoder = frame?.commandEncoder ?? this.device.commandEncoder;
    const uniforms = this.getUniforms(options, this.needsReset || Boolean(options.resetHistory));
    if (frame) {
      frame.attachHistory(submitted => {
        if (submitted) this.needsReset = false;
        this.pendingFrame = false;
      });
      this.pendingFrame = true;
      publication.beginFrame(frame, undefined);
      this.device.writeBufferViaCommandEncoder(commandEncoder, this.uniformBuffer, uniforms);
    } else {
      this.uniformBuffer.write(uniforms);
    }
    const nextColor = color.currentTexture;
    const nextFramebuffer = framebuffers.get(nextColor);
    assert(nextFramebuffer);
    const bindings = {
      settings: this.uniformBuffer,
      colorTexture: options.colorTexture,
      depthTexture: options.depthTexture,
      velocityTexture: options.velocityTexture,
      historyColor: color.previousTexture,
      historyAux: auxiliary.previousTexture,
      linearSampler: this.sampler
    };
    encodeSceneCapturePass(temporalUpscaleAccumulationPass, {
      commandEncoder,
      framebuffers: {history: nextFramebuffer},
      frame: {pipeline: this.accumulatePipeline, outputSize: this.outputSize, bindings}
    });
    // A color-only view of the target avoids coupling this pipeline to a caller's
    // depth format or additional MRT attachments. These borrowed views remain caller-owned.
    const target =
      options.target ??
      this.device.getDefaultCanvasContext().getCurrentFramebuffer({depthStencilFormat: false});
    const colorTarget =
      target.depthStencilAttachment || target.colorAttachments.length > 1
        ? this.device.createFramebuffer({
            width: this.outputSize[0],
            height: this.outputSize[1],
            colorAttachments: [target.colorAttachments[0]]
          })
        : target;
    try {
      encodeSceneCapturePass(temporalUpscaleSharpenPass, {
        commandEncoder,
        framebuffers: {output: colorTarget},
        frame: {
          pipeline: this.getSharpenPipeline(colorTarget),
          outputSize: this.outputSize,
          bindings: {...bindings, resolvedColor: nextColor},
          clear: options.clear
        }
      });
    } finally {
      if (colorTarget !== target) colorTarget.destroy();
    }
    if (!frame) {
      color.advance();
      auxiliary.advance();
      this.needsReset = false;
    }
  }

  /**
   * Appends accumulation and sharpening to a WebGPU command graph. The compiled graph
   * borrows this upscaler's pipelines and the supplied history roles. Set resetHistory
   * on the first frame and camera cuts. Use one GPUGraphFrameHistory group to publish both pairs
   * on submission. Rebuild the graph after setSize and destroy it before the upscaler.
   */
  addToGraph<Frame extends TemporalUpscalerGraphFrame>(
    graph: GPUCommandGraph<Frame>,
    views: TemporalUpscalerGraphViews
  ): void {
    const {color, depth, velocity, colorHistory, auxiliaryHistory, output} = views;
    const inputs = [color, depth, velocity];
    const outputs = [
      colorHistory.previous,
      colorHistory.current,
      auxiliaryHistory.previous,
      auxiliaryHistory.current,
      output
    ];
    // Shader coordinates are relative to the render and output sizes configured on this upscaler.
    assert(
      graph.device === this.device &&
        inputs.every(
          view => view.width === this.renderSize[0] && view.height === this.renderSize[1]
        )
    );
    assert(
      outputs.every(view => view.width === this.outputSize[0] && view.height === this.outputSize[1])
    );
    const sampled = [...inputs, colorHistory.previous, auxiliaryHistory.previous].map(texture => ({
      texture,
      usage: 'sampled' as const
    }));
    const getBindings = (getTextureView: (view: GraphTextureView) => TextureView) => ({
      settings: this.uniformBuffer,
      colorTexture: getTextureView(color),
      depthTexture: getTextureView(depth),
      velocityTexture: getTextureView(velocity),
      historyColor: getTextureView(colorHistory.previous),
      historyAux: getTextureView(auxiliaryHistory.previous),
      linearSampler: this.sampler
    });
    graph.addRenderPass({
      id: this.id + '/accumulate',
      resources: sampled,
      attachments: {colorAttachments: [colorHistory.current, auxiliaryHistory.current]},
      compile: () => ({
        prepare: ({commandEncoder, parameters}) => {
          this.device.writeBufferViaCommandEncoder(
            commandEncoder,
            this.uniformBuffer,
            this.getUniforms(parameters, Boolean(parameters.resetHistory))
          );
        },
        getRenderPassProps: () => temporalUpscaleAccumulationPass.pass,
        encode: ({renderPass, getTextureView}) =>
          temporalUpscaleAccumulationPass.draw(renderPass, {
            pipeline: this.accumulatePipeline,
            outputSize: this.outputSize,
            bindings: getBindings(getTextureView)
          })
      })
    });
    graph.addRenderPass({
      id: this.id + '/sharpen',
      resources: [...sampled, {texture: colorHistory.current, usage: 'sampled'}],
      attachments: {colorAttachments: [output]},
      compile: () => {
        const pipeline = this.getSharpenPipelineForFormat(output.format);
        return {
          getRenderPassProps: ({parameters}) => ({
            ...temporalUpscaleSharpenPass.pass,
            clearColor: parameters.clear === false ? false : [0, 0, 0, 0]
          }),
          encode: ({renderPass, getTextureView}) =>
            temporalUpscaleSharpenPass.draw(renderPass, {
              pipeline,
              outputSize: this.outputSize,
              bindings: {
                ...getBindings(getTextureView),
                resolvedColor: getTextureView(colorHistory.current)
              }
            })
        };
      }
    });
  }

  private getUniforms(options: TemporalUpscalerGraphFrame, reset: boolean): Float32Array {
    const debugMode = {none: 0, velocity: 1, disocclusion: 2, 'history-weight': 3}[
      options.debugView ?? 'none'
    ];
    return new Float32Array([
      ...this.renderSize,
      ...this.outputSize,
      options.currentJitter[0] * this.renderSize[0],
      options.currentJitter[1] * this.renderSize[1],
      Number(reset),
      options.sharpness ?? 0,
      options.historyWeightMax ?? 0.95,
      debugMode,
      Number(options.sampleValidation ?? true),
      options.kernelSharpness ?? DEFAULT_KERNEL_SHARPNESS,
      options.responsiveness ?? DEFAULT_RESPONSIVENESS,
      0,
      0,
      0
    ]);
  }

  /** Discards history on the next render, without GPU work or clearing textures. */
  resetHistory(): void {
    this.assertIdle();
    this.needsReset = true;
  }

  /** Latest unsharpened output-sized rgba16float history; borrowed, never destroy it externally. */
  get historyTexture(): Texture {
    return this.ensureHistory().color.previousTexture;
  }

  /** Releases all owned GPU resources; call after submitting pending rendering. Idempotent. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyHistories();
    this.destroyed = true;
    this.accumulatePipeline.destroy();
    for (const pipeline of this.sharpenPipelines.values()) pipeline.destroy();
    this.sharpenPipelines.clear();
    for (const shader of this.shaders) shader.destroy();
    this.sampler.destroy();
    this.uniformBuffer.destroy();
  }

  /**
   * Gets the final pipeline for the attachment state of a target. A WebGPU pipeline must name
   * the color format and the depth-stencil format of the render pass. A canvas framebuffer has
   * a depth-stencil attachment, and an offscreen target usually has none.
   */
  private getSharpenPipeline(target: Framebuffer | null): RenderPipeline {
    const colorAttachment = target?.colorAttachments[0];
    const colorFormat = (colorAttachment?.props.format ??
      colorAttachment?.texture.props.format ??
      this.outputFormat) as TextureFormatColor;
    const depthFormat = target
      ? target.depthStencilAttachment?.texture.props.format
      : this.device.preferredDepthFormat;
    return this.getSharpenPipelineForFormat(
      colorFormat,
      depthFormat as TextureFormatDepthStencil | undefined
    );
  }

  private getSharpenPipelineForFormat(
    colorFormat: TextureFormatColor,
    depthFormat?: TextureFormatDepthStencil
  ): RenderPipeline {
    const key = `${colorFormat}/${depthFormat ?? 'none'}`;
    let pipeline = this.sharpenPipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        id: `${this.id}-sharpen-${key}`,
        vs: this.shaders[0],
        fs: this.shaders[2],
        topology: 'triangle-list',
        shaderLayout: this.sharpenShaderLayout,
        colorAttachmentFormats: [colorFormat],
        ...(depthFormat
          ? {
              depthStencilAttachmentFormat: depthFormat,
              parameters: {depthWriteEnabled: false, depthCompare: 'always'}
            }
          : {})
      });
      this.sharpenPipelines.set(key, pipeline);
    }
    return pipeline;
  }

  private assertIdle(): void {
    if (this.pendingFrame) throw new Error('Complete the pending upscaler frame first');
  }

  /** Releases both framebuffers and their owned history textures. */
  private destroyHistories(): void {
    this.assertIdle();
    if (!this.history) return;
    for (const framebuffer of this.history.framebuffers.values()) framebuffer.destroy();
    this.history.color.destroy();
    this.history.auxiliary.destroy();
    this.history = undefined;
  }
}
