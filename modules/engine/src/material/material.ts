// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {
  Binding,
  BindingsByGroup,
  CommandEncoder,
  ComputeShaderLayout,
  Device,
  ShaderLayout
} from '@luma.gl/core';
import {Buffer, ExternalTexture, Texture, TextureView, UniformStore} from '@luma.gl/core';
import type {ShaderModule} from '@luma.gl/shaders';
import {
  DynamicBuffer,
  type DynamicBufferRange,
  getDynamicBufferFromBinding,
  isBufferRangeBinding,
  resolveBufferRangeBinding
} from '@luma.gl/core/dynamic';
import {
  getTextureBindingLayout,
  isTextureBindingSource,
  type TextureBindingSource
} from '@luma.gl/core/dynamic';
import {ShaderInputs} from '../shader-inputs';
import {shaderModuleHasUniforms} from '../utils/shader-module-utils';
import {uid} from '../utils/uid';
import {
  getModuleNameFromUniformBinding,
  MATERIAL_BIND_GROUP,
  MaterialFactory
} from './material-factory';

type MaterialModuleProps = Partial<Record<string, Record<string, unknown>>>;
/** Resource accepted by one material binding slot. */
type MaterialBinding = Binding | TextureBindingSource | DynamicBuffer | DynamicBufferRange;
type MaterialBindings = Record<string, MaterialBinding>;
/** Shader layout subset needed while resolving texture binding sources. */
type AnyShaderLayout = Pick<ShaderLayout | ComputeShaderLayout, 'bindings'>;
type MaterialPropsUpdate<TModuleProps extends MaterialModuleProps> = Partial<{
  [P in keyof TModuleProps]?: Partial<TModuleProps[P]>;
}>;

/** Construction props for one typed {@link Material}. */
export type MaterialProps<
  TModuleProps extends MaterialModuleProps = MaterialModuleProps,
  TBindings extends MaterialBindings = MaterialBindings
> = {
  /** Optional application-provided identifier. */
  id?: string;
  /** Factory that owns the material schema. */
  factory?: MaterialFactory<TModuleProps, TBindings>;
  /** Optional pre-created shader inputs for the material modules. */
  shaderInputs?: ShaderInputs<TModuleProps>;
  /** Shader modules used when a factory is not supplied. */
  modules?: ShaderModule[];
  /** Initial material-owned resource bindings. */
  bindings?: Partial<TBindings>;
  /**
   * Opt-in: write only the material modules whose uniforms changed through `setProps()`
   * since the last `updateShaderInputs()`. Applies to the `ShaderInputs` that the material
   * creates. For a supplied `shaderInputs`, set its `trackUniformChanges` option instead.
   * @default false
   */
  trackUniformChanges?: boolean;
};

/** Structural overrides applied when cloning a {@link Material}. */
export type MaterialCloneProps<
  TModuleProps extends MaterialModuleProps = MaterialModuleProps,
  TBindings extends MaterialBindings = MaterialBindings
> = {
  /** Optional identifier for the cloned material. */
  id?: string;
  /** Replacement material-owned resource bindings. */
  bindings?: Partial<TBindings>;
  /** Additional uniform/module props applied to the clone. */
  moduleProps?: MaterialPropsUpdate<TModuleProps>;
  /** Optional full replacement shader-input store. */
  shaderInputs?: ShaderInputs<TModuleProps>;
};

/**
 * Material owns bind group `3` resources and uniforms for one material instance.
 *
 * `setProps()` mutates uniform values in place. Structural resource changes are
 * expressed through `clone({...})`, which creates a new material identity.
 */
export class Material<
  TModuleProps extends MaterialModuleProps = MaterialModuleProps,
  TBindings extends MaterialBindings = MaterialBindings
