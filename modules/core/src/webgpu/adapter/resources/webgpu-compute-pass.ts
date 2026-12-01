// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  ComputePass,
  ComputePassProps,
  ComputePipeline,
  Buffer,
  Bindings,
  BindingsByGroup,
  _getDefaultBindGroupFactory
} from '../../../api/index';
import {WebGPUDevice} from '../webgpu-device';
import {WebGPUBuffer} from './webgpu-buffer';
import {WebGPUComputePipeline} from './webgpu-compute-pipeline';
import {WebGPUQuerySet} from './webgpu-query-set';

export class WebGPUComputePass extends ComputePass {
  readonly device: WebGPUDevice;
  readonly handle: GPUComputePassEncoder;

  _webgpuPipeline: WebGPUComputePipeline | null = null;

  constructor(
    device: WebGPUDevice,
    props: ComputePassProps = {},
    commandEncoder: GPUCommandEncoder = device.commandEncoder.handle
  ) {
    super(device, props);
    this.device = device;
    const {props: computePassProps} = this;

    // Set up queries
    let timestampWrites: GPUComputePassTimestampWrites | undefined;
    if (computePassProps.timestampQuerySet) {
      const webgpuQuerySet = computePassProps.timestampQuerySet as WebGPUQuerySet;
      if (webgpuQuerySet) {
        webgpuQuerySet._invalidateResults();
        timestampWrites = {
          querySet: webgpuQuerySet.handle,
          beginningOfPassWriteIndex: computePassProps.beginTimestampIndex,
          endOfPassWriteIndex: computePassProps.endTimestampIndex
        };
      }
    }

    const suppliedHandle = this.props.handle as GPUComputePassEncoder | undefined;
    this.handle =
      suppliedHandle ||
      commandEncoder.beginComputePass({
        label: this.props.id,
        timestampWrites
      });
  }

  /** @note no WebGPU destroy method, just gc */
  end(): void {
    if (this.destroyed) {
      return;
    }
    this.handle.end();
    this.destroy();
  }

  setPipeline(pipeline: ComputePipeline): void {
    const wgpuPipeline = pipeline as WebGPUComputePipeline;
    this.handle.setPipeline(wgpuPipeline.handle);
    this._webgpuPipeline = wgpuPipeline;
    const bindGroups = _getDefaultBindGroupFactory(this.device).getBindGroups(
      this._webgpuPipeline,
      this._webgpuPipeline._getBindingsByGroupWebGPU(),
      this._webgpuPipeline._getBindGroupCacheKeysWebGPU()
    );
    for (const [group, bindGroup] of Object.entries(bindGroups)) {
      if (bindGroup) {
        this.handle.setBindGroup(Number(group), bindGroup as GPUBindGroup);
      }
    }
  }

  /**
   * Sets an array of bindings (uniform buffers, samplers, textures, ...)
   * TODO - still some API confusion - does this method go here or on the pipeline?
   */
  setBindings(bindings: Bindings | BindingsByGroup): void {
    const bindGroups =
      (this._webgpuPipeline &&
        _getDefaultBindGroupFactory(this.device).getBindGroups(this._webgpuPipeline, bindings)) ||
      {};
    for (const [group, bindGroup] of Object.entries(bindGroups)) {
      if (bindGroup) {
        this.handle.setBindGroup(Number(group), bindGroup as GPUBindGroup);
      }
    }
  }

  /**
   * Dispatch work to be performed with the current ComputePipeline.
   * @param x X dimension of the grid of work groups to dispatch.
   * @param y Y dimension of the grid of work groups to dispatch.
   * @param z Z dimension of the grid of work groups to dispatch.
   */
  dispatch(x: number, y?: number, z?: number): void {
    this.handle.dispatchWorkgroups(x, y, z);
  }

  /**
   * Dispatch work to be performed with the current ComputePipeline.
   *
   * Buffer must be a tightly packed block of three 32-bit unsigned integer values (12 bytes total), given in the same order as the arguments for dispatch()
   * @param indirectBuffer
   * @param indirectOffset offset in buffer to the beginning of the dispatch data.
   */
  dispatchIndirect(indirectBuffer: Buffer, indirectByteOffset: number = 0): void {
    const webgpuBuffer = indirectBuffer as WebGPUBuffer;
    this.handle.dispatchWorkgroupsIndirect(webgpuBuffer.handle, indirectByteOffset);
  }

  pushDebugGroup(groupLabel: string): void {
    this.handle.pushDebugGroup(groupLabel);
  }

  popDebugGroup(): void {
    this.handle.popDebugGroup();
  }

  insertDebugMarker(markerLabel: string): void {
    this.handle.insertDebugMarker(markerLabel);
  }
}
