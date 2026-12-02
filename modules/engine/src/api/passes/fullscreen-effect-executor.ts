// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {RenderPassParameters} from '@luma.gl/core/api';
import type {
  Binding,
  BindingDeclaration,
  CommandEncoder,
  ComputePass,
  DeviceResource,
  TextureFormat,
  TextureFormatColor,
  TextureView
} from '@luma.gl/core/api';
import {Buffer, Device, Framebuffer, RenderPass, Texture} from '@luma.gl/core/api';
import type {
  FullscreenEffectModule,
  EffectInputSource,
  EffectResource
} from './fullscreen-effect-module';
import type {FullscreenEffectComputeStage, FullscreenEffectPlan} from './fullscreen-effect-plan';
import {initializeShaderModule} from '@luma.gl/shaders';
import {ShaderInputs} from '../shader-inputs';
import {DynamicTexture} from '@luma.gl/core/dynamic';
import type {TextureBindingSource} from '@luma.gl/core/dynamic';
import {ClipSpace} from '../models/clip-space';
import {SwapFramebuffers} from '../compute/swap';
import {Computation} from '../compute/computation';
import {BackgroundTextureModel} from '../models/billboard-texture-model';

import {getFragmentShaderForRenderPass} from './get-fragment-shader';
import {textureTransform} from './texture-transform-module';

type ShaderPassLike = FullscreenEffectModule | FullscreenEffectPlan;
type ComputeStage = Omit<FullscreenEffectComputeStage, 'replacedPasses'>;
type FullscreenEffectDraw = NonNullable<FullscreenEffectModule['passes']>[0];

/** @internal One resolved fullscreen draw, before GPU objects are constructed. */
export type PlannedFullscreenPass = {
  ownerName: string;
  shaderPass: FullscreenEffectModule;
  subPass: FullscreenEffectDraw;
  inputs?: Partial<Record<string, EffectInputSource<string>>>;
  output?: 'previous' | string;
  uniforms?: Record<string, unknown>;
};

type EffectiveSubPass = Omit<PlannedFullscreenPass, 'subPass'> & {
  subPassRenderer: SubPassRenderer;
};

type ManagedRenderTarget = {
  name: string;
  spec: EffectResource;
  texture: Texture;
  framebuffer: Framebuffer;
  historyTexture?: Texture;
  historyFramebuffer?: Framebuffer;
  historyInitialized: boolean;
  writtenThisFrame: boolean;
};

const RESERVED_RENDER_TARGET_NAMES = new Set(['original', 'previous']);

/** Per-occurrence inputs keyed by shader module or binding name. */
export type EffectOccurrenceOverrides<BindingValue> = {
  /** Overrides shared frame bindings for this occurrence. */
  bindings?: Readonly<Record<string, BindingValue>>;
  /** Overrides shared frame uniforms for this occurrence. */
  uniforms?: Readonly<Record<string, Record<string, unknown>>>;
};

/** Construction props for {@link FullscreenEffectExecutor}. */
export type FullscreenEffectExecutorProps = {
  /** List of ShaderPasses or CompositeShaderPasses to apply to the sourceTexture */
  shaderPasses: ShaderPassLike[];
  /** Static overrides parallel to shaderPasses. */
  occurrences?: readonly (EffectOccurrenceOverrides<EffectBinding> | undefined)[];
  /** Optional typed ShaderInputs object for setting uniforms */
  shaderInputs?: ShaderInputs;
  /** Format of the shared previous-chain textures. Defaults to the canvas-preferred format. */
  colorFormat?: TextureFormatColor;
  /** Flip source and presentation sampling vertically. Defaults to true on WebGPU. */
  flipY?: boolean;
};

/** Source texture accepted by {@link FullscreenEffectExecutor}. */
export type EffectSourceTexture = DynamicTexture | Texture;
/** Binding accepted by shader pass inputs, including deferred texture binding sources. */
export type EffectBinding = Binding | TextureBindingSource;

/** Per-frame inputs accepted by {@link FullscreenEffectExecutor}. */
export type FullscreenEffectExecutorRenderOptions = {
  sourceTexture: EffectSourceTexture;
  uniforms?: Record<string, Record<string, unknown>>;
  bindings?: Record<string, EffectBinding>;
  /** Invalidates all persistent render targets before rendering this frame. */
  resetHistory?: boolean;
};

/**
 * Runs one or more shader passes against a source texture.
 *
 * The renderer owns:
 * - a shared ping-pong pair for the logical `previous` chain
 * - any named render targets declared by `FullscreenEffectPlan`
 * - a fullscreen model used both to seed the chain and to present to the screen
 *
 * Per-draw `uniforms` and `bindings` passed to `renderToTexture()` or `renderToScreen()` are
 * merged on top of the renderer's `shaderInputs`, which lets callers reuse one renderer instance
 * while varying pass inputs frame to frame.
 */
export class FullscreenEffectExecutor {
  device: Device;
  shaderInputs: ShaderInputs;
  passRenderers: PassRenderer[];
  swapFramebuffers: SwapFramebuffers;
  textureModel: BackgroundTextureModel;
  /** Targets referenced by each unfinished encoder or command buffer. */
  private readonly encodedTargets = new Map<CommandEncoder, Set<DeviceResource>>();
  /** Number of unfinished command streams using a target and whether resize replaced it. */
  private readonly targetUses = new Map<DeviceResource, {count: number; retired: boolean}>();

