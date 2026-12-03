// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// biome-ignore format: preserve layout
// / <reference types="@webgpu/types" />

import {createOwnedTexture} from '../../api/adapter/resources/texture';
import {createOwnedFramebuffer} from '../../api/adapter/resources/framebuffer';
import {GPUClockCorrelator} from './helpers/gpu-clock-correlator';
import type {
  Bindings,
  ComputePipeline,
  ComputeShaderLayout,
  DeviceInfo,
  DeviceLimits,
  DeviceFeature,
  DeviceTextureFormatCapabilities,
  VertexFormat,
  CanvasContextProps,
  PresentationContextProps,
  PresentationContext,
  BufferProps,
  SamplerProps,
  ShaderProps,
  CreateTextureProps,
  Texture,
  ExternalTextureProps,
  CreateFramebufferProps,
  RenderPipelineProps,
  ComputePipelineProps,
  VertexArrayProps,
  TransformFeedback,
  TransformFeedbackProps,
  QuerySet,
  QuerySetProps,
  DeviceProps,
  DeviceLostInfo,
  CommandEncoderProps,
  CommandEncoder,
  PipelineLayoutProps,
  RenderPipeline,
  RenderBundleEncoderProps,
  ShaderLayout
} from '../../api/index';
import {Buffer, Device, DeviceFeatures, isHTMLInCanvasSupported} from '../../api/index';
import {WebGPUBuffer} from './resources/webgpu-buffer';
import {WebGPUTexture} from './resources/webgpu-texture';
import {WebGPUExternalTexture} from './resources/webgpu-external-texture';
import {WebGPUSampler, type WebGPUSamplerProps} from './resources/webgpu-sampler';
import {WebGPUShader} from './resources/webgpu-shader';
import {WebGPURenderPipeline} from './resources/webgpu-render-pipeline';
import {WebGPURenderBundleEncoder} from './resources/webgpu-render-bundle';
import {WebGPUFramebuffer} from './resources/webgpu-framebuffer';
import {WebGPUComputePipeline} from './resources/webgpu-compute-pipeline';
import {WebGPUVertexArray} from './resources/webgpu-vertex-array';

import {WebGPUCanvasContext} from './webgpu-canvas-context';
import {WebGPUPresentationContext} from './webgpu-presentation-context';
import {WebGPUCommandEncoder} from './resources/webgpu-command-encoder';
import {WebGPUCommandBuffer} from './resources/webgpu-command-buffer';
import {WebGPUQuerySet} from './resources/webgpu-query-set';
import {WebGPUPipelineLayout} from './resources/webgpu-pipeline-layout';
import {WebGPUFence} from './resources/webgpu-fence';
import {getWebGPUTextureFormatCapabilities} from './helpers/webgpu-texture-capabilities';

import {
  getShaderLayoutFromWGSL,
  type ScanWGSLInterfaceOptions
} from '../wgsl/get-shader-layout-wgsl';
import {generateMipmapsWebGPU} from './helpers/generate-mipmaps-webgpu';
import {getBindGroup} from './helpers/get-bind-group';
import {
  getCpuHotspotProfiler as getWebGPUCpuHotspotProfiler,
  getCpuHotspotSubmitReason as getWebGPUCpuHotspotSubmitReason,
  getTimestamp
} from './helpers/cpu-hotspot-profiler';

/** Live luma.gl wrappers, so attaching the same GPUDevice twice returns one wrapper. */
const devicesByHandle = new WeakMap<GPUDevice, WebGPUDevice>();

/** WebGPU Device implementation */
export class WebGPUDevice extends Device {
  /** Returns the live luma.gl device wrapping a GPUDevice, if any. */
  static getDeviceFromHandle(handle: GPUDevice): WebGPUDevice | null {
    return devicesByHandle.get(handle) || null;
  }

  /** The underlying WebGPU device */
  readonly handle: GPUDevice;
  /* The underlying WebGPU adapter, `null` when attached to an external GPUDevice */
  readonly adapter: GPUAdapter | null;
  /* The underlying WebGPU adapter's info */
  readonly adapterInfo: GPUAdapterInfo;

  /** type of this device */
  readonly type = 'webgpu';

