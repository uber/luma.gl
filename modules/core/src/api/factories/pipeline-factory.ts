// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Device} from '../adapter/device';
import {ComputePipeline, type ComputePipelineProps} from '../adapter/resources/compute-pipeline';
import {
  getPipelineDepthStencilFormat,
  RenderPipeline,
  type RenderPipelineProps
} from '../adapter/resources/render-pipeline';
import {DeviceResource} from '../adapter/resources/device-resource';
import type {SharedRenderPipeline} from '../adapter/resources/shared-render-pipeline';
import {log} from '../utils/log';
import {uid} from '../utils/uid';
import type {CoreModuleState} from './core-module-state';

export type PipelineFactoryProps = RenderPipelineProps;

type CacheItem<ResourceT extends DeviceResource<any>> = {resource: ResourceT; useCount: number};
type PendingCacheItem<ResourceT extends DeviceResource<any>> = {
  promise: Promise<ResourceT>;
  useCount: number;
};

const asyncCompilationByDevice = new WeakMap<Device, Promise<unknown>[]>();

/**
 * Efficiently creates / caches pipelines
 */
export class PipelineFactory {
  static defaultProps: Required<PipelineFactoryProps> = {...RenderPipeline.defaultProps};

  /** Get the singleton default pipeline factory for the specified device */
  static getDefaultPipelineFactory(device: Device): PipelineFactory {
    const moduleData = device.getModuleData<CoreModuleState>('@luma.gl/core');
    moduleData.defaultPipelineFactory ||= new PipelineFactory(device);
    return moduleData.defaultPipelineFactory;
  }

  /**
   * Opens a synchronous construction scope that collects asynchronous pipeline work.
   *
   * Orchestrators use this while constructing several independent pipeline owners. The scope must
   * be closed before yielding back to the event loop.
   *
   * @internal
   */
  static beginAsyncCompilation(device: Device): Promise<unknown>[] {
    if (asyncCompilationByDevice.has(device)) {
      throw new Error('An asynchronous pipeline compilation scope is already active');
    }
    const compilation: Promise<unknown>[] = [];
    asyncCompilationByDevice.set(device, compilation);
    return compilation;
  }

  /** @internal Returns the construction scope currently collecting pipelines for this device. */
  static getAsyncCompilation(device: Device): Promise<unknown>[] | undefined {
    return asyncCompilationByDevice.get(device);
  }

  /** @internal Closes a construction scope before its promises are awaited. */
  static endAsyncCompilation(device: Device, compilation: Promise<unknown>[]): void {
    if (asyncCompilationByDevice.get(device) !== compilation) {
      throw new Error('The asynchronous pipeline compilation scope is not active');
    }
    asyncCompilationByDevice.delete(device);
  }

  readonly device: Device;

  private _hashCounter: number = 0;
  private readonly _hashes: Record<string, number> = {};
  private readonly _renderPipelineCache: Record<string, CacheItem<RenderPipeline>> = {};
  private readonly _computePipelineCache: Record<string, CacheItem<ComputePipeline>> = {};
  private readonly _pendingRenderPipelineCache: Record<string, PendingCacheItem<RenderPipeline>> =
    {};
  private readonly _pendingComputePipelineCache: Record<string, PendingCacheItem<ComputePipeline>> =
    {};
  private readonly _sharedRenderPipelineCache: Record<string, CacheItem<SharedRenderPipeline>> = {};

  get [Symbol.toStringTag](): string {
    return 'PipelineFactory';
  }

  toString(): string {
    return `PipelineFactory(${this.device.id})`;
  }

  constructor(device: Device) {
    this.device = device;
  }