  constructor(device: Device, props: FullscreenEffectExecutorProps) {
    this.device = device;

    const executableShaderPasses = getExecutableShaderPasses(props.shaderPasses);
    executableShaderPasses.map(shaderPass => initializeShaderModule(shaderPass));

    const modules = executableShaderPasses.reduce(
      (object, shaderPass) => ({...object, [shaderPass.name]: shaderPass}),
      {}
    );
    this.shaderInputs = props.shaderInputs || new ShaderInputs(modules);

    const size = device.getCanvasContext().getDrawingBufferSize();
    const colorFormat = props.colorFormat ?? device.preferredColorFormat;
    this.swapFramebuffers = new SwapFramebuffers(device, {
      colorAttachments: [colorFormat],
      width: size[0],
      height: size[1]
    });

    this.textureModel = new BackgroundTextureModel(device, {
      backgroundTexture: this.swapFramebuffers.current.colorAttachments[0].texture,
      flipY: props.flipY ?? device.type === 'webgpu'
    });

    const flipY = props.flipY ?? device.type === 'webgpu';
    this.passRenderers = props.shaderPasses.map(
      (shaderPass, index) =>
        new PassRenderer(
          device,
          shaderPass,
          this.shaderInputs,
          flipY,
          colorFormat,
          props.occurrences?.[index]
        )
    );
  }

  /** Destroys resources created by this FullscreenEffectExecutor */
  destroy() {
    for (const passRenderer of this.passRenderers) {
      passRenderer.destroy();
    }
    this.swapFramebuffers.destroy();
    this.textureModel.destroy();
  }

  resize(size?: [width: number, height: number]): void {
    size ||= this.device.getCanvasContext().getDrawingBufferSize();
    /** Release a replaced allocation after its last recorded use. */
    const retire = (target: DeviceResource) => {
      const use = this.targetUses.get(target);
      if (use) use.retired = true;
      else target.destroy();
    };
    this.swapFramebuffers.resize({width: size[0], height: size[1]}, retire);
    for (const passRenderer of this.passRenderers) {
      passRenderer.resize(size, retire);
    }
  }

  /** Invalidates persistent composite-pass targets without destroying their allocations. */
  resetHistory(): void {
    for (const passRenderer of this.passRenderers) {
      passRenderer.resetHistory();
    }
  }

  renderToScreen(options: FullscreenEffectExecutorRenderOptions): boolean {
    return this.encodeToScreen(this.device.commandEncoder, options);
  }

  /**
   * Records the shader-pass chain and presentation into a caller-owned command encoder.
   * The encoder must belong to this renderer's device and have no active pass. This method does
   * not finish or submit the encoder.
   */
  encodeToScreen(
    commandEncoder: CommandEncoder,
    options: FullscreenEffectExecutorRenderOptions
  ): boolean {
    const outputTexture = this.encodeToTexture(commandEncoder, options);
    if (!outputTexture) {
      return false;
    }

    this.drawOutput(commandEncoder, outputTexture, null);
    return true;
  }

  /** @internal Records presentation of a completed effect output. */
  drawOutput(
    commandEncoder: CommandEncoder,
    outputTexture: Texture,
    target: Framebuffer | null,
    parameters?: RenderPassParameters
  ): void {
    const framebuffer =
      target ??
      this.device.getDefaultCanvasContext().getCurrentFramebuffer({depthStencilFormat: false});
    // Prepare fullscreen presentation bindings before opening the render pass so WebGPU
    // uploads stay on the parent command encoder rather than the active render pass encoder.
    const width = parameters?.viewport?.[2] ?? framebuffer.width;
    const height = parameters?.viewport?.[3] ?? framebuffer.height;
    this.textureModel.setProps({backgroundTexture: outputTexture}, [width, height]);
    this.textureModel.predraw(commandEncoder);
    const renderPass = commandEncoder.beginRenderPass({
      id: 'fullscreen-effect-executor-to-screen',
      ...(parameters && {parameters, clearColor: false, clearStencil: false}),
      framebuffer,
      clearDepth: false
    });
    try {
      this.textureModel.draw(renderPass);
    } finally {
      renderPass.end();
    }
  }

  /** Keep the current attachments alive for every WebGPU command stream that uses them. */
  private trackTargetUses(commandEncoder: CommandEncoder): void {
    if (!commandEncoder.onRelease) return;
    let targets = this.encodedTargets.get(commandEncoder);
    if (!targets) {
      targets = new Set();
      this.encodedTargets.set(commandEncoder, targets);
      commandEncoder.onRelease(() => this.releaseTargetUses(commandEncoder));
    }

    const {current, next} = this.swapFramebuffers;
    const resources: (DeviceResource | undefined)[] = [current, next];
    for (const passRenderer of this.passRenderers) {
      for (const target of Object.values(passRenderer.renderTargets)) {
        resources.push(
          target.framebuffer,
          target.texture,
          target.historyFramebuffer,
          target.historyTexture
        );
      }
    }
    for (const resource of resources) {
      if (!resource || targets.has(resource)) continue;
      targets.add(resource);
      const use = this.targetUses.get(resource);
      if (use) use.count++;
      else this.targetUses.set(resource, {count: 1, retired: false});
    }
  }

  /** Release only allocations that no unfinished command stream still references. */
  private releaseTargetUses(commandEncoder: CommandEncoder): void {
    const targets = this.encodedTargets.get(commandEncoder);
    this.encodedTargets.delete(commandEncoder);
    for (const target of targets ?? []) {
      const use = this.targetUses.get(target)!;
      if (--use.count === 0) {
        this.targetUses.delete(target);
        if (use.retired) target.destroy();
      }
    }
  }

