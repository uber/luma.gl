// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  type TextureProps,
  type TextureViewProps,
  type CopyElementImageOptions,
  type CopyExternalImageOptions,
  type CopyImageDataOptions,
  type TextureReadOptions,
  type TextureWriteOptions,
  type Sampler,
  type SamplerProps,
  Buffer,
  Texture
} from '@luma.gl/core/api';
import {NullDevice} from '../null-device';
import {NullSampler} from './null-sampler';
import {NullTextureView} from './null-texture-view';

export class NullTexture extends Texture {
  readonly device: NullDevice;
  readonly handle = null;

  sampler: NullSampler;
  view: NullTextureView;

  constructor(device: NullDevice, props: TextureProps) {
    super(device, props);

    this.device = device;

    // const data = props.data;
    // this.setImageData(props);

    if (props.sampler) {
      this.setSampler(props.sampler);
    }

    this.sampler = new NullSampler(this.device, this.props.sampler);

    this.view = new NullTextureView(this.device, {
      ...props,
      texture: this,
      mipLevelCount: 1,
      arrayLayerCount: 1
    });

    this.sampler.transferOwnershipTo(this);
    this.view.transferOwnershipTo(this);

    this.trackAllocatedMemory(this.getAllocatedByteLength(), 'Texture');

    Object.seal(this);
  }

  createView(props: TextureViewProps): NullTextureView {
    return new NullTextureView(this.device, {...props, texture: this});
  }

  copyExternalImage(options: CopyExternalImageOptions): {width: number; height: number} {
    return {width: this.width, height: this.height};
  }

  copyElementImage(options: CopyElementImageOptions): {width: number; height: number} {
    return {width: options.width, height: options.height};
  }

  override setSampler(sampler?: Sampler | SamplerProps): void {
    // ignore
  }

  override copyImageData(options: CopyImageDataOptions): void {
    super.copyImageData(options);
  }

  override readBuffer(_options: TextureReadOptions = {}, buffer?: Buffer): Buffer {
    if (!buffer) {
      throw new Error('buffer required');
    }
    return buffer;
  }

  override async readDataAsync(_options: TextureReadOptions = {}): Promise<ArrayBuffer> {
    throw new Error(
      `${this} readDataAsync is deprecated; use readBuffer() with an explicit destination buffer or DynamicTexture.readAsync()`
    );
  }

  override writeBuffer(buffer: Buffer, options: TextureWriteOptions = {}) {
    // ignore
  }

  override writeData(
    data: ArrayBuffer | SharedArrayBuffer | ArrayBufferView,
    options: TextureWriteOptions = {}
  ): void {
    // ignore
  }
}
