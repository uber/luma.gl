// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  type ComputePipelineProps,
  type Shader,
  type Binding,
  type CommandEncoder,
  Device,
  Buffer,
  ComputePipeline,
  ComputePass,
  PipelineFactory,
  ShaderFactory,
  UniformStore,
  assert,
  log,
  dataTypeDecoder
} from '@luma.gl/core/api';
import {
  type ShaderModule,
  type ShaderPlugin,
  mergeShaderPluginModules,
  resolveShaderPlugins,
  ShaderAssembler
} from '@luma.gl/shaders';
import {WGSLShaderAssembler} from '@luma.gl/shaders/wgsl';
import type {TypedArray} from '@math.gl/core/types';
import {isUniformValue} from '../model/split-uniforms-and-bindings';
import {ShaderInputs} from '../shader-inputs';
import {
  mergeShaderModules,
  mergeShaderModuleBindingsIntoLayout,
  shaderModuleHasUniforms
} from '../utils/shader-module-utils';
import {getPlatformInfo} from '../utils/get-platform-info';
import {uid} from '../utils/uid';
// import {getDebugTableForShaderLayout} from '../debug/debug-shader-layout';

const LOG_DRAW_PRIORITY = 2;
const LOG_DRAW_TIMEOUT = 10000;

export type ComputationProps = Omit<ComputePipelineProps, 'shader'> & {
  source?: string;
  /** Input language compiled by the application-registered shader assembler transpiler. */
  sourceLanguage?: string;

  /** Shader modules added to shader code. */
  modules?: ShaderModule[];
  /** Shader boolean or numeric preprocessor defines that configure shader code. */
  defines?: Record<string, boolean | number>;
  /** Reusable shader assembly plugins resolved for WGSL compute assembly. */
  plugins?: ShaderPlugin[];

  /** Shader inputs, used to generate uniform buffers and bindings. */
  shaderInputs?: ShaderInputs;

  /** Bindings */
  bindings?: Record<string, Binding>;

  /** Show shader source in browser? */
  debugShaders?: 'never' | 'errors' | 'warnings' | 'always';

  /** Factory used to create a {@link ComputePipeline}. Defaults to {@link Device} default factory. */
  pipelineFactory?: PipelineFactory;
  /** Factory used to create a {@link Shader}. Defaults to {@link Device} default factory. */
  shaderFactory?: ShaderFactory;
  /** WGSL shader assembler. Defaults to the shared WGSL shader assembler. */
  shaderAssembler?: ShaderAssembler;
};

/**
 * v9 Model API
 * A model
 * - automatically reuses pipelines (programs) when possible
 * - automatically rebuilds pipelines if necessary to accommodate changed settings
 * shaders integration
 * - accepts modules and performs shader transpilation
 */
export class Computation {
  /**
   * Creates a computation while allowing the backend to compile its pipeline asynchronously.
   *
   * Use this factory when several independent computations can be prepared together. Calling the
   * constructor remains the synchronous compatibility path.
   */
  static async createAsync(device: Device, props: ComputationProps): Promise<Computation> {
    const ownsCompilation = !PipelineFactory.getAsyncCompilation(device);
    const asyncCompilation = ownsCompilation
      ? PipelineFactory.beginAsyncCompilation(device)
      : PipelineFactory.getAsyncCompilation(device)!;
    let computation: Computation;
    try {
      computation = new Computation(device, props);
    } finally {
      if (ownsCompilation) PipelineFactory.endAsyncCompilation(device, asyncCompilation);
    }
    try {
      if (ownsCompilation) {
        await Promise.all(asyncCompilation);
      } else {
        await computation._pipelineInitialization;
      }
      return computation;
    } catch (error) {
      computation.destroy();
      throw error;
    }
  }

  static defaultProps: Required<ComputationProps> = {
    ...ComputePipeline.defaultProps,
    id: 'unnamed',
    handle: undefined,
    userData: {},

    source: '',
    sourceLanguage: undefined!,
    modules: [],
    defines: {},
    plugins: [],

    bindings: undefined!,
    shaderInputs: undefined!,

    pipelineFactory: undefined!,
    shaderFactory: undefined!,
    shaderAssembler: undefined!,

    debugShaders: undefined!
  };