  /** Runs the shaderPasses in sequence on the sourceTexture and returns a texture with the results.
   * @returns null if the the sourceTexture has not yet been loaded
   */
  renderToTexture(options: FullscreenEffectExecutorRenderOptions): Texture | null {
    return this.encodeToTexture(this.device.commandEncoder, options);
  }

  /**
   * Records the shader-pass chain into a caller-owned command encoder.
   * The encoder must belong to this renderer's device and have no active pass. This method does
   * not finish or submit the encoder.
   */
  encodeToTexture(
    commandEncoder: CommandEncoder,
    options: FullscreenEffectExecutorRenderOptions
  ): Texture | null {
    if (commandEncoder.device !== this.device) {
      throw new Error(
        'FullscreenEffectExecutor command encoder must belong to the renderer device'
      );
    }
    const {sourceTexture} = options;
    if (sourceTexture instanceof DynamicTexture && !sourceTexture.isReady) {
      return null;
    }
    const originalTexture =
      sourceTexture instanceof DynamicTexture ? sourceTexture.texture : sourceTexture;

    if (this.passRenderers.length === 0) {
      return originalTexture;
    }

    if (options.resetHistory) {
      this.resetHistory();
    }

    this.trackTargetUses(commandEncoder);

    // Seed the first shared framebuffer with the original source. This normalizes the starting
    // point for later passes so `previous` always refers to a drawing-buffer-sized texture.
    const sourceFramebuffer = getSeedFramebuffer(this.swapFramebuffers, originalTexture);
    this.textureModel.setProps({backgroundTexture: originalTexture}, [
      sourceFramebuffer.width,
      sourceFramebuffer.height
    ]);
    // The seed draw updates fullscreen bind groups, so it must be prepared before the
    // render pass begins to avoid command-encoder locking errors on WebGPU.
    this.textureModel.predraw(commandEncoder);

    const seedRenderPass = commandEncoder.beginRenderPass({
      id: 'fullscreen-effect-executor-seed-source',
      framebuffer: sourceFramebuffer,
      clearColor: [0, 0, 0, 1],
      clearDepth: false
    });
    this.textureModel.draw(seedRenderPass);
    seedRenderPass.end();

    let previousFramebuffer: Framebuffer | null = sourceFramebuffer;
    let previousTexture: Texture = getFramebufferTexture(sourceFramebuffer);
    let frameSucceeded = false;
    try {
      for (const passRenderer of this.passRenderers) {
        passRenderer.initializeHistoryTargets(originalTexture, this.textureModel, commandEncoder);
        passRenderer.runComputeOptimization({
          commandEncoder,
          originalTexture,
          previousTexture,
          runtimeUniforms: options.uniforms || {}
        });
        for (const execution of passRenderer.subPassExecutions) {
          const outputName = execution.output || 'previous';
          const outputFramebuffer: Framebuffer =
            outputName === 'previous'
              ? getNextPreviousFramebuffer(this.swapFramebuffers, previousFramebuffer)
              : passRenderer.getOutputFramebuffer(outputName);
          const outputTexture = getFramebufferTexture(outputFramebuffer);
          // Pipeline routing resolves logical input names like `original`, `previous`, or a named
          // render target into concrete textures for this draw.
          const resolvedBindings = passRenderer.resolveBindings({
            execution,
            originalTexture,
            previousTexture,
            outputTexture,
            externalBindings: options.bindings || {}
          });
          // Runtime uniforms are layered last so callers can update a renderer-owned pass without
          // reconstructing it every frame.
          const resolvedUniforms = resolveExecutionUniforms(
            this.shaderInputs,
            execution,
            options.uniforms || {},
            passRenderer.occurrence?.uniforms
          );

          execution.subPassRenderer.prepare({
            commandEncoder,
            bindings: resolvedBindings,
            textureScale: calculateTextureScale(
              (resolvedBindings['sourceTexture'] as Texture) || previousTexture,
              outputTexture
            ),
            uniforms: resolvedUniforms
          });
          const renderPass = commandEncoder.beginRenderPass({
            id: 'fullscreen-effect-executor-run-pass',
            framebuffer: outputFramebuffer,
            clearColor: [0, 0, 0, 1],
            clearDepth: 1
          });
          execution.subPassRenderer.draw(renderPass);
          renderPass.end();

          if (outputName === 'previous') {
            previousTexture = outputTexture;
            previousFramebuffer = outputFramebuffer;
          } else {
            passRenderer.markTargetWritten(outputName);
          }
        }
      }
      frameSucceeded = true;
    } finally {
      for (const passRenderer of this.passRenderers) {
        passRenderer.finishFrame(frameSucceeded);
      }
    }

    return previousTexture;
  }
}

/** Renders one `FullscreenEffectModule` or `FullscreenEffectPlan` entry in the chain. */
class PassRenderer {
  device: Device;
  shaderInputs: ShaderInputs;
  passDefinition: ShaderPassLike;
  renderTargets: Record<string, ManagedRenderTarget>;
  subPassExecutions: EffectiveSubPass[];
  computeRenderer?: FullscreenComputePass;

