// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Fence, type FenceProps} from '@luma.gl/core/api';
import type {NullDevice} from '../null-device';

/** Null fence that is always signaled */
export class NullFence extends Fence {
  readonly device: NullDevice;
  readonly handle = null;
  readonly signaled: Promise<void> = Promise.resolve();

  constructor(device: NullDevice, props: FenceProps = {}) {
    super(device, props);
    this.device = device;
  }

  isSignaled(): boolean {
    return true;
  }
}
