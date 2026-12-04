// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ResolvedTextureProps} from '../../../api/adapter/resources/texture';
import {
  type TextureViewProps,
  type CopyElementImageOptions,
  type CopyExternalImageOptions,
  type TextureReadOptions,
  type TextureWriteOptions,
  Buffer,
  Texture,
  log
} from '../../../api/index';

import {getWebGPUTextureFormat} from '../helpers/convert-texture-format';
import type {WebGPUDevice} from '../webgpu-device';
import {WebGPUSampler, type WebGPUSamplerProps} from './webgpu-sampler';
import {WebGPUTextureView, type WebGPUTextureViewProps} from './webgpu-texture-view';
import {WebGPUBuffer} from './webgpu-buffer';

import {getTextureBytesPerRow} from '../../../shadertypes/texture-types/texture-format-decoder';

// Each active upload owns its scratch object, including during nested calls.
const textureWriteOptionsPool: Required<TextureWriteOptions>[] = [];
const emptyTextureWriteOptions: TextureWriteOptions = Object.freeze({});

/** WebGPU implementation of the luma.gl core Texture resource */
export class WebGPUTexture extends Texture {
  readonly device: WebGPUDevice;
  readonly handle: GPUTexture;
  sampler: WebGPUSampler;
  view: WebGPUTextureView;
  private _allocatedByteLength: number = 0;

  constructor(device: WebGPUDevice, props: ResolvedTextureProps) {
    // WebGPU buffer copies use 256-byte row alignment. queue.writeTexture() can use tightly packed rows.
    super(device, props, {byteAlignment: 256});
    this.device = device;

    if (props.sampler instanceof WebGPUSampler) {
      this.sampler = props.sampler;
    } else if (props.sampler === undefined) {
      this.sampler = this.device.getDefaultSampler();
    } else {
      this.sampler = new WebGPUSampler(this.device, (props.sampler as WebGPUSamplerProps) || {});
      this.attachResource(this.sampler);
    }

    this.device.pushErrorScope('out-of-memory');
    this.device.pushErrorScope('validation');

    const suppliedHandle = this.props.handle as GPUTexture | undefined;
    this.handle =
      suppliedHandle ||
      this.device.handle.createTexture({
        label: this.id,
        size: {
          width: this.width,
          height: this.height,
          depthOrArrayLayers: this.depth
        },
        usage: this.props.usage || Texture.TEXTURE | Texture.COPY_DST,
        dimension: this.baseDimension,
        // Compatibility mode only binds views that match this dimension (e.g. cube maps)
        textureBindingViewDimension: this.dimension,
        format: getWebGPUTextureFormat(this.format),
        mipLevelCount: this.mipLevels,
        sampleCount: this.props.samples
      });
    this.device.popErrorScope((error: GPUError) => {
      this.device.reportError(new Error(`${this} constructor: ${error.message}`), this)();
      this.device.debug();
    });
    this.device.popErrorScope((error: GPUError) => {
      this.device.reportError(new Error(`${this} out of memory: ${error.message}`), this)();
      this.device.debug();
    });

    if (this.props.handle) {
      if (!this.isHandleBorrowed) {
        this.handle.label ||= this.id;
      }
      // @ts-expect-error readonly
      this.width = this.handle.width;
      // @ts-expect-error readonly
      this.height = this.handle.height;
    }

    const {handle: _textureHandle, ...textureProps} = this.props;
    const {handle: _viewHandle, ...textureViewProps} = this.props.view || {};
    this.view = new WebGPUTextureView(this.device, {
      ...textureProps,
      ...textureViewProps,
      texture: this,
      mipLevelCount: this.props.view?.mipLevelCount ?? this.mipLevels,
      // Note: arrayLayerCount controls the view of array textures, but does not apply to 3d texture depths
      arrayLayerCount:
        this.props.view?.arrayLayerCount ?? (this.dimension !== '3d' ? this.depth : 1)
    });
    this.attachResource(this.view);

    // Set initial data
    // Texture base class strips out the data prop from this.props, so we need to handle it here
    this._initializeData(props.data);

    this._allocatedByteLength = this.getAllocatedByteLength();

    if (!this.props.handle) {
      this.trackAllocatedMemory(this._allocatedByteLength, 'Texture');
    } else {
      this.trackReferencedMemory(this._allocatedByteLength, 'Texture');
    }
  }