  readonly device: Device;
  readonly id: string;

  readonly pipelineFactory: PipelineFactory;
  readonly shaderFactory: ShaderFactory;

  userData: {[key: string]: unknown} = {};

  /** Bindings (textures, samplers, uniform buffers) */
  bindings: Record<string, Binding> = {};

  /** The underlying GPU pipeline. */
  pipeline!: ComputePipeline;
  /** Assembled compute shader source */
  source: string;
  /** the underlying compiled compute shader */
  // @ts-ignore Set in function called from constructor
  shader: Shader;

  /** ShaderInputs instance */
  shaderInputs: ShaderInputs;

  // @ts-ignore Set in function called from constructor
  _uniformStore: UniformStore;

  _pipelineNeedsUpdate: string | false = 'newly created';

  private _getModuleUniforms: (props?: Record<string, Record<string, any>>) => Record<string, any>;
  private props: Required<ComputationProps>;

  private _destroyed = false;
  private _pipelineInitialization?: Promise<ComputePipeline>;

  constructor(device: Device, props: ComputationProps) {
    if (device.type !== 'webgpu') {
      throw new Error('Computation is only supported in WebGPU');
    }

    this.props = {
      ...Computation.defaultProps,
      ...props,
      shaderAssembler:
        props.shaderAssembler ??
        Computation.defaultProps.shaderAssembler ??
        new WGSLShaderAssembler()
    };
    props = this.props;
    this.id = props.id || uid('model');
    this.device = device;

    Object.assign(this.userData, props.userData);

    const platformInfo = getPlatformInfo(device);
    const resolvedPlugins = resolveShaderPlugins(this.props.plugins, platformInfo.shaderLanguage);
    if (resolvedPlugins.injectionTargets.length > 0) {
      throw new Error('Computation does not support ShaderPlugin render hooks');
    }
    if (
      Object.keys(resolvedPlugins.vertexInputs).length > 0 ||
      Object.keys(resolvedPlugins.interStageVariables).length > 0
    ) {
      throw new Error(
        'Computation does not support ShaderPlugin vertex inputs or interStageVariables'
      );
    }

    // Setup shader module inputs
    const shaderInputModules = mergeShaderPluginModules(
      this.props.modules,
      resolvedPlugins.modules
    );
    const moduleMap = Object.fromEntries(shaderInputModules.map(module => [module.name, module]));
    // @ts-ignore TODO - fix up typing?
    this.shaderInputs = props.shaderInputs || new ShaderInputs(moduleMap);
    if (props.shaderInputs && resolvedPlugins.modules.length > 0) {
      this.shaderInputs.addModules(resolvedPlugins.modules);
    }
    this.setShaderInputs(this.shaderInputs);

    // Setup shader assembler
    const modules = mergeShaderModules(this.props.modules, this.shaderInputs?.getModules());
    const defines = {...resolvedPlugins.defines, ...this.props.defines};

    this.props.shaderLayout =
      mergeShaderModuleBindingsIntoLayout(this.props.shaderLayout, modules) || null;

    this.pipelineFactory =
      props.pipelineFactory || PipelineFactory.getDefaultPipelineFactory(this.device);
    this.shaderFactory = props.shaderFactory || ShaderFactory.getDefaultShaderFactory(this.device);

    const shaderAssembler = this.props.shaderAssembler;
    // Compute shaders require an assembler with WGSL-specific hooks and binding state.
    assert(shaderAssembler instanceof WGSLShaderAssembler);
    const {
      source,
      getUniforms,
      entryPoints = {},
      shaderLayout: assembledShaderLayout
    } = shaderAssembler.assembleWGSLShader({
      platformInfo,
      ...this.props,
      modules,
      defines,
      shaderStage: 'compute',
      computeEntryPoint: this.props.entryPoint,
      scanVertexAttributes: false,
      pluginInjections: resolvedPlugins.injections
    });

    this.source = source;
    this.props.entryPoint = entryPoints.compute || this.props.entryPoint;
    // @ts-ignore
    this._getModuleUniforms = getUniforms;
    const inferredShaderLayout =
      assembledShaderLayout ??
      (
        device as Device & {
          getShaderLayout?: (source: string, options?: {scanVertexAttributes?: boolean}) => any;
        }
      ).getShaderLayout?.(this.source, {scanVertexAttributes: false});
    this.props.shaderLayout =
      mergeShaderModuleBindingsIntoLayout(
        this.props.shaderLayout || inferredShaderLayout || null,
        modules
      ) || null;

    // Create the pipeline
    // @note order is important
    const asyncCompilation = PipelineFactory.getAsyncCompilation(this.device);
    if (asyncCompilation) {
      this._pipelineInitialization = this._updatePipelineAsync();
      asyncCompilation.push(this._pipelineInitialization);
    } else {
      this.pipeline = this._updatePipeline();
    }

    // Apply any dynamic settings that will not trigger pipeline change
    if (props.bindings) {
      this.setBindings(props.bindings);
    }
  }

