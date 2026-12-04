// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ResolvedFramebufferProps} from '../../../api/adapter/resources/framebuffer';
import {Framebuffer} from '@luma.gl/core/api';
import type {NullDevice} from '../null-device';
import type {NullTextureView} from './null-texture-view';

export class NullFramebuffer extends Framebuffer {
  device: NullDevice;
  readonly handle = null;

  colorAttachments: NullTextureView[] = [];
  depthStencilAttachment: NullTextureView | null = null;

  constructor(device: NullDevice, props: ResolvedFramebufferProps) {
    super(device, props);
    this.device = device;
  }

  protected override updateAttachments(): void {
    // Null framebuffers are JS only objects, nothing to
  }
}