  constructor(
    device: Device,
    passDefinition: ShaderPassLike,
    shaderInputs: ShaderInputs,
    flipY: boolean,
    colorFormat: TextureFormatColor,
    readonly occurrence?: EffectOccurrenceOverrides<EffectBinding>
  ) {
    this.device = device;
    this.shaderInputs = shaderInputs;
    this.passDefinition = passDefinition;

    if (isCompositeShaderPass(passDefinition)) {
      validateRenderTargetNames(passDefinition.name, passDefinition.renderTargets || {});
      this.renderTargets = createManagedRenderTargets(
        device,
        passDefinition.renderTargets || {},
        colorFormat
      );
      const {compute, passes} = planFullscreenPasses(device, passDefinition, {colorFormat});
      if (compute) {
        this.computeRenderer = new FullscreenComputePass(
          device,
          compute,
          Object.fromEntries(
            Object.entries(this.renderTargets).map(([name, target]) => [
              name,
              target.texture.format
            ])
          )
        );
      }
      this.subPassExecutions = this.createPassExecutions(passes, flipY);
      return;
    }

    validateShaderPassDoesNotOwnRenderTargets(passDefinition, passDefinition.name);
    this.renderTargets = {};
    this.subPassExecutions = this.createPassExecutions(
      planShaderSubpasses(passDefinition, passDefinition.name),
      flipY
    );
  }

  destroy() {
    this.computeRenderer?.destroy();
    for (const execution of this.subPassExecutions) {
      execution.subPassRenderer.destroy();
    }
    destroyManagedRenderTargets(this.renderTargets);
  }

  resize(size: [width: number, height: number], retire: (target: DeviceResource) => void) {
    resizeManagedRenderTargets(this.device, this.renderTargets, size, retire);
  }

  runComputeOptimization(options: {
    commandEncoder: CommandEncoder;
    originalTexture: Texture;
    previousTexture: Texture;
    runtimeUniforms: Record<string, Record<string, unknown>>;
  }): void {
    if (!this.computeRenderer) {
      return;
    }
    const sourceTexture = this.resolveInputTexture(
      this.computeRenderer.optimization.input,
      options.originalTexture,
      options.previousTexture
    );
    const {optimization} = this.computeRenderer;
    const outputs = Object.fromEntries(
      Object.entries(optimization.outputs).map(([binding, targetName]) => [
        binding,
        this.renderTargets[targetName].texture.view
      ])
    );
    this.computeRenderer.prepare(options.commandEncoder, sourceTexture.view, outputs, {
      ...this.shaderInputs.getUniformValues()[optimization.uniformModule],
      ...optimization.uniforms,
      ...options.runtimeUniforms[optimization.uniformModule],
      ...this.occurrence?.uniforms?.[optimization.uniformModule]
    });
    const target = this.renderTargets[Object.values(optimization.outputs)[0]].texture;
    const pass = options.commandEncoder.beginComputePass({id: optimization.name});
    this.computeRenderer.dispatch(pass, target.width, target.height);
    pass.end();
    for (const targetName of Object.values(optimization.outputs)) {
      this.markTargetWritten(targetName);
    }
  }

  resetHistory(): void {
    for (const renderTarget of Object.values(this.renderTargets)) {
      renderTarget.historyInitialized = false;
      renderTarget.writtenThisFrame = false;
    }
  }

  initializeHistoryTargets(
    originalTexture: Texture,
    textureModel: BackgroundTextureModel,
    commandEncoder: CommandEncoder
  ): void {
    for (const renderTarget of Object.values(this.renderTargets)) {
      if (renderTarget.spec.lifetime !== 'history' || renderTarget.historyInitialized) {
        continue;
      }
      const historyFramebuffer = getHistoryFramebuffer(renderTarget);
      const initialize = renderTarget.spec.initialize || {
        clearColor: [0, 0, 0, 0] as [number, number, number, number]
      };
      if (initialize === 'original') {
        textureModel.setProps({backgroundTexture: originalTexture}, [
          historyFramebuffer.width,
          historyFramebuffer.height
        ]);
        textureModel.predraw(commandEncoder);
        const renderPass = commandEncoder.beginRenderPass({
          id: `${renderTarget.name}-initialize-history`,
          framebuffer: historyFramebuffer,
          clearColor: [0, 0, 0, 0],
          clearDepth: false
        });
        textureModel.draw(renderPass);
        renderPass.end();
      } else {
        const renderPass = commandEncoder.beginRenderPass({
          id: `${renderTarget.name}-clear-history`,
          framebuffer: historyFramebuffer,
          clearColor: initialize.clearColor,
          clearDepth: false
        });
        renderPass.end();
      }
      renderTarget.historyInitialized = true;
    }
  }

  getOutputFramebuffer(name: string): Framebuffer {
    return this.getRenderTarget(name).framebuffer;
  }

  markTargetWritten(name: string): void {
    this.getRenderTarget(name).writtenThisFrame = true;
  }

  finishFrame(succeeded: boolean): void {
    for (const renderTarget of Object.values(this.renderTargets)) {
      if (succeeded && renderTarget.spec.lifetime === 'history' && renderTarget.writtenThisFrame) {
        const historyTexture = getHistoryTexture(renderTarget);
        const historyFramebuffer = getHistoryFramebuffer(renderTarget);
        renderTarget.historyTexture = renderTarget.texture;
        renderTarget.historyFramebuffer = renderTarget.framebuffer;
        renderTarget.texture = historyTexture;
        renderTarget.framebuffer = historyFramebuffer;
        renderTarget.historyInitialized = true;
      }
      renderTarget.writtenThisFrame = false;
    }
  }

  getRenderTarget(name: string): ManagedRenderTarget {
    const renderTarget = this.renderTargets[name];
    if (!renderTarget) {
      throw new Error(`${this.getOwnerName()}: unknown render target "${name}"`);
    }
    return renderTarget;
  }

