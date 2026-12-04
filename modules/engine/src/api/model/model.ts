// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Resource} from '@luma.gl/core/api';
import type {Geometry} from '@math.gl/geometry/primitives';
import type {
  ResourceInput,
  CommandEncoder,
  Device,
  Binding,
  BindingsByGroup
} from '@luma.gl/core/api';
import {
  GPUVectorModel,
  type GPUVectorModelProps,
  type ModelBinding,
  type AnyShaderLayout
} from './gpu-vector-model';
import {GPUGeometry, makeGPUGeometry} from '../geometry/gpu-geometry';
import {Material} from '../../materials/material';
import {GPUVectorGeometry} from '../geometry/gpu-vector-geometry';
import {DISPOSE_SYMBOL} from '../utils/disposal-symbol';
import {makeGPUVectorGeometryFromGPUGeometry} from '../geometry/gpu-vector-geometry-adapter';
import {isTextureBindingSource} from '@luma.gl/core/dynamic';

/** Properties for the high-level rendering model. */
export type ModelProps = Omit<GPUVectorModelProps, 'geometry'> & {
  /** Geometry adapted into GPU attributes, buffer layouts, topology, and draw counts. */
  geometry?: GPUVectorGeometry | ResourceInput<GPUGeometry> | Geometry | null;
  /** Material-owned group-3 bindings and uniforms. */
  material?: Material;
};

/** Rendering model with geometry adaptation and material bindings. */
export class Model extends GPUVectorModel {
  static override defaultProps: typeof GPUVectorModel.defaultProps & {material: Material} = {
    ...GPUVectorModel.defaultProps,
    material: undefined!
  };

  declare material: Material | null;
  declare _gpuGeometry: GPUGeometry | null;
  private declare legacyGeometryOwner: Resource | null;
  private declare indexCountOverride: number | undefined;
  private declare sourceGeometryValue:
    | Geometry
    | GPUGeometry
    | GPUVectorGeometry
    | null
    | undefined;

  /** Borrowed source geometry, retained for scene adapters such as physics cooking. */
  get sourceGeometry(): Geometry | GPUGeometry | GPUVectorGeometry | null | undefined {
    return this.sourceGeometryValue;
  }

  constructor(device: Device, props: ModelProps) {
    const input = props.geometry === undefined ? new.target.defaultProps.geometry : props.geometry;
    const {sourceGeometry, own} = resolveGeometry(input);
    const gpuGeometry =
      sourceGeometry && !(sourceGeometry instanceof GPUVectorGeometry)
        ? makeGPUGeometry(device, sourceGeometry)
        : null;
    const geometry = gpuGeometry
      ? makeGPUVectorGeometryFromGPUGeometry(gpuGeometry)
      : sourceGeometry;
    const modelProps = {
      ...props,
      geometry: geometry instanceof GPUVectorGeometry ? geometry : null
    };
    try {
      super(device, modelProps);
    } catch (error) {
      if (own || input instanceof GPUGeometry) gpuGeometry?.destroy();
      throw error;
    }
    if (gpuGeometry && own) this.takeOwnershipOf(gpuGeometry);
    this.legacyGeometryOwner = input instanceof GPUGeometry && !own ? input.owner : null;
    this._gpuGeometry = gpuGeometry;
    this.sourceGeometryValue = sourceGeometry;
    if (gpuGeometry) this.setIndexCount(this.props.indexCount);
  }

  protected override _initializeProps(props: GPUVectorModelProps & {material?: Material}): void {
    this.material = props.material || null;
    this._gpuGeometry = null;
    this.sourceGeometryValue = null;
    super._initializeProps(props);
  }

  protected override _initializeAttributes(): void {
    super._initializeAttributes();
    // Legacy geometry selects indexed draw counts through vertexCount unless explicitly overridden.
    if (this._gpuGeometry) super.setIndexCount(this.indexCountOverride);
  }

  /** Releases the model when leaving a using scope. */
  override [DISPOSE_SYMBOL](): void {
    this.destroy();
  }

  override destroy(): void {
    super.destroy();
    if (this.legacyGeometryOwner && this._gpuGeometry?.owner === this.legacyGeometryOwner) {
      this._gpuGeometry.destroy();
    }
    this.legacyGeometryOwner = null;
    this._gpuGeometry = null;
    this.sourceGeometryValue = null;
  }