  preferredColorFormat: 'rgba8unorm' | 'bgra8unorm' | 'rgba16float';
  readonly preferredDepthFormat = 'depth24plus';

  readonly features: DeviceFeatures;
  override readonly wgslLanguageFeatures: ReadonlySet<string>;
  readonly info: DeviceInfo;
  readonly limits: DeviceLimits;

  readonly lost: Promise<DeviceLostInfo>;

  override canvasContext: WebGPUCanvasContext | null = null;

  private _isLost: boolean = false;
  private isDestroyed: boolean = false;
  private _defaultSampler: WebGPUSampler | null = null;
  private _onUncapturedError = (event: Event): void => {
    event.preventDefault();
    // TODO is this the right way to make sure the error is an Error instance?
    const errorMessage =
      event instanceof GPUUncapturedErrorEvent ? event.error.message : 'Unknown WebGPU error';
    this.reportError(new Error(errorMessage), this)();
    this.debug();
  };
  commandEncoder: WebGPUCommandEncoder;

  override get [Symbol.toStringTag](): string {
    return 'WebGPUDevice';
  }

  override toString(): string {
    return `WebGPUDevice(${this.id})`;
  }

  constructor(
    props: DeviceProps,
    device: GPUDevice,
    adapter: GPUAdapter | null,
    adapterInfo: GPUAdapterInfo,
    ownsHandle: boolean = true
  ) {
    super({...props, ownsHandle: props.ownsHandle ?? ownsHandle, id: props.id || 'webgpu-device'});
    const canvasContextProps = Device._getCanvasContextProps(props);
    this.preferredColorFormat =
      canvasContextProps?.colorFormat ??
      (navigator.gpu.getPreferredCanvasFormat() as 'rgba8unorm' | 'bgra8unorm');
    this.handle = device;
    this.adapter = adapter;
    this.adapterInfo = adapterInfo;
    const webgpu = navigator.gpu as GPU & {wgslLanguageFeatures?: Iterable<string>};
    this.wgslLanguageFeatures = new Set(webgpu.wgslLanguageFeatures ?? []);

    this.info = this._getInfo();
    this.features = this._getFeatures();
    this.limits = getWebGPUDeviceLimits(this.handle.limits);

    devicesByHandle.set(device, this);

    // Listen for uncaptured WebGPU errors
    device.addEventListener('uncapturederror', this._onUncapturedError);

    // "Context" loss handling
    this.lost = this.handle.lost.then(lostInfo => {
      this._isLost = true;
      // A lost GPUDevice cannot be attached again, so stop returning this wrapper for it
      if (devicesByHandle.get(device) === this) {
        devicesByHandle.delete(device);
      }
      return {
        reason: lostInfo.reason === 'destroyed' ? 'destroyed' : 'unknown',
        message: lostInfo.message
      };
    });

    this.commandEncoder = this.createCommandEncoder({});
  }

  /** @internal Returns normalized canvas props before a device wrapper exists. */
  static getCanvasContextProps(props: DeviceProps): CanvasContextProps | undefined {
    return Device._getCanvasContextProps(props);
  }

  /** @internal Initializes the default canvas as a separately diagnosable stage. */
  initializeCanvasContext(props: CanvasContextProps): void {
    this.canvasContext = new WebGPUCanvasContext(this, this.adapter, props);
    this.preferredColorFormat = this.canvasContext.colorFormat || this.preferredColorFormat;
  }

  // TODO
  // Load the glslang module now so that it is available synchronously when compiling shaders
  // const {glsl = true} = props;
  // this.glslang = glsl && await loadGlslangModule();

  destroy(): void {
    if (this.isDestroyed) {
      return;
    }
    this.isDestroyed = true;
    this._isLost = true;
    this.commandEncoder?.destroy();
    this._defaultSampler?.destroy();
    this._defaultSampler = null;
    // Unconfigures the canvas and releases its attachments, which an attached GPUDevice would keep alive
    this.canvasContext?.destroy();
    this.canvasContext = null;
    if (devicesByHandle.get(this.handle) === this) {
      devicesByHandle.delete(this.handle);
    }
    if (this.ownsHandle) {
      this.handle.destroy();
    } else {
      this.handle.removeEventListener('uncapturederror', this._onUncapturedError);
    }
  }