> {
  /** Application-provided identifier. */
  readonly id: string;
  /** Structured metadata associated with this material. */
  metadata: Record<string, unknown> = {};
  /** Device that owns the material resources. */
  readonly device: Device;
  /** Factory that defines the material schema. */
  readonly factory: MaterialFactory<TModuleProps, TBindings>;
  /** Shader inputs for the material-owned modules. */
  readonly shaderInputs: ShaderInputs<TModuleProps>;
  /** Internal binding store including uniform buffers and resource bindings. */
  readonly bindings: Record<string, MaterialBinding> = {};

  private _uniformStore: UniformStore;
  /** Revisions of the shader input modules last written to `_uniformStore`, with `trackUniformChanges`. */
  private _uniformRevisions: Record<string, number> = {};
  private _bindGroupCacheToken: object = {};
  private _dynamicResourceGenerations: Record<string, number> = {};

  constructor(device: Device, props: MaterialProps<TModuleProps, TBindings> = {}) {
    this.id = props.id || uid('material');
    this.device = device;

    this.factory =
      props.factory ||
      new MaterialFactory<TModuleProps, TBindings>(device, {
        modules: props.modules || props.shaderInputs?.getModules() || []
      });

    const moduleMap = Object.fromEntries(
      (props.shaderInputs?.getModules() || this.factory.modules).map(module => [
        module.name,
        module
      ])
    ) as {[P in keyof TModuleProps]?: ShaderModule[] extends never ? never : any};
    this.shaderInputs =
      props.shaderInputs ||
      new ShaderInputs<TModuleProps>(moduleMap, {
        trackUniformChanges: props.trackUniformChanges ?? false
      });
    this._uniformStore = new UniformStore(this.device, this.shaderInputs.modules);

    for (const [moduleName, module] of Object.entries(this.shaderInputs.modules)) {
      if (this.ownsModule(moduleName) && shaderModuleHasUniforms(module)) {
        const uniformBuffer = this._uniformStore.getManagedUniformBuffer(moduleName);
        this.bindings[`${moduleName}Uniforms`] = uniformBuffer;
      }
    }

    this.updateShaderInputs();
    if (props.bindings) {
      this._replaceOwnedBindings(props.bindings);
    }
  }

  /** Destroys managed uniform-buffer resources owned by this material. */
  destroy(): void {
    this._uniformStore.destroy();
  }

  /** Creates a new material variant with optional structural and uniform overrides. */
  clone(
    props: MaterialCloneProps<TModuleProps, TBindings> = {}
  ): Material<TModuleProps, TBindings> {
    const material = this.factory.createMaterial({
      id: props.id,
      shaderInputs: props.shaderInputs,
      trackUniformChanges: this.shaderInputs.options.trackUniformChanges,
      bindings: {
        ...this.getResourceBindings(),
        ...props.bindings
      }
    });

    if (!props.shaderInputs) {
      material.setProps(this.shaderInputs.getUniformValues() as MaterialPropsUpdate<TModuleProps>);
    }
    if (props.moduleProps) {
      material.setProps(props.moduleProps);
    }
    material.metadata = {...this.metadata};
    material.updateShaderInputs();
    return material;
  }

  /** Returns `true` if this material owns the supplied binding name. */
  ownsBinding(bindingName: string): boolean {
    return this.factory.ownsBinding(bindingName);
  }

  /** Returns `true` if this material owns the supplied shader module. */
  ownsModule(moduleName: string): boolean {
    return this.factory.ownsModule(moduleName);
  }

  /** Updates material uniform/module props in place without changing material identity. */
  setProps(props: MaterialPropsUpdate<TModuleProps>): void {
    this.shaderInputs.setProps(props);
  }

  /**
   * Updates managed uniform buffers and shader-input-owned bindings.
   *
   * @param commandEncoder - Optional encoder used to order material uniform
   * uploads with subsequent draw commands.
   */
  updateShaderInputs(commandEncoder?: CommandEncoder): void {
    // With `trackUniformChanges`, pass only the modules changed through `setProps()`
    const uniformValues = this.shaderInputs.options.trackUniformChanges
      ? this.shaderInputs.getChangedUniformValues(this._uniformRevisions)
      : this.shaderInputs.getUniformValues();
    this._uniformStore.setUniforms(uniformValues, commandEncoder);
    const didChange = this._setOwnedBindings(this.shaderInputs.getBindingValues());
    if (didChange) {
      this._bindGroupCacheToken = {};
    }
  }

  /** Returns the material-owned resource bindings without internal uniform buffers. */
  getResourceBindings(): Partial<TBindings> {
    const resourceBindings = {} as Partial<TBindings>;

    for (const [name, binding] of Object.entries(this.bindings)) {
      if (!getModuleNameFromUniformBinding(name)) {
        (resourceBindings as Record<string, MaterialBinding>)[name] = binding;
      }
    }

    return resourceBindings;
  }

  /**
   * Returns resolved bindings, including internal uniform buffers and ready texture sources.
   * @param shaderLayout Reflected bindings used to select copied or external texture resolution.
   */
  getBindings(
    shaderLayout: AnyShaderLayout = {bindings: []}
  ): Partial<{[K in keyof TBindings]: Binding}> & Record<string, Binding> {
    this._syncDynamicResourceGenerations();

    const validBindings = {} as Partial<{[K in keyof TBindings]: Binding}> &
      Record<string, Binding>;
    const validBindingsMap = validBindings as Record<string, Binding>;
    for (const [name, binding] of Object.entries(this.bindings)) {
      if (isTextureBindingSource(binding)) {
        const bindingLayout = getTextureBindingLayout(shaderLayout, name, {
          fallbackGroup: MATERIAL_BIND_GROUP
        });
        const resolvedBinding = bindingLayout ? binding.resolveTextureBinding(bindingLayout) : null;
        if (resolvedBinding) {
          validBindingsMap[name] = resolvedBinding;
        }
      } else if (binding instanceof DynamicBuffer) {
        validBindingsMap[name] = binding.buffer;
      } else if (isBufferRangeBinding(binding)) {
        validBindingsMap[name] = resolveBufferRangeBinding(binding);
      } else {
        validBindingsMap[name] = binding;
      }
    }

    this._syncDynamicResourceGenerations();
    return validBindings;
  }

  /**
   * Packages resolved material bindings into logical bind group `3`.
   * @param shaderLayout Reflected bindings used to select copied or external texture resolution.
   */
  getBindingsByGroup(shaderLayout: AnyShaderLayout = {bindings: []}): BindingsByGroup {
    return this.factory.getBindingsByGroup(this.getBindings(shaderLayout));
  }

  /** Returns the stable bind-group cache token for the requested bind group. */
  getBindGroupCacheKey(group: number): object | null {
    this._syncDynamicResourceGenerations();
    return group === MATERIAL_BIND_GROUP ? this._bindGroupCacheToken : null;
  }

  /** Returns the latest update timestamp across material-owned resources. */
  getBindingsUpdateTimestamp(): number {
    let timestamp = 0;
    for (const binding of Object.values(this.bindings)) {
      if (binding instanceof TextureView) {
        timestamp = Math.max(timestamp, binding.texture.updateTimestamp);
      } else if (
        binding instanceof Buffer ||
        binding instanceof Texture ||
        binding instanceof ExternalTexture
      ) {
        timestamp = Math.max(timestamp, binding.updateTimestamp);
      } else if (binding instanceof DynamicBuffer) {
        timestamp = Math.max(timestamp, binding.updateTimestamp);
      } else if (isTextureBindingSource(binding)) {
        timestamp = binding.isReady ? Math.max(timestamp, binding.updateTimestamp) : Infinity;
      } else if (isBufferRangeBinding(binding)) {
        timestamp = Math.max(
          timestamp,
          binding.buffer instanceof DynamicBuffer
            ? binding.buffer.updateTimestamp
            : binding.buffer.updateTimestamp
        );
      }
    }
    return timestamp;
  }

  /** Replaces owned resource bindings and invalidates the material cache identity when needed. */
  private _replaceOwnedBindings(bindings: Partial<TBindings>): void {
    const didChange = this._setOwnedBindings(bindings);
    if (didChange) {
      this._bindGroupCacheToken = {};
    }
  }

  private _setOwnedBindings(
    bindings: Partial<TBindings> | Record<string, MaterialBinding>
  ): boolean {
    let didChange = false;

    for (const [name, binding] of Object.entries(bindings)) {
      if (binding === undefined) {
        continue;
      }
      if (!this.ownsBinding(name)) {
        continue;
      }

      if (this.bindings[name] !== binding) {
        this.bindings[name] = binding;
        didChange = true;
      }
    }

    return didChange;
  }

  /** Invalidates the material bind-group key when deferred binding generations change. */
  private _syncDynamicResourceGenerations(): void {
    const nextGenerations: Record<string, number> = {};
    let didChange = false;

    for (const [name, binding] of Object.entries(this.bindings)) {
      const dynamicResourceGeneration = getDynamicResourceGeneration(binding);
      if (dynamicResourceGeneration !== null) {
        nextGenerations[name] = dynamicResourceGeneration;
        if (this._dynamicResourceGenerations[name] !== dynamicResourceGeneration) {
          didChange = true;
        }
      }
    }

    if (
      Object.keys(nextGenerations).length !== Object.keys(this._dynamicResourceGenerations).length
    ) {
      didChange = true;
    }

    this._dynamicResourceGenerations = nextGenerations;
    if (didChange) {
      this._bindGroupCacheToken = {};
    }
  }
}

/**
 * Returns the generation tracked for one deferred material binding.
 * @param binding Material binding candidate.
 * @returns Deferred binding generation, or `null` for stable concrete bindings.
 */
function getDynamicResourceGeneration(binding: MaterialBinding): number | null {
  if (isTextureBindingSource(binding)) {
    return binding.generation;
  }

  return getDynamicBufferFromBinding(binding)?.generation ?? null;
}