  destroy(): void {
    if (this._destroyed) return;
    if (this.pipeline) this.pipelineFactory.release(this.pipeline);
    if (this.shader) this.shaderFactory.release(this.shader);
    this._uniformStore.destroy();
    this._destroyed = true;
  }

  // Draw call

  /**
   * Updates compute shader inputs before opening the compute pass that will
   * consume them.
   */
  predraw(commandEncoder: CommandEncoder) {
    // Update uniform buffers if needed
    this.updateShaderInputs(commandEncoder);
  }

  dispatch(computePass: ComputePass, x: number, y?: number, z?: number): void {
    try {
      this._logDrawCallStart();
      this._setPipeline(computePass);
      computePass.dispatch(x, y, z);
    } finally {
      this._logDrawCallEnd();
    }
  }

  /** Dispatches a GPU-written workgroup count from an indirect buffer. */
  dispatchIndirect(computePass: ComputePass, indirectBuffer: Buffer, indirectOffset = 0): void {
    try {
      this._logDrawCallStart();
      this._setPipeline(computePass);
      computePass.dispatchIndirect(indirectBuffer, indirectOffset);
    } finally {
      this._logDrawCallEnd();
    }
  }

  private _setPipeline(computePass: ComputePass): void {
    // Check if the pipeline is invalidated
    // TODO - this is likely the worst place to do this from performance perspective. Perhaps add a predraw()?
    this.pipeline = this._updatePipeline();

    // Set pipeline state, we may be sharing a pipeline so we need to set all state on every draw
    // Any caching needs to be done inside the pipeline functions
    this.pipeline.setBindings(this.bindings);
    computePass.setPipeline(this.pipeline);
    computePass.setBindings({});
  }

  // Update fixed fields (can trigger pipeline rebuild)

  // Update dynamic fields

  /**
   * Updates the vertex count (used in draw calls)
   * @note Any attributes with stepMode=vertex need to be at least this big
   */
  setVertexCount(vertexCount: number): void {
    // this.vertexCount = vertexCount;
  }

  /**
   * Updates the instance count (used in draw calls)
   * @note Any attributes with stepMode=instance need to be at least this big
   */
  setInstanceCount(instanceCount: number): void {
    // this.instanceCount = instanceCount;
  }

  setShaderInputs(shaderInputs: ShaderInputs): void {
    this.shaderInputs = shaderInputs;
    this._uniformStore = new UniformStore(this.device, this.shaderInputs.modules);
    // Create uniform buffer bindings for all modules
    for (const [moduleName, module] of Object.entries(this.shaderInputs.modules)) {
      if (shaderModuleHasUniforms(module)) {
        const uniformBuffer = this._uniformStore.getManagedUniformBuffer(moduleName);
        this.bindings[`${moduleName}Uniforms`] = uniformBuffer;
      }
    }
  }

  /**
   * Updates shader module settings (which results in uniforms being set)
   */
  setShaderModuleProps(props: Record<string, any>): void {
    const uniforms = this._getModuleUniforms(props);

    // Extract textures & framebuffers set by the modules
    // TODO better way to extract bindings
    const keys = Object.keys(uniforms).filter(k => {
      const uniform = uniforms[k];
      return !isUniformValue(uniform);
    });
    const bindings: Record<string, Binding> = {};
    for (const k of keys) {
      bindings[k] = uniforms[k];
      delete uniforms[k];
    }
  }