  /** Waits for the queue or device loss, whichever settles first. */
  protected override async waitForSubmittedWork(): Promise<void> {
    try {
      await Promise.race([this.handle.queue.onSubmittedWorkDone(), this.lost]);
    } catch (error) {
      if (!this.shouldIgnoreDroppedInstanceError(error)) {
        throw error;
      }
    }
  }

  get isLost(): boolean {
    return this._isLost;
  }

  getShaderLayout(source: string, options?: ScanWGSLInterfaceOptions) {
    return getShaderLayoutFromWGSL(source, options);
  }

  override isVertexFormatSupported(format: VertexFormat): boolean {
    const info = this.getVertexFormatInfo(format);
    return !info.webglOnly;
  }

  createBuffer(props: BufferProps | ArrayBuffer | ArrayBufferView): WebGPUBuffer {
    const newProps = this._normalizeBufferProps(props);
    return new WebGPUBuffer(this, newProps);
  }

  createTexture(props: CreateTextureProps): WebGPUTexture {
    return createOwnedTexture(props, resolved => new WebGPUTexture(this, resolved));
  }

  createExternalTexture(props: ExternalTextureProps): WebGPUExternalTexture {
    return new WebGPUExternalTexture(this, props);
  }

  createShader(props: ShaderProps): WebGPUShader {
    return new WebGPUShader(this, props);
  }

  createSampler(props: SamplerProps): WebGPUSampler {
    return new WebGPUSampler(this, props as WebGPUSamplerProps);
  }

  getDefaultSampler(): WebGPUSampler {
    this._defaultSampler ||= new WebGPUSampler(this, {
      id: `${this.id}-default-sampler`
    });
    return this._defaultSampler;
  }

  createRenderPipeline(props: RenderPipelineProps): WebGPURenderPipeline {
    return new WebGPURenderPipeline(this, props);
  }

  override async createRenderPipelineAsync(
    props: RenderPipelineProps
  ): Promise<WebGPURenderPipeline> {
    return await WebGPURenderPipeline.createAsync(this, props);
  }

  createFramebuffer(props: CreateFramebufferProps): WebGPUFramebuffer {
    return createOwnedFramebuffer(props, resolved => new WebGPUFramebuffer(this, resolved));
  }

  createComputePipeline(props: ComputePipelineProps): WebGPUComputePipeline {
    return new WebGPUComputePipeline(this, props);
  }

  override async createComputePipelineAsync(
    props: ComputePipelineProps
  ): Promise<WebGPUComputePipeline> {
    return await WebGPUComputePipeline.createAsync(this, props);
  }

  /** Creates an encoder for reusable WebGPU draw commands. */
  createRenderBundleEncoder(props: RenderBundleEncoderProps = {}): WebGPURenderBundleEncoder {
    return new WebGPURenderBundleEncoder(this, props);
  }

  createVertexArray(props: VertexArrayProps): WebGPUVertexArray {
    return new WebGPUVertexArray(this, props);
  }

  override createCommandEncoder(props?: CommandEncoderProps): WebGPUCommandEncoder {
    return new WebGPUCommandEncoder(this, props);
  }

  override writeBufferViaCommandEncoder(
    commandEncoder: CommandEncoder,
    destinationBuffer: Buffer,
    data: ArrayBufferLike | ArrayBufferView | SharedArrayBuffer,
    byteOffset: number = 0
  ): void {
    const webgpuCommandEncoder = commandEncoder as WebGPUCommandEncoder;
    const uploadData = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    // WebGPU cannot encode CPU writes directly on a command encoder. Record the
    // upload as a staging-buffer copy so it stays ordered with the draw/dispatch
    // commands that will consume the destination buffer.
    const uploadBuffer = this.createBuffer({
      usage: Buffer.COPY_SRC,
      data: uploadData
    });

    webgpuCommandEncoder.trackTransientUploadBuffer(uploadBuffer);
    webgpuCommandEncoder.copyBufferToBuffer({
      sourceBuffer: uploadBuffer,
      destinationBuffer,
      destinationOffset: byteOffset,
      size: uploadData.byteLength
    });
  }