  resolveBindings(options: {
    execution: EffectiveSubPass;
    originalTexture: Texture;
    previousTexture: Texture;
    outputTexture: Texture;
    externalBindings: Record<string, EffectBinding>;
  }): Record<string, EffectBinding> {
    const {execution, originalTexture, previousTexture, outputTexture, externalBindings} = options;
    const inputMap = execution.inputs || {sourceTexture: 'previous'};
    const shaderInputBindings = this.shaderInputs.getModuleBindingValues(execution.shaderPass.name);
    const externalBindingsForPass = Object.fromEntries(
      Object.entries({...externalBindings, ...this.occurrence?.bindings}).filter(([name]) =>
        execution.shaderPass.bindingLayout?.some(binding => binding.name === name)
      )
    );
    // Shader-pass bindings stored in `shaderInputs` act as renderer-owned defaults. Per-draw
    // external bindings can override those defaults for frame-specific resources, while routed
    // logical inputs such as `sourceTexture` remain authoritative below.
    const resolvedBindings: Record<string, EffectBinding> = {
      ...shaderInputBindings,
      ...externalBindingsForPass
    };
    const outputName = execution.output || 'previous';

    for (const [bindingName, inputSource] of Object.entries(inputMap)) {
      if (!inputSource) {
        continue;
      }
      const texture = this.resolveInputTexture(inputSource, originalTexture, previousTexture);
      const target = inputSource in this.renderTargets ? this.renderTargets[inputSource] : null;
      if (
        outputName !== 'previous' &&
        inputSource === outputName &&
        target?.spec.lifetime !== 'history'
      ) {
        throw new Error(
          `${execution.ownerName}: subpass cannot read and write render target "${outputName}" in the same draw`
        );
      }
      if (texture === outputTexture) {
        throw new Error(
          `${execution.ownerName}: subpass cannot sample from the render target it is writing to`
        );
      }
      resolvedBindings[bindingName] = texture;
    }

    if (!('sourceTexture' in resolvedBindings)) {
      resolvedBindings['sourceTexture'] = previousTexture;
    }

    return resolvedBindings;
  }

  private createPassExecutions(
    passes: PlannedFullscreenPass[],
    flipY: boolean
  ): EffectiveSubPass[] {
    return passes.map(({subPass, ...pass}) => {
      validateSubPassRouting(pass.ownerName, pass.inputs, pass.output, this.renderTargets);
      return {
        ...pass,
        subPassRenderer: new SubPassRenderer(this.device, pass.shaderPass, subPass, flipY)
      };
    });
  }

  private resolveInputTexture(
    inputSource: string,
    originalTexture: Texture,
    previousTexture: Texture
  ): Texture {
    switch (inputSource) {
      case 'original':
        return originalTexture;
      case 'previous':
        return previousTexture;
      default: {
        const renderTarget = this.getRenderTarget(inputSource);
        if (renderTarget.spec.lifetime === 'history' && !renderTarget.writtenThisFrame) {
          return getHistoryTexture(renderTarget);
        }
        return renderTarget.texture;
      }
    }
  }

  private getOwnerName(): string {
    return this.passDefinition.name;
  }
}

/** @internal Shared executable for a fused fullscreen compute stage. */
export class FullscreenComputePass {
  readonly optimization: ComputeStage;

  private readonly computation: Computation;
  private readonly parameterBuffer: Buffer;

  constructor(
    device: Device,
    optimization: ComputeStage,
    outputFormats: Record<string, TextureFormat>
  ) {
    this.optimization = optimization;
    this.parameterBuffer = device.createBuffer({
      id: `${optimization.name}-parameters`,
      byteLength: Math.max(Math.ceil(optimization.uniformNames.length / 4) * 16, 16),
      usage: Buffer.UNIFORM | Buffer.COPY_DST
    });
    const outputBindings: BindingDeclaration[] = Object.entries(optimization.outputs).map(
      ([bindingName, targetName], outputIndex) => ({
        name: bindingName,
        type: 'storage',
        group: 0,
        location: outputIndex + 2,
        access: 'write-only',
        format: outputFormats[targetName]
      })
    );
    try {
      this.computation = new Computation(device, {
        id: optimization.name,
        source: optimization.source,
        shaderLayout: {
          bindings: [
            {name: optimization.uniformBinding, type: 'uniform', group: 0, location: 0},
            {
              name: 'sourceTexture',
              type: 'texture',
              group: 0,
              location: 1,
              sampleType: 'unfilterable-float'
            },
            ...outputBindings
          ]
        }
      });
    } catch (error) {
      this.parameterBuffer.destroy();
      throw error;
    }
  }

  /** Binds the current graph or renderer resources and records its uniform upload. */
  prepare(
    commandEncoder: CommandEncoder,
    source: TextureView,
    outputs: Record<string, TextureView>,
    effectiveUniforms: Record<string, unknown>
  ): void {
    const uniformValues = new Float32Array(
      Math.max(Math.ceil(this.optimization.uniformNames.length / 4) * 4, 4)
    );
    for (const [uniformIndex, uniformName] of this.optimization.uniformNames.entries()) {
      const value = effectiveUniforms[uniformName];
      uniformValues[uniformIndex] = typeof value === 'number' ? value : 0;
    }
    this.parameterBuffer.device.writeBufferViaCommandEncoder(
      commandEncoder,
      this.parameterBuffer,
      uniformValues
    );
    this.computation.setBindings({
      [this.optimization.uniformBinding]: this.parameterBuffer,
      sourceTexture: source,
      ...outputs
    });
    this.computation.predraw(commandEncoder);
  }

  /** Dispatches against the dimensions of the first declared storage output. */
  dispatch(pass: ComputePass, width: number, height: number): void {
    this.computation.dispatch(
      pass,
      Math.ceil(width / this.optimization.workgroupSize[0]),
      Math.ceil(height / this.optimization.workgroupSize[1]),
      1
    );
  }

  destroy(): void {
    this.computation.destroy();
    this.parameterBuffer.destroy();
  }
}