  /**
   * Flushes current shader-input values into the internal uniform store.
   *
   * @param commandEncoder - Optional encoder used to order uniform uploads with
   * subsequent compute commands.
   */
  updateShaderInputs(commandEncoder?: CommandEncoder): void {
    this._uniformStore.setUniforms(this.shaderInputs.getUniformValues(), commandEncoder);
  }

  /**
   * Sets bindings (textures, samplers, uniform buffers)
   */
  setBindings(bindings: Record<string, Binding>): void {
    Object.assign(this.bindings, bindings);
  }

  _setPipelineNeedsUpdate(reason: string): void {
    this._pipelineNeedsUpdate = this._pipelineNeedsUpdate || reason;
  }

  _updatePipeline(): ComputePipeline {
    const update = this._preparePipelineUpdate();
    if (update) {
      this.pipeline = this.pipelineFactory.createComputePipeline(update.props);
      this._finishPipelineUpdate(update.previousShader);
    }
    return this.pipeline;
  }

  /** Creates or replaces the pipeline through the backend's asynchronous compilation path. */
  async _updatePipelineAsync(): Promise<ComputePipeline> {
    const update = this._preparePipelineUpdate();
    if (update) {
      try {
        this.pipeline = await this.pipelineFactory.createComputePipelineAsync(update.props);
      } catch (error) {
        this.shaderFactory.release(this.shader);
        this.shader = update.previousShader!;
        this._pipelineNeedsUpdate = 'asynchronous pipeline creation failed';
        throw error;
      }
      this._finishPipelineUpdate(update.previousShader);
    }
    return this.pipeline;
  }

  private _preparePipelineUpdate(): {
    props: ComputePipelineProps;
    previousShader: Shader | null;
  } | null {
    if (!this._pipelineNeedsUpdate) return null;
    const previousShader = this.pipeline ? this.shader : null;
    if (this.pipeline) {
      log.log(1, `Model ${this.id}: Recreating pipeline because "${this._pipelineNeedsUpdate}".`)();
    }
    this._pipelineNeedsUpdate = false;
    this.shader = this.shaderFactory.createShader({
      id: `${this.id}-fragment`,
      stage: 'compute',
      source: this.source,
      debugShaders: this.props.debugShaders
    });
    return {props: {...this.props, shader: this.shader}, previousShader};
  }

  private _finishPipelineUpdate(previousShader: Shader | null): void {
    if (previousShader) this.shaderFactory.release(previousShader);
  }

  /** Throttle draw call logging */
  _lastLogTime = 0;
  _logOpen = false;

  _logDrawCallStart(): void {
    // IF level is 4 or higher, log every frame.
    const logDrawTimeout = log.level > 3 ? 0 : LOG_DRAW_TIMEOUT;
    if (log.level < 2 || Date.now() - this._lastLogTime < logDrawTimeout) {
      return;
    }

    this._lastLogTime = Date.now();
    this._logOpen = true;

    log.group(LOG_DRAW_PRIORITY, `>>> DRAWING MODEL ${this.id}`, {collapsed: log.level <= 2})();
  }

  _logDrawCallEnd(): void {
    if (this._logOpen) {
      // const shaderLayoutTable = getDebugTableForShaderLayout(this.pipeline.props.shaderLayout, this.id);

      // log.table(logLevel, attributeTable)();
      // log.table(logLevel, uniformTable)();
      // log.table(LOG_DRAW_PRIORITY, shaderLayoutTable)();

      const uniformTable = this.shaderInputs.getDebugTable();
      log.table(LOG_DRAW_PRIORITY, uniformTable)();

      log.groupEnd(LOG_DRAW_PRIORITY)();
      this._logOpen = false;
    }
  }

  protected _drawCount = 0;

  // TODO - fix typing of luma data types
  _getBufferOrConstantValues(attribute: Buffer | TypedArray, dataType: any): string {
    const TypedArrayConstructor = dataTypeDecoder.getTypedArrayConstructor(dataType);
    const typedArray =
      attribute instanceof Buffer ? new TypedArrayConstructor(attribute.debugData) : attribute;
    return typedArray.toString();
  }
}