  /** Adapts CPU and legacy buffer geometry into the GPU vector geometry API. */
  override setGeometry(input: NonNullable<ModelProps['geometry']> | null): void {
    const {sourceGeometry, own} = resolveGeometry(input, this);
    const previous = this._gpuGeometry;
    const next =
      sourceGeometry && !(sourceGeometry instanceof GPUVectorGeometry)
        ? makeGPUGeometry(this.device, sourceGeometry)
        : null;
    try {
      const geometry = next ? makeGPUVectorGeometryFromGPUGeometry(next) : sourceGeometry;
      super.setGeometry(geometry instanceof GPUVectorGeometry ? geometry : null);
      if (!(sourceGeometry instanceof GPUVectorGeometry))
        super.setIndexCount(this.indexCountOverride);
      if (next && own) this.takeOwnershipOf(next);
    } catch (error) {
      if (next && own && next.owner === null) next.destroy();
      throw error;
    }
    const previousLegacyOwner = this.legacyGeometryOwner;
    this.legacyGeometryOwner = input instanceof GPUGeometry && !own ? input.owner : null;
    this._gpuGeometry = next;
    this.sourceGeometryValue = sourceGeometry;
    if (
      previous &&
      previous !== next &&
      (previous.owner === this || (previousLegacyOwner && previous.owner === previousLegacyOwner))
    )
      previous.destroy();
  }

  override setIndexCount(indexCount: number | undefined): void {
    this.indexCountOverride = indexCount;
    super.setIndexCount(indexCount);
  }

  setMaterial(material: Material | null): void {
    this.material = material;
    this.setNeedsRedraw('material');
  }

  protected override _usesManagedUniformBuffer(moduleName: string): boolean {
    return !this.material?.ownsModule(moduleName);
  }

  override updateShaderInputs(commandEncoder?: CommandEncoder): void {
    super.updateShaderInputs(commandEncoder);
    this.material?.updateShaderInputs(commandEncoder);
  }

  protected override _getShaderInputBindings(): Record<string, ModelBinding> {
    const bindings = super._getShaderInputBindings();
    const material = this.material;
    if (!material) return bindings;
    return Object.fromEntries(
      Object.entries(bindings).filter(([name]) => !material.ownsBinding(name))
    );
  }

  override _areBindingsLoading(): string | false {
    const loadingBinding = super._areBindingsLoading();
    if (loadingBinding) return loadingBinding;
    for (const binding of Object.values(this.material?.bindings || {})) {
      if (isTextureBindingSource(binding) && !binding.isReady) return binding.id;
    }
    return false;
  }

  override _getBindGroups(
    shaderLayout: AnyShaderLayout = this._getCurrentShaderLayout(),
    bindings: Record<string, Binding> = this._getBindings(shaderLayout)
  ): BindingsByGroup {
    const bindGroups = super._getBindGroups(shaderLayout, bindings);
    for (const [groupKey, groupBindings] of Object.entries(
      this.material?.getBindingsByGroup(shaderLayout) || {}
    )) {
      const group = Number(groupKey);
      bindGroups[group] = {...(bindGroups[group] || {}), ...groupBindings};
    }
    return bindGroups;
  }

  override _getBindGroupCacheKeys(): Partial<Record<number, object>> {
    const bindGroupCacheKey = this.material?.getBindGroupCacheKey(3);
    return bindGroupCacheKey ? {3: bindGroupCacheKey} : {};
  }

  override _getBindingsUpdateTimestamp(): number {
    return Math.max(
      super._getBindingsUpdateTimestamp(),
      this.material?.getBindingsUpdateTimestamp() || 0
    );
  }
}

function resolveGeometry(input: ModelProps['geometry'], recipient?: Model) {
  const {value: sourceGeometry, claim} = Resource.inspectInput<
    GPUGeometry,
    Geometry | GPUVectorGeometry | null | undefined
  >(input, recipient);
  const uploadsGeometry =
    sourceGeometry &&
    !(sourceGeometry instanceof GPUGeometry) &&
    !(sourceGeometry instanceof GPUVectorGeometry);
  return {
    sourceGeometry,
    own: Boolean(
      claim ||
        uploadsGeometry ||
        (input instanceof GPUGeometry && (!input.owner || input.owner === recipient))
    )
  };
}