  // WebGPU specifics

  createTransformFeedback(props: TransformFeedbackProps): TransformFeedback {
    throw new Error('Transform feedback not supported in WebGPU');
  }

  override createQuerySet(props: QuerySetProps): QuerySet {
    return new WebGPUQuerySet(this, props);
  }

  override createFence(): WebGPUFence {
    return new WebGPUFence(this);
  }

  createCanvasContext(props: CanvasContextProps): WebGPUCanvasContext {
    return new WebGPUCanvasContext(this, this.adapter, props);
  }

  createPresentationContext(props?: PresentationContextProps): PresentationContext {
    return new WebGPUPresentationContext(this, props);
  }

  createPipelineLayout(props: PipelineLayoutProps): WebGPUPipelineLayout {
    return new WebGPUPipelineLayout(this, props);
  }

  override generateMipmapsWebGPU(texture: Texture): void {
    generateMipmapsWebGPU(this, texture);
  }

  override _createBindGroupLayoutWebGPU(
    pipeline: RenderPipeline | ComputePipeline,
    group: number
  ): GPUBindGroupLayout {
    return (pipeline as WebGPURenderPipeline | WebGPUComputePipeline).handle.getBindGroupLayout(
      group
    );
  }

  override _createBindGroupWebGPU(
    bindGroupLayout: unknown,
    shaderLayout: ShaderLayout | ComputeShaderLayout,
    bindings: Bindings,
    group: number,
    label?: string
  ): GPUBindGroup | null {
    if (Object.keys(bindings).length === 0) {
      return this.handle.createBindGroup({
        label,
        layout: bindGroupLayout as GPUBindGroupLayout,
        entries: []
      });
    }

    return getBindGroup(
      this,
      bindGroupLayout as GPUBindGroupLayout,
      shaderLayout,
      bindings,
      group,
      label
    );
  }

  readonly clockCorrelator = new GPUClockCorrelator();

  submit(commandBuffer?: WebGPUCommandBuffer): void {
    this.submitCommandBuffer(commandBuffer, false);
  }

  /** @internal Submits an explicit buffer and waits for queue validation. */
  async submitChecked(commandBuffer: WebGPUCommandBuffer): Promise<void> {
    let validation: Promise<GPUError | null>;
    this.handle.pushErrorScope('validation');
    try {
      this.submitCommandBuffer(commandBuffer, true);
    } finally {
      validation = this.handle.popErrorScope();
      // Preserve a synchronous submission exception if popping the scope also rejects.
      void validation.catch(() => {});
    }
    const error = await validation;
    if (error) throw error;
  }

