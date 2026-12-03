// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {createOwnedTexture} from '../../api/adapter/resources/texture';
import {createOwnedFramebuffer} from '../../api/adapter/resources/framebuffer';
import type {TypedArray} from '@math.gl/core/types';
import type {
  DeviceProps,
  DeviceInfo,
  DeviceTextureFormatCapabilities,
  CanvasContextProps,
  PresentationContextProps,
  PresentationContext,
  Buffer,
  Texture,
  Framebuffer,
  VertexArray,
  VertexArrayProps,
  BufferProps,
  ShaderProps,
  // Sampler,
  SamplerProps,
  CreateTextureProps,
  ExternalTextureProps,
  CreateFramebufferProps,
  // RenderPipeline,
  RenderPipelineProps,
  SharedRenderPipeline,
  ComputePipeline,
  ComputePipelineProps,
  RenderBundleEncoderProps,
  CommandEncoder,
  CommandEncoderProps,
  TransformFeedbackProps,
  QuerySetProps,
  DeviceResource,
  VertexFormat,
  DeviceLostInfo
} from '../../api/index';
import {Device, CanvasContext, log} from '../../api/index';
import type {GLExtensions} from '../../webgl-constants/index';
import {WebGLStateTracker} from '../context/state-tracker/webgl-state-tracker';
import {createBrowserContext} from '../context/helpers/create-browser-context';
import {getWebGLContextData} from '../context/helpers/webgl-context-data';
import {getDeviceInfo} from './device-helpers/webgl-device-info';
import {WebGLDeviceFeatures} from './device-helpers/webgl-device-features';
import {WebGLDeviceLimits} from './device-helpers/webgl-device-limits';
import {WebGLCanvasContext} from './webgl-canvas-context';
import {WebGLPresentationContext} from './webgl-presentation-context';
import type {Spector} from '../../webgl-debug/spector-types';
import {
  initializeRegisteredSpectorJS,
  makeRegisteredDebugContext
} from '../context/helpers/debug-hooks';
import {getTextureFormatCapabilitiesWebGL} from './converters/webgl-texture-table';
import {uid} from '../utils/uid';

import {WEBGLBuffer} from './resources/webgl-buffer';
import {WEBGLShader} from './resources/webgl-shader';
import {WEBGLSampler} from './resources/webgl-sampler';
import {WEBGLTexture} from './resources/webgl-texture';
import {WEBGLFramebuffer} from './resources/webgl-framebuffer';
import {WEBGLRenderPipeline} from './resources/webgl-render-pipeline';
import {WEBGLSharedRenderPipeline} from './resources/webgl-shared-render-pipeline';
import {WEBGLCommandEncoder} from './resources/webgl-command-encoder';
import {WEBGLCommandBuffer} from './resources/webgl-command-buffer';
import {WEBGLVertexArray} from './resources/webgl-vertex-array';
import {WEBGLTransformFeedback} from './resources/webgl-transform-feedback';
import {WEBGLQuerySet} from './resources/webgl-query-set';
import {WEBGLFence} from './resources/webgl-fence';

import {readPixelsToArray, readPixelsToBuffer} from './helpers/webgl-texture-utils';
import {
  setGLParameters,
  getGLParameters,
  resetGLParameters
} from '../context/parameters/unified-parameter-api';
import {withGLParameters} from '../context/state-tracker/with-parameters';
import {getWebGLExtension} from '../context/helpers/webgl-extensions';
import {createGLKeyByValue, type GLKeyByValue} from '../../webgl-constants/webgl-constant-utils';

/** WebGPU style Device API for a WebGL context */
export class WebGLDevice extends Device {
  static getDeviceFromContext(gl: WebGL2RenderingContext | null): WebGLDevice | null {
    if (!gl) {
      return null;
    }
    // @ts-expect-error Ingore WebGL2RenderingContext type
    return gl.luma?.device ?? null;
  }
  // Public `Device` API