  protected override destroyHandle(): void {
    if (!this.props.handle && this.handle) {
      this.handle.destroy();
    }

    // @ts-expect-error readonly
    this.handle = null;
  }

  createView(props: TextureViewProps): WebGPUTextureView {
    return new WebGPUTextureView(this.device, {
      ...(props as WebGPUTextureViewProps),
      texture: this
    });
  }

  copyExternalImage(options_: CopyExternalImageOptions): {width: number; height: number} {
    const options = this._normalizeCopyExternalImageOptions(options_);

    // Chromium's software WebGPU adapters can accept an external-image copy and then lose the
    // device asynchronously. Use the deterministic CPU upload for supported RGBA8 images before
    // issuing that unstable queue operation; hardware adapters retain the native fast path.
    if (this.device.info.gpuType === 'cpu' && this._copyExternalImageData(options)) {
      return {width: options.width, height: options.height};
    }

    this.device.pushErrorScope('validation');
    try {
      this.device.handle.queue.copyExternalImageToTexture(
        // source: GPUImageCopyExternalImage
        {
          source: options.image,
          origin: [options.sourceX, options.sourceY],
          flipY: options.flipY
        },
        // destination: GPUImageCopyTextureTagged
        {
          texture: this.handle,
          origin: [options.x, options.y, options.z],
          mipLevel: options.mipLevel,
          aspect: options.aspect,
          colorSpace: options.colorSpace,
          premultipliedAlpha: options.premultipliedAlpha
        },
        // copySize: GPUExtent3D
        [options.width, options.height, options.depth] // depth is always 1 for 2D textures
      );
    } catch (error) {
      // Chromium can reject ImageBitmap uploads on software WebGPU adapters. Preserve the native
      // path for normal devices, but fall back to a CPU upload for the common RGBA8 case.
      this.device.popErrorScope(() => {});
      if (!(error instanceof TypeError) || !this._copyExternalImageData(options)) {
        throw error;
      }
      return {width: options.width, height: options.height};
    }
    this.device.popErrorScope((error: GPUError) => {
      this.device.reportError(new Error(`copyExternalImage: ${error.message}`), this)();
      this.device.debug();
    });

    // TODO - should these be clipped to the texture size minus x,y,z?
    return {width: options.width, height: options.height};
  }

  private _copyExternalImageData(options: Required<CopyExternalImageOptions>): boolean {
    if (
      (this.format !== 'rgba8unorm' && this.format !== 'rgba8unorm-srgb') ||
      options.depth !== 1 ||
      options.aspect !== 'all'
    ) {
      return false;
    }

    const data = getExternalImageData(options);
    if (!data) {
      return false;
    }

    this.writeData(data, {
      x: options.x,
      y: options.y,
      z: options.z,
      width: options.width,
      height: options.height,
      depthOrArrayLayers: 1,
      mipLevel: options.mipLevel,
      aspect: options.aspect
    });
    return true;
  }