  /** Submits the command buffer and manages profiling and temporary resource lifetimes. */
  private submitCommandBuffer(
    commandBuffer: WebGPUCommandBuffer | undefined,
    checked: boolean
  ): void {
    let submittedCommandEncoder: WebGPUCommandEncoder | null = null;
    if (!commandBuffer) {
      ({submittedCommandEncoder, commandBuffer} = this._finalizeDefaultCommandEncoderForSubmit());
    }

    const profiler = getWebGPUCpuHotspotProfiler(this);
    const startTime = profiler ? getTimestamp() : 0;
    const submitReason = getWebGPUCpuHotspotSubmitReason(this);
    const transientUploadBuffers = commandBuffer.transientUploadBuffers;
    let didSubmit = false;
    try {
      if (!checked) this.pushErrorScope('validation');
      const queueSubmitStartTime = profiler ? getTimestamp() : 0;
      const submissionTime = commandBuffer.timestampSnapshots.length ? performance.now() : 0;
      this.handle.queue.submit([commandBuffer.handle]);
      if (commandBuffer.timestampSnapshots.length) {
        const completion = this.handle.queue.onSubmittedWorkDone().then(() => performance.now());
        for (const snapshot of commandBuffer.timestampSnapshots)
          snapshot.submit(submissionTime, completion);
        commandBuffer.timestampSnapshots = [];
      }
      didSubmit = true;
      if (profiler) {
        profiler.queueSubmitCount = (profiler.queueSubmitCount || 0) + 1;
        profiler.queueSubmitTimeMs =
          (profiler.queueSubmitTimeMs || 0) + (getTimestamp() - queueSubmitStartTime);
      }
      if (!checked) {
        this.popErrorScope((error: GPUError) => {
          this.reportError(new Error(`${this} command submission: ${error.message}`), this)();
          this.debug();
        });
      }

      if (submittedCommandEncoder) {
        const submitResolveKickoffStartTime = profiler ? getTimestamp() : 0;
        scheduleMicrotask(() => {
          submittedCommandEncoder
            .resolveTimeProfilingQuerySet()
            .then(() => {
              this.commandEncoder._gpuTimeMs = submittedCommandEncoder._gpuTimeMs;
            })
            .catch(() => {});
        });
        if (profiler) {
          profiler.submitResolveKickoffCount = (profiler.submitResolveKickoffCount || 0) + 1;
          profiler.submitResolveKickoffTimeMs =
            (profiler.submitResolveKickoffTimeMs || 0) +
            (getTimestamp() - submitResolveKickoffStartTime);
        }
      }
    } finally {
      if (transientUploadBuffers.length) {
        if (didSubmit) {
          // The GPU may still be reading from the staging buffers after
          // queue.submit() returns, so defer destruction until the submitted
          // work has fully completed.
          this.handle.queue
            .onSubmittedWorkDone()
            .then(() => {
              for (const uploadBuffer of transientUploadBuffers) {
                uploadBuffer.destroy();
              }
            })
            .catch(() => {
              for (const uploadBuffer of transientUploadBuffers) {
                uploadBuffer.destroy();
              }
            });
        } else {
          for (const uploadBuffer of transientUploadBuffers) {
            uploadBuffer.destroy();
          }
        }
      }
      if (profiler) {
        profiler.submitCount = (profiler.submitCount || 0) + 1;
        profiler.submitTimeMs = (profiler.submitTimeMs || 0) + (getTimestamp() - startTime);
        const reasonCountKey =
          submitReason === 'query-readback' ? 'queryReadbackSubmitCount' : 'defaultSubmitCount';
        const reasonTimeKey =
          submitReason === 'query-readback' ? 'queryReadbackSubmitTimeMs' : 'defaultSubmitTimeMs';
        profiler[reasonCountKey] = (profiler[reasonCountKey] || 0) + 1;
        profiler[reasonTimeKey] = (profiler[reasonTimeKey] || 0) + (getTimestamp() - startTime);
      }
      const commandBufferDestroyStartTime = profiler ? getTimestamp() : 0;
      commandBuffer.destroy();
      if (profiler) {
        profiler.commandBufferDestroyCount = (profiler.commandBufferDestroyCount || 0) + 1;
        profiler.commandBufferDestroyTimeMs =
          (profiler.commandBufferDestroyTimeMs || 0) +
          (getTimestamp() - commandBufferDestroyStartTime);
      }
    }
  }

  private _finalizeDefaultCommandEncoderForSubmit(): {
    submittedCommandEncoder: WebGPUCommandEncoder;
    commandBuffer: WebGPUCommandBuffer;
  } {
    const submittedCommandEncoder = this.commandEncoder;
    const commandBuffer = submittedCommandEncoder.finish();
    this.commandEncoder.destroy();
    this.commandEncoder = this.createCommandEncoder({
      id: submittedCommandEncoder.props.id,
      timeProfilingQuerySet: submittedCommandEncoder.getTimeProfilingQuerySet()
    });

    return {submittedCommandEncoder, commandBuffer};
  }

  // WebGPU specific

  pushErrorScope(scope: 'validation' | 'out-of-memory'): void {
    if (!this.props.debug) {
      return;
    }
    const profiler = getWebGPUCpuHotspotProfiler(this);
    const startTime = profiler ? getTimestamp() : 0;
    this.handle.pushErrorScope(scope);
    if (profiler) {
      profiler.errorScopePushCount = (profiler.errorScopePushCount || 0) + 1;
      profiler.errorScopeTimeMs = (profiler.errorScopeTimeMs || 0) + (getTimestamp() - startTime);
    }
  }