  /** type of this device */
  readonly type = 'webgl';

  // Use the ! assertion to handle the case where _reuseDevices causes the constructor to return early
  /** The underlying WebGL context */
  readonly handle!: WebGL2RenderingContext;
  features!: WebGLDeviceFeatures;
  limits!: WebGLDeviceLimits;
  readonly info!: DeviceInfo;
  readonly canvasContext!: WebGLCanvasContext;

  readonly preferredColorFormat = 'rgba8unorm';
  readonly preferredDepthFormat = 'depth24plus';

  commandEncoder!: WEBGLCommandEncoder;

  readonly lost: Promise<DeviceLostInfo>;

  private _resolveContextLost?: (value: DeviceLostInfo) => void;
  private _lossWasRequested = false;
  private _isLost: boolean = false;

  /** WebGL2 context. */
  readonly gl!: WebGL2RenderingContext;

  private _glKeyByValue: GLKeyByValue | null = null;

  /** Store constants */
  // @ts-ignore TODO fix

  /** State used by luma.gl classes - TODO - not used? */
  readonly extensions!: GLExtensions;
  _polyfilled: boolean = false;

  /** Instance of Spector.js (if initialized) */
  spectorJS!: Spector | null;

  //
  // Public API
  //

  override get [Symbol.toStringTag](): string {
    return 'WebGLDevice';
  }

  override toString(): string {
    return `${this[Symbol.toStringTag]}(${this.id})`;
  }

  override isVertexFormatSupported(format: VertexFormat): boolean {
    switch (format) {
      case 'unorm8x4-bgra':
        return false;
      default:
        return true;
    }
  }

  private readonly contextEvents = new AbortController();