  /**
   * WebGL has two cache layers with different priorities:
   * - `_sharedRenderPipelineCache` owns `WEBGLSharedRenderPipeline` / `WebGLProgram` reuse.
   * - `_renderPipelineCache` owns `RenderPipeline` wrapper reuse.
   *
   * Shared WebGL program reuse is the hard requirement. Wrapper reuse is beneficial,
   * but wrapper cache misses are acceptable if that keeps the cache logic simple and
   * prevents incorrect cache hits.
   *
   * In particular, wrapper hash logic must never force program creation or linked-program
   * introspection just to decide whether a shared WebGL program can be reused.
   */
  /** Return a RenderPipeline matching supplied props. Reuses an equivalent pipeline if already created. */
  createRenderPipeline(props: RenderPipelineProps): RenderPipeline {
    if (!this.device.props._cachePipelines) {
      return this.device.createRenderPipeline(props);
    }

    const allProps: Required<RenderPipelineProps> = {...RenderPipeline.defaultProps, ...props};

    const cache = this._renderPipelineCache;
    const hash = this._hashRenderPipeline(allProps);

    let pipeline: RenderPipeline = cache[hash]?.resource;
    if (!pipeline) {
      const sharedRenderPipeline =
        this.device.type === 'webgl' && this.device.props._sharePipelines
          ? this.createSharedRenderPipeline(allProps)
          : undefined;
      pipeline = this.device.createRenderPipeline({
        ...allProps,
        id: allProps.id ? `${allProps.id}-cached` : uid('unnamed-cached'),
        _sharedRenderPipeline: sharedRenderPipeline
      });
      pipeline.hash = hash;
      cache[hash] = {resource: pipeline, useCount: 1};
      if (this.device.props.debugFactories) {
        log.log(3, `${this}: ${pipeline} created, count=${cache[hash].useCount}`)();
      }
    } else {
      cache[hash].useCount++;
      if (this.device.props.debugFactories) {
        log.log(
          3,
          `${this}: ${cache[hash].resource} reused, count=${cache[hash].useCount}, (id=${props.id})`
        )();
      }
    }

    return pipeline;
  }

  /**
   * Asynchronously returns a render pipeline matching the supplied props.
   *
   * Concurrent requests for an equivalent pipeline share one pending backend compilation.
   */
  async createRenderPipelineAsync(props: RenderPipelineProps): Promise<RenderPipeline> {
    if (!this.device.props._cachePipelines) {
      return await this.device.createRenderPipelineAsync(props);
    }

    const allProps: Required<RenderPipelineProps> = {...RenderPipeline.defaultProps, ...props};
    const hash = this._hashRenderPipeline(allProps);
    return await this._createPipelineAsync(
      this._renderPipelineCache,
      this._pendingRenderPipelineCache,
      hash,
      () => {
        const sharedRenderPipeline =
          this.device.type === 'webgl' && this.device.props._sharePipelines
            ? this.createSharedRenderPipeline(allProps)
            : undefined;
        return this.device.createRenderPipelineAsync({
          ...allProps,
          id: allProps.id ? `${allProps.id}-cached` : uid('unnamed-cached'),
          _sharedRenderPipeline: sharedRenderPipeline
        });
      }
    );
  }

  /** Return a ComputePipeline matching supplied props. Reuses an equivalent pipeline if already created. */
  createComputePipeline(props: ComputePipelineProps): ComputePipeline {
    if (!this.device.props._cachePipelines) {
      return this.device.createComputePipeline(props);
    }

    const allProps: Required<ComputePipelineProps> = {...ComputePipeline.defaultProps, ...props};

    const cache = this._computePipelineCache;
    const hash = this._hashComputePipeline(allProps);

    let pipeline: ComputePipeline = cache[hash]?.resource;
    if (!pipeline) {
      pipeline = this.device.createComputePipeline({
        ...allProps,
        id: allProps.id ? `${allProps.id}-cached` : undefined
      });
      pipeline.hash = hash;
      cache[hash] = {resource: pipeline, useCount: 1};
      if (this.device.props.debugFactories) {
        log.log(3, `${this}: ${pipeline} created, count=${cache[hash].useCount}`)();
      }
    } else {
      cache[hash].useCount++;
      if (this.device.props.debugFactories) {
        log.log(
          3,
          `${this}: ${cache[hash].resource} reused, count=${cache[hash].useCount}, (id=${props.id})`
        )();
      }
    }

    return pipeline;
  }

  /**
   * Asynchronously returns a compute pipeline matching the supplied props.
   *
   * Concurrent requests for an equivalent pipeline share one pending backend compilation.
   */
  async createComputePipelineAsync(props: ComputePipelineProps): Promise<ComputePipeline> {
    if (!this.device.props._cachePipelines) {
      return await this.device.createComputePipelineAsync(props);
    }

    const allProps: Required<ComputePipelineProps> = {...ComputePipeline.defaultProps, ...props};
    const hash = this._hashComputePipeline(allProps);
    return await this._createPipelineAsync(
      this._computePipelineCache,
      this._pendingComputePipelineCache,
      hash,
      () =>
        this.device.createComputePipelineAsync({
          ...allProps,
          id: allProps.id ? `${allProps.id}-cached` : undefined
        })
    );
  }

  release(pipeline: RenderPipeline | ComputePipeline): void {
    if (!this.device.props._cachePipelines) {
      pipeline.destroy();
      return;
    }

    const cache = this._getCache(pipeline);
    const hash = pipeline.hash;

    cache[hash].useCount--;
    if (cache[hash].useCount === 0) {
      this._destroyPipeline(pipeline);
      if (this.device.props.debugFactories) {
        log.log(3, `${this}: ${pipeline} released and destroyed`)();
      }
    } else if (cache[hash].useCount < 0) {
      log.error(`${this}: ${pipeline} released, useCount < 0, resetting`)();
      cache[hash].useCount = 0;
    } else if (this.device.props.debugFactories) {
      log.log(3, `${this}: ${pipeline} released, count=${cache[hash].useCount}`)();
    }
  }

