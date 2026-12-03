// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Fence, type FenceProps} from '../../../api/index';
import {WebGPUDevice} from '../webgpu-device';

/** WebGPU fence implemented by waiting for submitted work */
export class WebGPUFence extends Fence {
  readonly device: WebGPUDevice;
  readonly handle: null = null;
  readonly signaled: Promise<void>;
  private _signaled = false;

  constructor(device: WebGPUDevice, props: FenceProps = {}) {
    super(device, props);
    this.device = device;
    this.signaled = device.handle.queue
      .onSubmittedWorkDone()
      .then(() => {
        this._signaled = true;
      })
      .catch(error => {
        if (this.device.shouldIgnoreDroppedInstanceError(error)) {
          return;
        }
        throw error;
      });
  }

  isSignaled(): boolean {
    return this._signaled;
  }

  protected override destroyHandle(): void {
    // Nothing to release for WebGPU fence
  }
}