  constructor(props: DeviceProps) {
    super({...props, id: props.id || uid('webgl-device')});

    const canvasContextProps = Device._getCanvasContextProps(props)!;

    // WebGL requires a canvas to be created before creating the context
    if (!canvasContextProps) {
      throw new Error('WebGLDevice requires props.createCanvasContext to be set');
    }

    // Check if the WebGL context is already associated with a device
    // Note that this can be avoided in webgl2adapter.create() if
    // DeviceProps._reuseDevices is set.
    // @ts-expect-error device is attached to context
    const existingContext = canvasContextProps.canvas?.gl ?? null;
    let device: WebGLDevice | null = WebGLDevice.getDeviceFromContext(existingContext);
    if (device) {
      throw new Error(`WebGL context already attached to device ${device.id}`);
    }

    // Create and instrument context
    this.canvasContext = new WebGLCanvasContext(this, canvasContextProps);

    this.lost = new Promise<DeviceLostInfo>(resolve => {
      this._resolveContextLost = resolve;
    });

    const webglContextAttributes: WebGLContextAttributes = {...props.webgl};
    // Copy props from CanvasContextProps
    if (canvasContextProps.alphaMode === 'premultiplied') {
      webglContextAttributes.premultipliedAlpha = true;
    }
    if (props.powerPreference !== undefined) {
      webglContextAttributes.powerPreference = props.powerPreference;
    }
    if (props.failIfMajorPerformanceCaveat !== undefined) {
      webglContextAttributes.failIfMajorPerformanceCaveat = props.failIfMajorPerformanceCaveat;
    }

    // Check if we should attach to an externally created context or create a new context
    const externalGLContext = this.props._handle as WebGL2RenderingContext | null;

    const gl =
      externalGLContext ||
      createBrowserContext(
        this.canvasContext.canvas,
        {
          signal: this.contextEvents.signal,
          onContextLost: (_event: Event) =>
            this._resolveContextLost?.({
              reason: this._lossWasRequested ? 'destroyed' : 'unknown',
              message: this._lossWasRequested
                ? 'Application triggered context loss'
                : 'Entered sleep mode, or too many apps or browser tabs are using the GPU.'
            }),
          onContextRestored: (_event: Event) => {
            // biome-ignore lint/suspicious/noConsole: debug-only context restore notification.
            console.log('WebGL context restored');
          }
        },
        webglContextAttributes
      );

    if (!gl) {
      throw new Error('WebGL context creation failed');
    }

    // Note that the browser will only create one WebGL context per canvas.
    // This means that a newly created gl context may already have a device attached to it.
    device = WebGLDevice.getDeviceFromContext(gl);
    if (device) {
      this.canvasContext.destroy();
      this.contextEvents.abort();
      if (props._reuseDevices) {
        device._reused = true;
        return device;
      }
      throw new Error(`WebGL context already attached to device ${device.id}`);
    }

    this.handle = gl;
    this.gl = gl;

    // Add spector debug instrumentation to context
    // We need to trust spector integration to decide if spector should be initialized
    // We also run spector instrumentation first, otherwise spector can clobber luma instrumentation.
    this.spectorJS = initializeRegisteredSpectorJS({...this.props, gl: this.handle});

    // Instrument context
    const contextData = getWebGLContextData(this.handle);
    contextData.device = this; // Update GL context: Link webgl context back to device

    if (!contextData.extensions) {
      contextData.extensions = {};
    }
    this.extensions = contextData.extensions;

    // initialize luma Device fields
    this.info = getDeviceInfo(this.gl, this.extensions);
    this.limits = new WebGLDeviceLimits(this.gl);
    this.features = new WebGLDeviceFeatures(this.gl, this.extensions, this.props._disabledFeatures);
    if (this.props._initializeFeatures) {
      this.features.initializeFeatures();
    }

    // Install context state tracking
    const glState =
      WebGLStateTracker.get(this.gl) ||
      new WebGLStateTracker(this.gl, {
        log: (...args: any[]) => log.log(1, ...args)()
      });
    glState.trackState(this.gl, {
      copyState: Boolean(externalGLContext || canvasContextProps.canvas)
    });

    // props.debug - instrument the WebGL context with Khronos debug tools
    // props.debugWebGL - activate WebGL context tracing, force log level to at least 1
    if (props.debug || props.debugWebGL) {
      this.gl = makeRegisteredDebugContext(this.gl, {
        debugWebGL: true,
        traceWebGL: props.debugWebGL
      });
      log.warn('WebGL debug mode activated. Performance reduced.')();
    }
    if (props.debugWebGL) {
      log.level = Math.max(log.level, 1);
    }

    this.commandEncoder = new WEBGLCommandEncoder(this, {id: `${this}-command-encoder`});
    this.canvasContext._startObservers();
  }

  override get ownsHandle(): boolean {
    return (
      this.props.ownsHandle ?? (!this.props._handle && !this.props._reuseDevices && !this._reused)
    );
  }

  /** Detaches an exclusive wrapper and releases its owned WebGL context when supported. */
  destroy(): void {
    // Legacy callers may independently finalize the same reused wrapper. An explicit
    // ownership setting leaves teardown to the caller that manages its lifetime.
    if (
      this.contextEvents.signal.aborted ||
      (this.props.ownsHandle === undefined && (this.props._reuseDevices || this._reused))
    ) {
      return;
    }
    this.contextEvents.abort();
    this.commandEncoder?.destroy();
    this.canvasContext.destroy();
    getWebGLContextData(this.handle).device = null;
    if (this.ownsHandle) {
      this.loseDevice();
    }
    this._isLost = true;
  }

  /** Waits for a fence after flushing queued commands to the GPU. */
  protected override async waitForSubmittedWork(): Promise<void> {
    const fence = this.createFence();
    try {
      this.gl.flush();
      await fence.signaled;
    } finally {
      fence.destroy();
    }
  }

  get isLost(): boolean {
    return this._isLost || this.gl.isContextLost();
  }