/** @internal Shared fullscreen draw executable. */
export class SubPassRenderer {
  model: ClipSpace;
  shaderPass: FullscreenEffectModule;
  subPass: FullscreenEffectDraw;
  flipY: boolean;

  constructor(
    device: Device,
    shaderPass: FullscreenEffectModule,
    subPass: FullscreenEffectDraw,
    flipY: boolean
  ) {
    initializeShaderModule(shaderPass);
    this.shaderPass = shaderPass;
    this.subPass = subPass;
    this.flipY = flipY;
    const action =
      subPass.action || (subPass.filter && 'filter') || (subPass.sampler && 'sample') || 'filter';
    const fs = getFragmentShaderForRenderPass({
      shaderPass,
      action,
      shadingLanguage: device.info.shadingLanguage
    });

    this.model = new ClipSpace(device, {
      id: `${shaderPass.name}-subpass`,
      source: fs,
      fs,
      modules: [textureTransform, shaderPass],
      parameters: {
        depthWriteEnabled: false
      }
    });
  }

  destroy() {
    this.model.destroy();
  }

  prepare(options: {
    commandEncoder: CommandEncoder;
    bindings: Record<string, EffectBinding>;
    textureScale: [number, number];
    uniforms?: Record<string, unknown>;
    /** Replay uploads when the previous graph encoder may have been discarded. */
    replayUniforms?: boolean;
  }): void {
    const {commandEncoder, bindings, textureScale, uniforms} = options;

    this.model.shaderInputs.setProps({
      textureTransform: {scale: textureScale, flipY: this.flipY ? 1 : 0}
    });
    this.model.shaderInputs.setProps({
      [this.shaderPass.name]: this.shaderPass.uniforms || {}
    });
    this.model.shaderInputs.setProps({
      [this.shaderPass.name]: uniforms || {}
    });
    this.model.setBindings(bindings || {});
    if (options.replayUniforms) {
      for (const block of this.model._uniformStore.uniformBlocks.values()) {
        block.setNeedsRedraw('graph effect upload');
      }
    }
    this.model.predraw(commandEncoder);
  }

  draw(renderPass: RenderPass): void {
    this.model.draw(renderPass);
  }
}

/** @internal Resolves compute selection and fullscreen draw routing for both executors. */
export function planFullscreenPasses(
  device: Device,
  effect: FullscreenEffectPlan,
  options: {allowCompute?: boolean; colorFormat?: TextureFormatColor} = {}
): {compute?: ComputeStage; passes: PlannedFullscreenPass[]} {
  const fallback = effect.initialPasses?.fragment ?? [];
  const compute =
    options.allowCompute !== false &&
    supportsComputeOptimization(device, effect, options.colorFormat)
      ? effect.initialPasses
        ? effect.initialPasses.compute
        : effect.compute
      : undefined;
  const steps = effect.initialPasses
    ? [...(compute ? [] : fallback), ...effect.steps]
    : compute
      ? effect.steps.filter(step => !effect.compute!.replacedPasses.includes(step.shaderPass.name))
      : effect.steps;
  return {
    compute,
    passes: steps.flatMap(step => {
      const ownerName = effect.name + '/' + step.shaderPass.name;
      validateShaderPassDoesNotOwnRenderTargets(step.shaderPass, ownerName);
      return planShaderSubpasses(step.shaderPass, ownerName, step);
    })
  };
}

/** Applies step-level routing to the first input and last output of a shader pass. */
function planShaderSubpasses(
  shaderPass: FullscreenEffectModule,
  ownerName: string,
  step?: FullscreenEffectPlan['steps'][number]
): PlannedFullscreenPass[] {
  const subPasses = shaderPass.passes ?? [];
  return subPasses.map((subPass, index) => ({
    ownerName,
    shaderPass,
    subPass,
    inputs: (index === 0 ? step?.inputs : undefined) ?? subPass.inputs,
    output: (index === subPasses.length - 1 ? step?.output : undefined) ?? subPass.output,
    uniforms: mergeUniforms(step?.uniforms, subPass.uniforms)
  }));
}

function getExecutableShaderPasses(shaderPasses: ShaderPassLike[]): FullscreenEffectModule[] {
  return shaderPasses.flatMap(shaderPass =>
    isCompositeShaderPass(shaderPass)
      ? [...(shaderPass.initialPasses?.fragment ?? []), ...shaderPass.steps].map(
          step => step.shaderPass
        )
      : [shaderPass]
  );
}

function isCompositeShaderPass(shaderPass: ShaderPassLike): shaderPass is FullscreenEffectPlan {
  return 'steps' in shaderPass;
}

/** @internal Returns whether a composite pass's optional compute path is valid for this device. */
export function supportsComputeOptimization(
  device: Device,
  compositeShaderPass: FullscreenEffectPlan,
  colorFormat: TextureFormatColor = device.preferredColorFormat
): boolean {
  const optimization = compositeShaderPass.initialPasses
    ? compositeShaderPass.initialPasses.compute
    : compositeShaderPass.compute;
  if (!optimization || device.type !== 'webgpu') {
    return false;
  }

  const outputNames = Object.values(optimization.outputs);
  if (
    outputNames.length === 0 ||
    outputNames.length > device.limits.maxStorageTexturesPerShaderStage ||
    optimization.workgroupSize[0] > device.limits.maxComputeWorkgroupSizeX ||
    optimization.workgroupSize[1] > device.limits.maxComputeWorkgroupSizeY ||
    optimization.workgroupSize[0] * optimization.workgroupSize[1] >
      device.limits.maxComputeInvocationsPerWorkgroup
  ) {
    return false;
  }

  return outputNames.every(targetName => {
    const target = compositeShaderPass.renderTargets?.[targetName];
    if (!target?.storage) {
      return false;
    }
    const format = target.format || colorFormat;
    return device.getTextureFormatCapabilities(format).store;
  });
}