  copyElementImage(options_: CopyElementImageOptions): {width: number; height: number} {
    const options = this._normalizeCopyElementImageOptions(options_);
    const queue = this.device.handle.queue as GPUQueue & {
      copyElementImageToTexture?: (
        source: {
          source: Element;
          sx?: number;
          sy?: number;
          swidth?: number;
          sheight?: number;
        },
        destination: {
          destination: GPUImageCopyTextureTagged;
          width?: number;
          height?: number;
        }
      ) => void;
    };

    if (typeof queue.copyElementImageToTexture !== 'function') {
      throw new Error(`${this} copyElementImage is not supported by this WebGPU implementation`);
    }

    this.device.pushErrorScope('validation');
    queue.copyElementImageToTexture(
      {
        source: options.element,
        sx: options.sourceX,
        sy: options.sourceY,
        swidth: options.sourceWidth ?? options.width,
        sheight: options.sourceHeight ?? options.height
      },
      {
        destination: {
          texture: this.handle,
          origin: [options.x, options.y, options.z],
          mipLevel: options.mipLevel,
          aspect: options.aspect,
          colorSpace: options.colorSpace,
          premultipliedAlpha: options.premultipliedAlpha
        },
        width: options.width,
        height: options.height
      }
    );
    this.device.popErrorScope((error: GPUError) => {
      this.device.reportError(new Error(`copyElementImage: ${error.message}`), this)();
      this.device.debug();
    });

    return {width: options.width, height: options.height};
  }

  override generateMipmapsWebGL(): void {
    log.warn(`${this}: generateMipmaps not supported in WebGPU`)();
  }

  getImageDataLayout(options: TextureReadOptions): {
    byteLength: number;
    bytesPerRow: number;
    rowsPerImage: number;
  } {
    return {
      byteLength: 0,
      bytesPerRow: 0,
      rowsPerImage: 0
    };
  }

  override readBuffer(
    options: TextureReadOptions & {byteOffset?: number} = {},
    buffer?: Buffer
  ): Buffer {
    if (!buffer) {
      throw new Error(`${this} readBuffer requires a destination buffer`);
    }
    const {x, y, z, width, height, depthOrArrayLayers, mipLevel, aspect} =
      this._getSupportedColorReadOptions(options);
    const byteOffset = options.byteOffset ?? 0;

    const layout = this.computeMemoryLayout({width, height, depthOrArrayLayers, mipLevel});

    const {byteLength} = layout;

    if (buffer.byteLength < byteOffset + byteLength) {
      throw new Error(
        `${this} readBuffer target is too small (${buffer.byteLength} < ${byteOffset + byteLength})`
      );
    }

    const gpuDevice = this.device.handle;
    this.device.pushErrorScope('validation');
    const commandEncoder = gpuDevice.createCommandEncoder();
    this.copyToBuffer(
      commandEncoder,
      {x, y, z, width, height, depthOrArrayLayers, mipLevel, aspect, byteOffset},
      buffer
    );

    const commandBuffer = commandEncoder.finish();
    this.device.handle.queue.submit([commandBuffer]);
    this.device.popErrorScope((error: GPUError) => {
      this.device.reportError(new Error(`${this} readBuffer: ${error.message}`), this)();
      this.device.debug();
    });

    return buffer;
  }

  override async readDataAsync(options: TextureReadOptions = {}): Promise<ArrayBuffer> {
    throw new Error(
      `${this} readDataAsync is deprecated; use readBuffer() with an explicit destination buffer or DynamicTexture.readAsync()`
    );
  }

  copyToBuffer(
    commandEncoder: GPUCommandEncoder,
    options: TextureReadOptions & {
      byteOffset?: number;
      bytesPerRow?: number;
      rowsPerImage?: number;
    } = {},
    buffer: Buffer
  ): void {
    const {
      byteOffset = 0,
      bytesPerRow: requestedBytesPerRow,
      rowsPerImage: requestedRowsPerImage,
      ...textureReadOptions
    } = options;
    const {x, y, z, width, height, depthOrArrayLayers, mipLevel, aspect} =
      this._getSupportedColorReadOptions(textureReadOptions);
    const layout = this.computeMemoryLayout({width, height, depthOrArrayLayers, mipLevel});
    const effectiveBytesPerRow = requestedBytesPerRow ?? layout.bytesPerRow;
    const effectiveRowsPerImage = requestedRowsPerImage ?? layout.rowsPerImage;
    const webgpuBuffer = buffer as WebGPUBuffer;

    commandEncoder.copyTextureToBuffer(
      {
        texture: this.handle,
        origin: {x, y, z},
        mipLevel,
        aspect
      },
      {
        buffer: webgpuBuffer.handle,
        offset: byteOffset,
        bytesPerRow: effectiveBytesPerRow,
        rowsPerImage: effectiveRowsPerImage
      },
      {
        width,
        height,
        depthOrArrayLayers
      }
    );
  }