  createSharedRenderPipeline(props: RenderPipelineProps): SharedRenderPipeline {
    const sharedPipelineHash = this._hashSharedRenderPipeline(props);
    let sharedCacheItem = this._sharedRenderPipelineCache[sharedPipelineHash];
    if (!sharedCacheItem) {
      const sharedRenderPipeline = this.device._createSharedRenderPipelineWebGL(props);
      sharedCacheItem = {resource: sharedRenderPipeline, useCount: 0};
      this._sharedRenderPipelineCache[sharedPipelineHash] = sharedCacheItem;
    }
    sharedCacheItem.useCount++;
    return sharedCacheItem.resource;
  }

  releaseSharedRenderPipeline(pipeline: RenderPipeline): void {
    if (!pipeline.sharedRenderPipeline) {
      return;
    }

    const sharedPipelineHash = this._hashSharedRenderPipeline(pipeline.sharedRenderPipeline.props);
    const sharedCacheItem = this._sharedRenderPipelineCache[sharedPipelineHash];
    if (!sharedCacheItem) {
      return;
    }

    sharedCacheItem.useCount--;
    if (sharedCacheItem.useCount === 0) {
      sharedCacheItem.resource.destroy();
      delete this._sharedRenderPipelineCache[sharedPipelineHash];
    }
  }

  // PRIVATE

  private async _createPipelineAsync<ResourceT extends RenderPipeline | ComputePipeline>(
    cache: Record<string, CacheItem<ResourceT>>,
    pendingCache: Record<string, PendingCacheItem<ResourceT>>,
    hash: string,
    create: () => Promise<ResourceT>
  ): Promise<ResourceT> {
    const cachedItem = cache[hash];
    if (cachedItem) {
      cachedItem.useCount++;
      return cachedItem.resource;
    }
    const pendingItem = pendingCache[hash];
    if (pendingItem) {
      pendingItem.useCount++;
      return await pendingItem.promise;
    }

    const item: PendingCacheItem<ResourceT> = {promise: undefined!, useCount: 1};
    item.promise = create()
      .then(pipeline => {
        delete pendingCache[hash];
        const synchronousItem = cache[hash];
        if (synchronousItem) {
          synchronousItem.useCount += item.useCount;
          pipeline.destroy();
          if (pipeline instanceof RenderPipeline) {
            this.releaseSharedRenderPipeline(pipeline);
          }
          return synchronousItem.resource;
        }
        pipeline.hash = hash;
        cache[hash] = {resource: pipeline, useCount: item.useCount};
        return pipeline;
      })
      .catch(error => {
        delete pendingCache[hash];
        throw error;
      });
    pendingCache[hash] = item;
    return await item.promise;
  }

  /** Destroy a cached pipeline, removing it from the cache if configured to do so. */
  private _destroyPipeline(pipeline: RenderPipeline | ComputePipeline): boolean {
    const cache = this._getCache(pipeline);

    if (!this.device.props._destroyPipelines) {
      return false;
    }

    delete cache[pipeline.hash];
    pipeline.destroy();
    if (pipeline instanceof RenderPipeline) {
      this.releaseSharedRenderPipeline(pipeline);
    }
    return true;
  }

  /** Get the appropriate cache for the type of pipeline */
  private _getCache(
    pipeline: RenderPipeline | ComputePipeline
  ): Record<string, CacheItem<RenderPipeline>> | Record<string, CacheItem<ComputePipeline>> {
    let cache:
      | Record<string, CacheItem<RenderPipeline>>
      | Record<string, CacheItem<ComputePipeline>>
      | undefined;
    if (pipeline instanceof ComputePipeline) {
      cache = this._computePipelineCache;
    }
    if (pipeline instanceof RenderPipeline) {
      cache = this._renderPipelineCache;
    }
    if (!cache) {
      throw new Error(`${this}`);
    }
    if (!cache[pipeline.hash]) {
      throw new Error(`${this}: ${pipeline} matched incorrect entry`);
    }
    return cache;
  }

  /** Calculate a hash based on all the inputs for a compute pipeline */
  private _hashComputePipeline(props: ComputePipelineProps): string {
    // This cache is device-local and separate from render pipeline caches.
    const shaderHash = this._getHash(props.shader.source);
    const configurationHash = this._getHash(
      JSON.stringify([props.shaderLayout, props.entryPoint ?? 'main', props.constants])
    );
    return `${shaderHash}/${configurationHash}`;
  }