function validateShaderPassDoesNotOwnRenderTargets(
  shaderPass: FullscreenEffectModule,
  ownerName: string
): void {
  const renderTargets = (
    shaderPass as FullscreenEffectModule & {renderTargets?: Record<string, unknown>}
  ).renderTargets;
  if (renderTargets && Object.keys(renderTargets).length > 0) {
    throw new Error(
      `${ownerName}: FullscreenEffectModule.renderTargets is not supported; use FullscreenEffectPlan.renderTargets instead`
    );
  }
}

function validateRenderTargetNames(
  ownerName: string,
  renderTargets: Record<string, EffectResource>
): void {
  for (const name of Object.keys(renderTargets)) {
    if (RESERVED_RENDER_TARGET_NAMES.has(name)) {
      throw new Error(`${ownerName}: render target name "${name}" is reserved`);
    }
  }
}

function validateSubPassRouting(
  ownerName: string,
  inputs: Partial<Record<string, EffectInputSource<string>>> | undefined,
  output: 'previous' | string | undefined,
  renderTargets: Record<string, ManagedRenderTarget>
): void {
  const inputMap = inputs || {sourceTexture: 'previous'};
  for (const inputSource of Object.values(inputMap)) {
    if (
      inputSource &&
      inputSource !== 'original' &&
      inputSource !== 'previous' &&
      !(inputSource in renderTargets)
    ) {
      throw new Error(`${ownerName}: unknown input source "${inputSource}"`);
    }
  }

  if (output && output !== 'previous' && !(output in renderTargets)) {
    throw new Error(`${ownerName}: unknown output target "${output}"`);
  }
}

function mergeUniforms(
  baseUniforms?: Record<string, unknown>,
  subPassUniforms?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!baseUniforms && !subPassUniforms) {
    return undefined;
  }

  return {
    ...(baseUniforms || {}),
    ...(subPassUniforms || {})
  };
}

/**
 * Resolves the effective uniform block for one execution.
 *
 * Merge order is:
 * 1. persisted renderer-level shader inputs
 * 2. uniforms baked into the composite pass or subpass definition
 * 3. per-draw runtime overrides
 */
function resolveExecutionUniforms(
  shaderInputs: ShaderInputs,
  execution: EffectiveSubPass,
  runtimeUniforms: Record<string, Record<string, unknown>>,
  occurrenceUniforms?: Readonly<Record<string, Record<string, unknown>>>
): Record<string, unknown> | undefined {
  return mergeUniforms(
    mergeUniforms(
      shaderInputs.getUniformValues()[execution.shaderPass.name] as Record<string, unknown>,
      execution.uniforms
    ),
    mergeUniforms(
      runtimeUniforms[execution.shaderPass.name],
      occurrenceUniforms?.[execution.shaderPass.name]
    )
  );
}

function createManagedRenderTargets(
  device: Device,
  renderTargets: Record<string, EffectResource>,
  colorFormat: TextureFormatColor
): Record<string, ManagedRenderTarget> {
  const size = device.getCanvasContext().getDrawingBufferSize();
  const managedRenderTargets: Record<string, ManagedRenderTarget> = {};

  for (const [name, resource] of Object.entries(renderTargets)) {
    const spec = resource.format ? resource : {...resource, format: colorFormat};
    if (spec.aliasFor) {
      const aliasedTarget = managedRenderTargets[spec.aliasFor];
      if (!aliasedTarget) {
        throw new Error(`${name}: target alias references an unknown earlier target`);
      }
      const targetSize = getRenderTargetSize(size, spec.scale);
      const targetFormat = spec.format ?? colorFormat;
      if (
        spec.lifetime === 'history' ||
        aliasedTarget.spec.lifetime === 'history' ||
        !hasMatchingRenderTargetScale(spec, aliasedTarget.spec) ||
        aliasedTarget.texture.width !== targetSize[0] ||
        aliasedTarget.texture.height !== targetSize[1] ||
        aliasedTarget.texture.format !== targetFormat ||
        (spec.storage && !aliasedTarget.spec.storage) ||
        !hasMatchingRenderTargetSampler(spec, aliasedTarget.spec)
      ) {
        throw new Error(
          `${name}: target alias must match a transient target's size, format, and sampler`
        );
      }
      managedRenderTargets[name] = aliasedTarget;
      continue;
    }

    managedRenderTargets[name] = createManagedRenderTarget(device, name, spec, size);
  }

  return managedRenderTargets;
}

function hasMatchingRenderTargetScale(
  firstTarget: EffectResource,
  secondTarget: EffectResource
): boolean {
  const firstScale = firstTarget.scale || [1, 1];
  const secondScale = secondTarget.scale || [1, 1];
  return firstScale[0] === secondScale[0] && firstScale[1] === secondScale[1];
}

function hasMatchingRenderTargetSampler(
  firstTarget: EffectResource,
  secondTarget: EffectResource
): boolean {
  const firstSampler = firstTarget.sampler || {};
  const secondSampler = secondTarget.sampler || {};
  const firstEntries = Object.entries(firstSampler);
  return (
    firstEntries.length === Object.keys(secondSampler).length &&
    firstEntries.every(
      ([name, value]) => secondSampler[name as keyof typeof secondSampler] === value
    )
  );
}