  override writeBuffer(buffer: Buffer, options_: TextureWriteOptions = emptyTextureWriteOptions) {
    const scratchOptions = textureWriteOptionsPool.pop() || ({} as Required<TextureWriteOptions>);
    try {
      const options = this._normalizeTextureWriteOptions(options_, scratchOptions);
      const {
        x,
        y,
        z,
        width,
        height,
        depthOrArrayLayers,
        mipLevel,
        aspect,
        byteOffset,
        bytesPerRow,
        rowsPerImage
      } = options;

      const gpuDevice = this.device.handle;

      this.device.pushErrorScope('validation');
      const commandEncoder = gpuDevice.createCommandEncoder();
      commandEncoder.copyBufferToTexture(
        {
          buffer: buffer.handle as GPUBuffer,
          offset: byteOffset,
          bytesPerRow,
          rowsPerImage
        },
        {
          texture: this.handle,
          origin: {x, y, z},
          mipLevel,
          aspect
        },
        {width, height, depthOrArrayLayers}
      );
      const commandBuffer = commandEncoder.finish();
      this.device.handle.queue.submit([commandBuffer]);
      this.device.popErrorScope((error: GPUError) => {
        this.device.reportError(new Error(`${this} writeBuffer: ${error.message}`), this)();
        this.device.debug();
      });
    } finally {
      textureWriteOptionsPool.push(scratchOptions);
    }
  }

  override writeData(
    data: ArrayBuffer | SharedArrayBuffer | ArrayBufferView,
    options_: TextureWriteOptions = emptyTextureWriteOptions
  ): void {
    const scratchOptions = textureWriteOptionsPool.pop() || ({} as Required<TextureWriteOptions>);
    try {
      const device = this.device;
      const options = this._normalizeTextureWriteOptions(options_, scratchOptions);
      const {x, y, z, width, height, depthOrArrayLayers, mipLevel, aspect, byteOffset} = options;
      const source = data as GPUAllowSharedBufferSource;
      const formatInfo = this.device.getTextureFormatInfo(this.format);
      // queue.writeTexture() defaults to tightly packed rows, unlike WebGPU buffer copy paths.
      const bytesPerRow = options_.bytesPerRow ?? getTextureBytesPerRow(formatInfo, width, 1);
      const rowsPerImage =
        options_.rowsPerImage ??
        (formatInfo.compressed ? Math.ceil(height / (formatInfo.blockHeight ?? 1)) : height);
      let copyWidth = width;
      let copyHeight = height;

      if (formatInfo.compressed) {
        const blockWidth = formatInfo.blockWidth || 1;
        const blockHeight = formatInfo.blockHeight || 1;
        copyWidth = Math.ceil(width / blockWidth) * blockWidth;
        copyHeight = Math.ceil(height / blockHeight) * blockHeight;
      }

      this.device.pushErrorScope('validation');
      device.handle.queue.writeTexture(
        {
          texture: this.handle,
          mipLevel,
          aspect,
          origin: {x, y, z}
        },
        source,
        {
          offset: byteOffset,
          bytesPerRow,
          rowsPerImage
        },
        {width: copyWidth, height: copyHeight, depthOrArrayLayers}
      );
      this.device.popErrorScope((error: GPUError) => {
        this.device.reportError(new Error(`${this} writeData: ${error.message}`), this)();
        this.device.debug();
      });
    } finally {
      textureWriteOptionsPool.push(scratchOptions);
    }
  }