  // IMPLEMENTATION OF ABSTRACT DEVICE

  createCanvasContext(props?: CanvasContextProps): CanvasContext {
    throw new Error('WebGL only supports a single canvas');
  }

  createPresentationContext(props?: PresentationContextProps): PresentationContext {
    return new WebGLPresentationContext(this, props || {});
  }

  createBuffer(props: BufferProps | ArrayBuffer | ArrayBufferView): WEBGLBuffer {
    this._assertContext();
    const newProps = this._normalizeBufferProps(props);
    return new WEBGLBuffer(this, newProps);
  }

  createTexture(props: CreateTextureProps): WEBGLTexture {
    this._assertContext();
    return createOwnedTexture(props, resolved => new WEBGLTexture(this, resolved));
  }

  createExternalTexture(_props: ExternalTextureProps): never {
    throw new Error('ExternalTexture is not available on WebGL');
  }

  createSampler(props: SamplerProps): WEBGLSampler {
    this._assertContext();
    return new WEBGLSampler(this, props);
  }

  createShader(props: ShaderProps): WEBGLShader {
    this._assertContext();
    return new WEBGLShader(this, props);
  }

  private _assertContext(): void {
    // Reject allocation before resource constructors register an unusable resource.
    if (this.contextEvents.signal.aborted || this.gl.isContextLost()) {
      throw new Error('WebGL context is lost');
    }
  }

  createFramebuffer(props: CreateFramebufferProps): WEBGLFramebuffer {
    return createOwnedFramebuffer(props, resolved => new WEBGLFramebuffer(this, resolved));
  }

  createVertexArray(props: VertexArrayProps): VertexArray {
    return new WEBGLVertexArray(this, props);
  }

  createTransformFeedback(props: TransformFeedbackProps): WEBGLTransformFeedback {
    return new WEBGLTransformFeedback(this, props);
  }

  createQuerySet(props: QuerySetProps): WEBGLQuerySet {
    return new WEBGLQuerySet(this, props);
  }

  override createFence(): WEBGLFence {
    return new WEBGLFence(this);
  }

  createRenderPipeline(props: RenderPipelineProps): WEBGLRenderPipeline {
    return new WEBGLRenderPipeline(this, props);
  }

  override _createSharedRenderPipelineWebGL(props: RenderPipelineProps): SharedRenderPipeline {
    return new WEBGLSharedRenderPipeline(
      this,
      props as RenderPipelineProps & {
        handle?: WebGLProgram;
        vs: WEBGLShader;
        fs: WEBGLShader;
      }
    );
  }

  createComputePipeline(props?: ComputePipelineProps): ComputePipeline {
    throw new Error('ComputePipeline not supported in WebGL');
  }

  /** @throws Always throws because WebGL does not support render bundles. */
  createRenderBundleEncoder(_props?: RenderBundleEncoderProps): never {
    throw new Error('Render bundles are only supported in WebGPU');
  }

  override createCommandEncoder(props: CommandEncoderProps = {}): WEBGLCommandEncoder {
    return new WEBGLCommandEncoder(this, props);
  }

  /**
   * Offscreen Canvas Support: Commit the frame
   * https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/commit
   * Chrome's offscreen canvas does not require gl.commit
   */
  submit(commandBuffer?: WEBGLCommandBuffer): void {
    let submittedCommandEncoder: WEBGLCommandEncoder | null = null;
    if (!commandBuffer) {
      ({submittedCommandEncoder, commandBuffer} = this._finalizeDefaultCommandEncoderForSubmit());
    }

    try {
      commandBuffer.flushCommands();

      if (submittedCommandEncoder) {
        submittedCommandEncoder
          .resolveTimeProfilingQuerySet()
          .then(() => {
            this.commandEncoder._gpuTimeMs = submittedCommandEncoder._gpuTimeMs;
          })
          .catch(() => {});
      }
    } finally {
      commandBuffer.destroy();
    }
  }

