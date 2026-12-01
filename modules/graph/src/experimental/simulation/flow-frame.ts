// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Buffer, CommandEncoder} from '@luma.gl/core/api';
import {GPUGraphFrame, type GPUCommandGraphEncoding} from '../../gpu-core/index';

/** Particle buffers available to downstream work in the same frame. */
export type FlowGraphStep = Readonly<{
  encoding: GPUCommandGraphEncoding;
  output: Buffer;
  previous: Buffer;
}>;

/** Reserves a controller's alternating buffers until its frame is submitted or discarded. */
export class FlowFramePublication {
  private pending = false;

  assertIdle(): void {
    if (this.pending) throw new Error('A flow step is already pending in a graph frame');
  }

  record(
    target: CommandEncoder | GPUGraphFrame,
    output: Buffer,
    previous: Buffer,
    publish: () => void,
    encode: (encoder: CommandEncoder) => GPUCommandGraphEncoding
  ): FlowGraphStep | GPUCommandGraphEncoding {
    this.assertIdle();
    if (!(target instanceof GPUGraphFrame)) {
      const encoding = encode(target);
      publish();
      return encoding;
    }

    if (target.device !== output.device) throw new Error('Flow frame belongs to another device');
    target.attachHistory(submitted => {
      this.pending = false;
      if (submitted) publish();
    });
    this.pending = true;
    try {
      return {encoding: encode(target.commandEncoder), output, previous};
    } catch (error) {
      target.fail();
      throw error;
    }
  }
}