  /**
   * Internal-only hook for the cached CanvasContext/PresentationContext swapchain path.
   * Rebinds this handle-backed texture wrapper to the current per-frame canvas texture
   * without allocating a new luma.gl Texture or TextureView wrapper.
   */
  _reinitialize(handle: GPUTexture, props?: Partial<ResolvedTextureProps>): void {
    const nextWidth = props?.width ?? handle.width ?? this.width;
    const nextHeight = props?.height ?? handle.height ?? this.height;
    const nextDepth = props?.depth ?? this.depth;
    const nextFormat = props?.format ?? this.format;
    const allocationMayHaveChanged =
      nextWidth !== this.width ||
      nextHeight !== this.height ||
      nextDepth !== this.depth ||
      nextFormat !== this.format;
    if (!this.isHandleBorrowed) {
      handle.label ||= this.id;
    }

    // @ts-expect-error readonly
    this.handle = handle;
    // @ts-expect-error readonly
    this.width = nextWidth;
    // @ts-expect-error readonly
    this.height = nextHeight;

    if (props?.depth !== undefined) {
      // @ts-expect-error readonly
      this.depth = nextDepth;
    }
    if (props?.format !== undefined) {
      // @ts-expect-error readonly
      this.format = nextFormat;
    }

    this.props.handle = handle;
    if (props?.width !== undefined) {
      this.props.width = props.width;
    }
    if (props?.height !== undefined) {
      this.props.height = props.height;
    }
    if (props?.depth !== undefined) {
      this.props.depth = props.depth;
    }
    if (props?.format !== undefined) {
      this.props.format = props.format;
    }

    if (allocationMayHaveChanged) {
      const nextAllocation = this.getAllocatedByteLength();
      if (nextAllocation !== this._allocatedByteLength) {
        this._allocatedByteLength = nextAllocation;
        this.trackReferencedMemory(nextAllocation, 'Texture');
      }
    }
    this.view._reinitialize(this);
  }
}

function getExternalImageData(
  options: Required<CopyExternalImageOptions>
): Uint8ClampedArray | null {
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(options.width, options.height)
      : typeof document !== 'undefined'
        ? document.createElement('canvas')
        : null;
  if (!canvas) {
    return null;
  }
  canvas.width = options.width;
  canvas.height = options.height;

  const context = canvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!context) {
    return null;
  }

  try {
    if (typeof ImageData !== 'undefined' && options.image instanceof ImageData) {
      context.putImageData(options.image, -options.sourceX, -options.sourceY);
    } else {
      context.drawImage(
        options.image as CanvasImageSource,
        options.sourceX,
        options.sourceY,
        options.width,
        options.height,
        0,
        0,
        options.width,
        options.height
      );
    }
    const data = context.getImageData(0, 0, options.width, options.height).data;
    if (options.flipY) {
      const bytesPerRow = options.width * 4;
      const row = new Uint8ClampedArray(bytesPerRow);
      for (let top = 0, bottom = options.height - 1; top < bottom; top++, bottom--) {
        const topOffset = top * bytesPerRow;
        const bottomOffset = bottom * bytesPerRow;
        row.set(data.subarray(topOffset, topOffset + bytesPerRow));
        data.copyWithin(topOffset, bottomOffset, bottomOffset + bytesPerRow);
        data.set(row, bottomOffset);
      }
    }
    if (options.premultipliedAlpha) {
      premultiplyAlpha(data);
    }
    return data;
  } catch {
    return null;
  }
}

function premultiplyAlpha(data: Uint8ClampedArray): void {
  for (let index = 0; index < data.length; index += 4) {
    const alpha = data[index + 3] / 255;
    data[index] *= alpha;
    data[index + 1] *= alpha;
    data[index + 2] *= alpha;
  }
}
