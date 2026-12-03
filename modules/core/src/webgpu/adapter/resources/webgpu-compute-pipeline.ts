// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  ComputePipeline,
  ComputePipelineProps,
  Bindings,
  BindingsByGroup,
  _getDefaultBindGroupFactory,
  assert,
  normalizeBindingsByGroup
} from '../../../api/index';
import {WebGPUDevice} from '../webgpu-device';
import {WebGPUShader} from './webgpu-shader';

// COMPUTE PIPELINE

/** Creates a new compute pipeline when parameters change */
export class WebGPUComputePipeline extends ComputePipeline {
  /** Creates the native pipeline through WebGPU's asynchronous compilation entry point. */
  static async createAsync(
    device: WebGPUDevice,
    props: ComputePipelineProps
  ): Promise<WebGPUComputePipeline> {
    if (props.handle) {
      return new WebGPUComputePipeline(device, props);
    }
    const allProps: Required<ComputePipelineProps> = {...ComputePipeline.defaultProps, ...props};
    const webgpuShader = allProps.shader as WebGPUShader;
    const handle = await device.handle.createComputePipelineAsync({
      label: allProps.id,
      compute: {
        module: webgpuShader.handle,
        entryPoint: allProps.entryPoint,
        constants: allProps.constants
      },
      layout: 'auto'
    });
    return new WebGPUComputePipeline(device, {...allProps, handle});
  }

  readonly device: WebGPUDevice;
  readonly handle: GPUComputePipeline;

  private _bindingsByGroup: BindingsByGroup;
  private _bindGroupCacheKeysByGroup: Partial<Record<number, object>>;

  constructor(device: WebGPUDevice, props: ComputePipelineProps) {
    super(device, props);
    this.device = device;

    const webgpuShader = this.props.shader as WebGPUShader;
    const suppliedHandle = this.props.handle as GPUComputePipeline | undefined;

    if (!this.shaderLayout) {
      const inferredShaderLayout = this.device.getShaderLayout(webgpuShader.source, {
        scanVertexAttributes: false
      });
      // Raw pipelines with WGSL outside the lightweight scanner's safe subset require shaderLayout.
      assert(inferredShaderLayout);
      this.shaderLayout = {bindings: inferredShaderLayout.bindings};
    }

    this.handle =
      suppliedHandle ||
      this.device.handle.createComputePipeline({
        label: this.props.id,
        compute: {
          module: webgpuShader.handle,
          entryPoint: this.props.entryPoint,
          constants: this.props.constants
        },
        layout: 'auto'
      });

    // Each pipeline owns its mutable bindings; other pipelines may use per-dispatch bindings.
    this._bindingsByGroup = {};
    this._bindGroupCacheKeysByGroup = {};
  }

  /**
   * @todo Use renderpass.setBindings() ?
   * @todo Do we want to expose BindGroups in the API and remove this?
   */
  setBindings(bindings: Bindings | BindingsByGroup): void {
    const nextBindingsByGroup = normalizeBindingsByGroup(this.shaderLayout, bindings);
    for (const [groupKey, groupBindings] of Object.entries(nextBindingsByGroup)) {
      const group = Number(groupKey);
      for (const [name, binding] of Object.entries(groupBindings || {})) {
        const currentGroupBindings = this._bindingsByGroup[group] || {};
        if (currentGroupBindings[name] !== binding) {
          if (
            !this._bindingsByGroup[group] ||
            this._bindingsByGroup[group] === currentGroupBindings
          ) {
            this._bindingsByGroup[group] = {...currentGroupBindings};
          }
          this._bindingsByGroup[group][name] = binding;
          this._bindGroupCacheKeysByGroup[group] = {};
        }
      }
    }
  }

  _getBindGroups(
    bindings?: Bindings | BindingsByGroup,
    bindGroupCacheKeys?: Partial<Record<number, object>>
  ): Partial<Record<number, unknown>> {
    const hasExplicitBindings = Boolean(bindings);
    return _getDefaultBindGroupFactory(this.device).getBindGroups(
      this,
      hasExplicitBindings ? bindings : this._bindingsByGroup,
      hasExplicitBindings ? bindGroupCacheKeys : this._bindGroupCacheKeysByGroup
    );
  }

  _getBindingsByGroupWebGPU(): BindingsByGroup {
    return this._bindingsByGroup;
  }

  _getBindGroupCacheKeysWebGPU(): Partial<Record<number, object>> {
    return this._bindGroupCacheKeysByGroup;
  }
}