  popErrorScope(handler: (error: GPUError) => void): Promise<void> {
    if (!this.props.debug) {
      return Promise.resolve();
    }
    const profiler = getWebGPUCpuHotspotProfiler(this);
    const startTime = profiler ? getTimestamp() : 0;
    const errorScopePromise = this.handle
      .popErrorScope()
      .then((error: GPUError | null) => {
        if (error) {
          handler(error);
        }
      })
      .catch((error: unknown) => {
        if (this.shouldIgnoreDroppedInstanceError(error, 'popErrorScope')) {
          return;
        }

        const errorMessage = error instanceof Error ? error.message : String(error);
        this.reportError(new Error(`${this} popErrorScope failed: ${errorMessage}`), this)();
        this.debug();
      });
    if (profiler) {
      profiler.errorScopePopCount = (profiler.errorScopePopCount || 0) + 1;
      profiler.errorScopeTimeMs = (profiler.errorScopeTimeMs || 0) + (getTimestamp() - startTime);
    }
    return errorScopePromise;
  }

  // PRIVATE METHODS

  protected _getInfo(): DeviceInfo {
    const [driver, driverVersion] = ((this.adapterInfo as any).driver || '').split(' Version ');

    // See https://developer.chrome.com/blog/new-in-webgpu-120#adapter_information_updates
    const vendor = this.adapterInfo.vendor || this.adapter?.__brand || 'unknown';
    const renderer = driver || '';
    const version = driverVersion || '';
    const fallback = Boolean(
      (this.adapterInfo as any).isFallbackAdapter ??
        (this.adapter as any)?.isFallbackAdapter ??
        false
    );
    const softwareRenderer = /SwiftShader/i.test(
      `${vendor} ${renderer} ${this.adapterInfo.architecture || ''}`
    );

    const gpuArchitecture = this.adapterInfo.architecture || 'unknown';
    const gpu =
      identifyGPUVendor(vendor, renderer) ??
      (softwareRenderer || fallback ? 'software' : 'unknown');
    const gpuBackend = (this.adapterInfo as any).backend || 'unknown';
    const gpuType =
      ((this.adapterInfo as any).type || '').split(' ')[0].toLowerCase() ||
      (softwareRenderer || fallback ? 'cpu' : 'unknown');

    return {
      type: 'webgpu',
      vendor,
      renderer,
      version,
      gpu,
      gpuType,
      gpuBackend,
      gpuArchitecture,
      fallback,
      featureLevel: getWebGPUDeviceFeatureLevel(this.props.featureLevel),
      subgroupMinSize: getOptionalAdapterNumber(this.adapterInfo, 'subgroupMinSize'),
      subgroupMaxSize: getOptionalAdapterNumber(this.adapterInfo, 'subgroupMaxSize'),
      shadingLanguage: 'wgsl',
      shadingLanguageVersion: 100
    };
  }

  shouldIgnoreDroppedInstanceError(error: unknown, operation?: string): boolean {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return (
      errorMessage.includes('Instance dropped') &&
      (!operation || errorMessage.includes(operation)) &&
      (this._isLost ||
        this.info.gpu === 'software' ||
        this.info.gpuType === 'cpu' ||
        Boolean(this.info.fallback))
    );
  }