  /** Calculate a hash based on all the inputs for a render pipeline */
  private _hashRenderPipeline(props: RenderPipelineProps): string {
    // Backend-specific hashing requirements:
    // - WebGPU hash keys must include every immutable descriptor-shaping input that can
    //   change the created `GPURenderPipeline`, including attachment formats.
    // - WebGL hash keys only govern wrapper reuse. They must remain compatible with
    //   shared-program reuse and must not depend on linked-program introspection just
    //   to decide whether a shared `WebGLProgram` can be reused.
    //
    // General exclusions:
    // - `id`, `handle`: resource identity / caller-supplied handles, not cache shape
    // - `bindings`: mutable per-pipeline compatibility state
    // - `disableWarnings`: logging only, no rendering impact
    // - `vsConstants`, `fsConstants`: currently unused by pipeline creation
    const vsHash = props.vs ? this._getHash(props.vs.source) : 0;
    const fsHash = props.fs ? this._getHash(props.fs.source) : 0;
    const varyingHash = this._getWebGLVaryingHash(props);
    const shaderLayoutHash = this._getHash(JSON.stringify(props.shaderLayout));
    const uniformBlockLayoutHash = this._getHash(JSON.stringify(props._uniformBlockLayouts));
    const bufferLayoutHash = this._getHash(JSON.stringify(props.bufferLayout));

    const {type} = this.device;
    switch (type) {
      case 'webgl':
        // WebGL wrappers preserve default topology and parameter semantics for direct
        // callers, even though the underlying linked program may be shared separately.
        // Future WebGL-only additions here must not turn wrapper reuse into a prerequisite
        // for shared `WebGLProgram` reuse.
        const webglParameterHash = this._getHash(JSON.stringify(props.parameters));
        return `${type}/R/${vsHash}/${fsHash}V${varyingHash}T${props.topology}P${webglParameterHash}SL${shaderLayoutHash}UBL${uniformBlockLayoutHash}BL${bufferLayoutHash}`;

      case 'webgpu':
      default:
        // On WebGPU we need to rebuild the pipeline if topology, entry points,
        // shader/layout data, parameters, bufferLayout or attachment formats change.
        // Attachment formats must stay in the key so screen and offscreen passes do not
        // accidentally alias the same cached `GPURenderPipeline`.
        const entryPointHash = this._getHash(
          JSON.stringify({
            vertexEntryPoint: props.vertexEntryPoint,
            fragmentEntryPoint: props.fragmentEntryPoint
          })
        );
        const parameterHash = this._getHash(JSON.stringify(props.parameters));
        const attachmentHash = this._getWebGPUAttachmentHash(props);
        // TODO - Can json.stringify() generate different strings for equivalent objects if order of params is different?
        // create a deepHash() to deduplicate?
        return `${type}/R/${vsHash}/${fsHash}V${varyingHash}T${props.topology}EP${entryPointHash}P${parameterHash}SL${shaderLayoutHash}BL${bufferLayoutHash}A${attachmentHash}`;
    }
  }

  // This is the only gate for shared `WebGLProgram` reuse.
  // Only include inputs that affect program linking or transform-feedback linkage.
  // Wrapper-only concerns such as topology, parameters, attachment formats and layout
  // overrides must not be added here.
  private _hashSharedRenderPipeline(props: RenderPipelineProps): string {
    const vsHash = props.vs ? this._getHash(props.vs.source) : 0;
    const fsHash = props.fs ? this._getHash(props.fs.source) : 0;
    const varyingHash = this._getWebGLVaryingHash(props);
    return `webgl/S/${vsHash}/${fsHash}V${varyingHash}`;
  }

  private _getHash(key: string): number {
    if (this._hashes[key] === undefined) {
      this._hashes[key] = this._hashCounter++;
    }
    return this._hashes[key];
  }

  private _getWebGLVaryingHash(props: RenderPipelineProps): number {
    const {varyings = [], bufferMode = null} = props;
    return this._getHash(JSON.stringify({varyings, bufferMode}));
  }

  private _getWebGPUAttachmentHash(props: RenderPipelineProps): number {
    const colorAttachmentFormats = props.colorAttachmentFormats ?? [
      this.device.preferredColorFormat
    ];
    // A pipeline that leaves out the depth state of its parameters keys as `false`, apart from `null`.
    const depthStencilAttachmentFormat = getPipelineDepthStencilFormat(this.device, props) ?? null;

    return this._getHash(
      JSON.stringify({
        colorAttachmentFormats,
        depthStencilAttachmentFormat
      })
    );
  }
}
