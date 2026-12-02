// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Buffer, CommandEncoder, Device} from '@luma.gl/core/api';
import {GPUGraphFrame} from '@luma.gl/graph/gpu-graph';

/** Keeps renderer allocations live through a caller-owned submission decision. */
export class SplatFrameRecording {
  private pending = false;

  assertIdle(): void {
    if (this.pending) throw new Error('Splat renderer has a pending graph frame');
  }

  record<Result>(
    target: CommandEncoder | GPUGraphFrame,
    device: Device,
    discard: () => void,
    encode: (encoder: CommandEncoder, uploadEncoder?: CommandEncoder) => Result
  ): Result {
    this.assertIdle();
    if (!(target instanceof GPUGraphFrame)) return encode(target);

    if (target.device !== device) throw new Error('Splat graph frame belongs to another device');
    target.attachHistory(submitted => {
      this.pending = false;
      if (!submitted) discard();
    });
    this.pending = true;
    try {
      return encode(target.commandEncoder, target.commandEncoder);
    } catch (error) {
      target.fail();
      throw error;
    }
  }
}

/** Include uploads in the submission decision when recording into a graph frame. */
export function writeSplatBuffer(
  buffer: Buffer,
  data: ArrayBufferView,
  uploadEncoder?: CommandEncoder,
  byteOffset = 0
): void {
  if (uploadEncoder) {
    buffer.device.writeBufferViaCommandEncoder(uploadEncoder, buffer, data, byteOffset);
  } else {
    buffer.write(data, byteOffset);
  }
}