  protected _getFeatures(): DeviceFeatures {
    // Initialize with actual WebGPU Features (note that unknown features may not be in DeviceFeature type)
    const features = new Set<DeviceFeature>(this.handle.features as Set<DeviceFeature>);
    // Fixups for pre-standard names: https://github.com/webgpu-native/webgpu-headers/issues/133
    // @ts-expect-error Chrome Canary v99
    if (features.has('depth-clamping')) {
      // @ts-expect-error Chrome Canary v99
      features.delete('depth-clamping');
      features.add('depth-clip-control');
    }

    // Some subsets of WebGPU extensions correspond to WebGL extensions
    if (features.has('texture-compression-bc')) {
      features.add('texture-compression-bc5-webgl');
    }

    if (this.handle.features.has('chromium-experimental-norm16-texture-formats')) {
      features.add('norm16-renderable-webgl');
    }

    if (this.handle.features.has('chromium-experimental-snorm16-texture-formats')) {
      features.add('snorm16-renderable-webgl');
    }

    const WEBGPU_ALWAYS_FEATURES: DeviceFeature[] = [
      // WebGPU provides zero-to-one clip depth and polygon depth-bias clamping in core.
      'clip-control-webgl',
      'polygon-offset-clamp-webgl',
      'compilation-status-async-webgl',
      'float32-renderable-webgl',
      'float16-renderable-webgl',
      'float16-filterable-webgl',
      'norm16-renderable-webgl',
      'texture-filterable-anisotropic-webgl',
      'shader-noperspective-interpolation-webgl'
    ];

    for (const feature of WEBGPU_ALWAYS_FEATURES) {
      features.add(feature);
    }

    if (
      isHTMLInCanvasSupported() &&
      typeof (
        this.handle.queue as GPUQueue & {
          copyElementImageToTexture?: unknown;
        }
      ).copyElementImageToTexture === 'function'
    ) {
      features.add('html-in-canvas');
    }

    return new DeviceFeatures(Array.from(features), this.props._disabledFeatures);
  }

  override _getDeviceSpecificTextureFormatCapabilities(
    capabilities: DeviceTextureFormatCapabilities
  ): DeviceTextureFormatCapabilities {
    return getWebGPUTextureFormatCapabilities(
      capabilities.format,
      this.features,
      getWebGPUDeviceFeatureLevel(this.props.featureLevel)
    );
  }
}

function getOptionalAdapterNumber(
  adapterInfo: GPUAdapterInfo,
  property: string
): number | undefined {
  const value = (adapterInfo as unknown as Record<string, unknown>)[property];
  return typeof value === 'number' ? value : undefined;
}

function getWebGPUDeviceLimits(limits: GPUSupportedLimits): DeviceLimits {
  const stageSpecificLimits: Partial<Record<keyof DeviceLimits, number>> = {
    maxStorageBuffersInVertexStage:
      limits.maxStorageBuffersInVertexStage ?? limits.maxStorageBuffersPerShaderStage,
    maxStorageBuffersInFragmentStage:
      limits.maxStorageBuffersInFragmentStage ?? limits.maxStorageBuffersPerShaderStage,
    maxStorageTexturesInVertexStage:
      limits.maxStorageTexturesInVertexStage ?? limits.maxStorageTexturesPerShaderStage,
    maxStorageTexturesInFragmentStage:
      limits.maxStorageTexturesInFragmentStage ?? limits.maxStorageTexturesPerShaderStage
  };

  return new Proxy(limits, {
    get(target, property) {
      return typeof property === 'string' && property in stageSpecificLimits
        ? stageSpecificLimits[property as keyof DeviceLimits]
        : Reflect.get(target, property, target);
    }
  }) as DeviceLimits;
}

function getWebGPUDeviceFeatureLevel(
  featureLevel: DeviceProps['featureLevel']
): NonNullable<DeviceInfo['featureLevel']> {
  if (featureLevel === 'compatibility-max') {
    return 'compatibility';
  }
  return featureLevel === 'best-available' ? 'core' : featureLevel || 'core';
}

function identifyGPUVendor(
  vendor: string,
  renderer: string
): 'nvidia' | 'intel' | 'apple' | 'amd' | null {
  if (/NVIDIA/i.exec(vendor) || /NVIDIA/i.exec(renderer)) {
    return 'nvidia';
  }
  if (/INTEL/i.exec(vendor) || /INTEL/i.exec(renderer)) {
    return 'intel';
  }
  if (/Apple/i.exec(vendor) || /Apple/i.exec(renderer)) {
    return 'apple';
  }
  if (
    /AMD/i.exec(vendor) ||
    /AMD/i.exec(renderer) ||
    /ATI/i.exec(vendor) ||
    /ATI/i.exec(renderer)
  ) {
    return 'amd';
  }
  return null;
}

function scheduleMicrotask(callback: () => void): void {
  if (globalThis.queueMicrotask) {
    globalThis.queueMicrotask(callback);
    return;
  }
  Promise.resolve()
    .then(callback)
    .catch(() => {});
}