  override writeBufferViaCommandEncoder(
    commandEncoder: CommandEncoder,
    destinationBuffer: Buffer,
    data: ArrayBufferLike | ArrayBufferView | SharedArrayBuffer,
    byteOffset: number = 0
  ): void {
    // WebGL writes execute immediately. Run earlier queued copies first so
    // this write keeps its position in the command stream.
    (commandEncoder as WEBGLCommandEncoder).commandBuffer.flushCommands();
    destinationBuffer.write(data, byteOffset);
  }

  private _finalizeDefaultCommandEncoderForSubmit(): {
    submittedCommandEncoder: WEBGLCommandEncoder;
    commandBuffer: WEBGLCommandBuffer;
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

  //
  // TEMPORARY HACKS - will be removed in v9.1
  //

  /** @deprecated - should use command encoder */
  override readPixelsToArrayWebGL(
    source: Framebuffer | Texture,
    options?: {
      sourceX?: number;
      sourceY?: number;
      sourceFormat?: number;
      sourceAttachment?: number;
      target?: Uint8Array | Uint16Array | Float32Array;
      // following parameters are auto deduced if not provided
      sourceWidth?: number;
      sourceHeight?: number;
      sourceType?: number;
    }
  ): Uint8Array | Uint16Array | Float32Array {
    return readPixelsToArray(source, options);
  }

  /** @deprecated - should use command encoder */
  override readPixelsToBufferWebGL(
    source: Framebuffer | Texture,
    options?: {
      sourceX?: number;
      sourceY?: number;
      sourceFormat?: number;
      target?: Buffer; // A new Buffer object is created when not provided.
      targetByteOffset?: number; // byte offset in buffer object
      // following parameters are auto deduced if not provided
      sourceWidth?: number;
      sourceHeight?: number;
      sourceType?: number;
    }
  ): Buffer {
    return readPixelsToBuffer(source, options);
  }

  override setParametersWebGL(parameters: any): void {
    setGLParameters(this.gl, parameters);
  }

  override getParametersWebGL(parameters: any): any {
    return getGLParameters(this.gl, parameters);
  }

  override withParametersWebGL(parameters: any, func: any): any {
    return withGLParameters(this.gl, parameters, func);
  }

  override resetWebGL(): void {
    log.warn('WebGLDevice.resetWebGL is deprecated, use only for debugging')();
    resetGLParameters(this.gl);
  }

  override _getDeviceSpecificTextureFormatCapabilities(
    capabilities: DeviceTextureFormatCapabilities
  ): DeviceTextureFormatCapabilities {
    return getTextureFormatCapabilitiesWebGL(this.gl, capabilities, this.extensions);
  }

  //
  // WebGL-only API (not part of `Device` API)
  //

  /**
   * Triggers device (or WebGL context) loss.
   * @note primarily intended for testing how application reacts to device loss
   */
  override loseDevice(): boolean {
    this._lossWasRequested = true;
    this._isLost = true;
    let deviceLossTriggered = false;
    const extensions = this.getExtension('WEBGL_lose_context');
    const ext = extensions.WEBGL_lose_context;
    if (ext) {
      deviceLossTriggered = true;
      ext.loseContext();
      // ext.loseContext should trigger context loss callback but the platform may not do this, so do it explicitly
    }
    this._resolveContextLost?.({
      reason: 'destroyed',
      message: 'Application triggered context loss'
    });
    return deviceLossTriggered;
  }

  /** Save current WebGL context state onto an internal stack */
  pushState(): void {
    const webglState = WebGLStateTracker.get(this.gl);
    webglState.push();
  }

  /** Restores previously saved context state */
  popState(): void {
    const webglState = WebGLStateTracker.get(this.gl);
    webglState.pop();
  }

  /**
   * Returns the GL.<KEY> constant that corresponds to a numeric value of a GL constant
   * Be aware that there are some duplicates especially for constants that are 0,
   * so this isn't guaranteed to return the right key in all cases.
   */
  getGLKey(value: unknown, options?: {emptyIfUnknown?: boolean}): string {
    const key = this._getGLKeyByValue().get(Number(value));
    if (key) {
      return key;
    }
    return options?.emptyIfUnknown ? '' : String(value);
  }

  /**
   * Returns a map with any GL.<KEY> constants mapped to strings, both for keys and values
   */
  getGLKeys(glParameters: Record<number, unknown>): Record<string, string> {
    const options = {emptyIfUnknown: true};
    return Object.entries(glParameters).reduce<Record<string, string>>((keys, [key, value]) => {
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      keys[`${key}:${this.getGLKey(key, options)}`] = `${value}:${this.getGLKey(value, options)}`;
      return keys;
    }, {});
  }

  private _getGLKeyByValue(): GLKeyByValue {
    this._glKeyByValue ??= createGLKeyByValue(this.gl);
    return this._glKeyByValue;
  }

  /**
   * Set a constant value for a location. Disabled attributes at that location will read from this value
   * @note WebGL constants are stored globally on the WebGL context, not the VertexArray
   * so they need to be updated before every render
   */
  setConstantAttributeWebGL(location: number, constant: TypedArray): void {
    switch (constant.constructor) {
      case Float32Array:
        setConstantFloatArray(this, location, constant as Float32Array);
        break;
      case Int32Array:
        setConstantIntArray(this, location, constant as Int32Array);
        break;
      case Uint32Array:
        setConstantUintArray(this, location, constant as Uint32Array);
        break;
      default:
        throw new Error('constant');
    }
  }

  /** Ensure extensions are only requested once */
  getExtension(name: keyof GLExtensions): GLExtensions {
    getWebGLExtension(this.gl, name, this.extensions);
    return this.extensions;
  }

  // INTERNAL SUPPORT METHODS FOR WEBGL RESOURCES

  /**
   * Storing data on a special field on WebGLObjects makes that data visible in SPECTOR chrome debug extension
   * luma.gl ids and props can be inspected
   */
  _setWebGLDebugMetadata(
    handle: unknown,
    resource: DeviceResource<any>,
    options: {spector: Record<string, unknown>}
  ): void {
    // @ts-expect-error
    handle.luma = resource;

    const spectorMetadata = {props: options.spector, id: options.spector['id']};
    // @ts-expect-error
    // eslint-disable-next-line camelcase
    handle.__SPECTOR_Metadata = spectorMetadata;
  }
}

/** Set constant float array attribute */
function setConstantFloatArray(device: WebGLDevice, location: number, array: Float32Array): void {
  switch (array.length) {
    case 1:
      device.gl.vertexAttrib1fv(location, array);
      break;
    case 2:
      device.gl.vertexAttrib2fv(location, array);
      break;
    case 3:
      device.gl.vertexAttrib3fv(location, array);
      break;
    case 4:
      device.gl.vertexAttrib4fv(location, array);
      break;
    default:
    // assert(false);
  }
}

/** Set constant signed int array attribute. WebGL2 requires all four components. */
function setConstantIntArray(device: WebGLDevice, location: number, array: Int32Array): void {
  if (array.length < 4) {
    device.gl.vertexAttribI4i(location, array[0] ?? 0, array[1] ?? 0, array[2] ?? 0, 1);
  } else {
    device.gl.vertexAttribI4iv(location, array);
  }
}

/** Set constant unsigned int array attribute. WebGL2 requires all four components. */
function setConstantUintArray(device: WebGLDevice, location: number, array: Uint32Array): void {
  if (array.length < 4) {
    device.gl.vertexAttribI4ui(location, array[0] ?? 0, array[1] ?? 0, array[2] ?? 0, 1);
  } else {
    device.gl.vertexAttribI4uiv(location, array);
  }
}