function destroyManagedRenderTargets(renderTargets: Record<string, ManagedRenderTarget>): void {
  for (const renderTarget of new Set(Object.values(renderTargets))) {
    renderTarget.framebuffer.destroy();
    renderTarget.texture.destroy();
    renderTarget.historyFramebuffer?.destroy();
    renderTarget.historyTexture?.destroy();
  }
}

function resizeManagedRenderTargets(
  device: Device,
  renderTargets: Record<string, ManagedRenderTarget>,
  size: [width: number, height: number],
  retire: (target: DeviceResource) => void
): void {
  for (const renderTarget of new Set(Object.values(renderTargets))) {
    const targetSize = getRenderTargetSize(size, renderTarget.spec.scale);
    if (
      renderTarget.texture.width === targetSize[0] &&
      renderTarget.texture.height === targetSize[1]
    ) {
      continue;
    }

    retire(renderTarget.framebuffer);
    retire(renderTarget.texture);
    if (renderTarget.historyFramebuffer) retire(renderTarget.historyFramebuffer);
    if (renderTarget.historyTexture) retire(renderTarget.historyTexture);
    const replacement = createManagedRenderTarget(
      device,
      renderTarget.name,
      renderTarget.spec,
      size
    );
    renderTarget.texture = replacement.texture;
    renderTarget.framebuffer = replacement.framebuffer;
    renderTarget.historyTexture = replacement.historyTexture;
    renderTarget.historyFramebuffer = replacement.historyFramebuffer;
    renderTarget.historyInitialized = false;
    renderTarget.writtenThisFrame = false;
  }
}

function createManagedRenderTarget(
  device: Device,
  name: string,
  spec: EffectResource,
  size: [number, number]
): ManagedRenderTarget {
  const targetSize = getRenderTargetSize(size, spec.scale);
  const {texture, framebuffer} = createTargetResources(device, name, spec, targetSize);
  let historyTexture: Texture | undefined;
  let historyFramebuffer: Framebuffer | undefined;
  if (spec.lifetime === 'history') {
    const historyResources = createTargetResources(device, `${name}-history`, spec, targetSize);
    historyTexture = historyResources.texture;
    historyFramebuffer = historyResources.framebuffer;
  }

  return {
    name,
    spec,
    texture,
    framebuffer,
    historyTexture,
    historyFramebuffer,
    historyInitialized: false,
    writtenThisFrame: false
  };
}

function createTargetResources(
  device: Device,
  name: string,
  spec: EffectResource,
  targetSize: [number, number]
): {texture: Texture; framebuffer: Framebuffer} {
  const texture = device.createTexture({
    id: `${name}-texture`,
    width: targetSize[0],
    height: targetSize[1],
    format: spec.format || device.preferredColorFormat,
    usage:
      Texture.SAMPLE |
      Texture.RENDER |
      Texture.COPY_SRC |
      Texture.COPY_DST |
      (spec.storage &&
      device.type === 'webgpu' &&
      device.getTextureFormatCapabilities(spec.format || device.preferredColorFormat).store
        ? Texture.STORAGE
        : 0),
    ...(spec.sampler ? {sampler: spec.sampler} : {})
  });
  const framebuffer = device.createFramebuffer({
    id: `${name}-framebuffer`,
    width: targetSize[0],
    height: targetSize[1],
    colorAttachments: [texture]
  });

  return {texture, framebuffer};
}

function getHistoryTexture(renderTarget: ManagedRenderTarget): Texture {
  if (!renderTarget.historyTexture) {
    throw new Error(`${renderTarget.name}: transient render target has no history texture`);
  }
  return renderTarget.historyTexture;
}

function getHistoryFramebuffer(renderTarget: ManagedRenderTarget): Framebuffer {
  if (!renderTarget.historyFramebuffer) {
    throw new Error(`${renderTarget.name}: transient render target has no history framebuffer`);
  }
  return renderTarget.historyFramebuffer;
}

function getRenderTargetSize(
  size: [width: number, height: number],
  scale: [number, number] = [1, 1]
): [width: number, height: number] {
  return [Math.max(1, Math.round(size[0] * scale[0])), Math.max(1, Math.round(size[1] * scale[1]))];
}

function getFramebufferTexture(framebuffer: Framebuffer): Texture {
  const texture = framebuffer.colorAttachments[0]?.texture;
  if (!texture) {
    throw new Error('FullscreenEffectExecutor: framebuffer is missing a color attachment texture');
  }
  return texture;
}

function getNextPreviousFramebuffer(
  swapFramebuffers: SwapFramebuffers,
  previousFramebuffer: Framebuffer | null
): Framebuffer {
  if (previousFramebuffer === swapFramebuffers.current) {
    return swapFramebuffers.next;
  }
  return swapFramebuffers.current;
}

function getSeedFramebuffer(
  swapFramebuffers: SwapFramebuffers,
  originalTexture: Texture
): Framebuffer {
  if (getFramebufferTexture(swapFramebuffers.current) === originalTexture) {
    return swapFramebuffers.next;
  }
  return swapFramebuffers.current;
}

/** @internal Computes the texture coordinate scale for differing source and output aspects. */
export function calculateTextureScale(
  sourceTexture: Pick<Texture, 'width' | 'height'>,
  outputTexture: Pick<Texture, 'width' | 'height'>
): [scaleX: number, scaleY: number] {
  const sourceAspect = sourceTexture.width / sourceTexture.height;
  const outputAspect = outputTexture.width / outputTexture.height;

  if (outputAspect > sourceAspect) {
    return [1, outputAspect / sourceAspect];
  }

  return [sourceAspect / outputAspect, 1];
}
