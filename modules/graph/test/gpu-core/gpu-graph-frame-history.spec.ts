// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, Texture} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUGraphFrame, GPUGraphFrameHistory} from '../../src/gpu-core/gpu-graph-frame-history';
import {GPUTextureHistory} from '../../src/gpu-core/gpu-texture-history';
import {expect, test, vi} from 'vitest';

test.for([
  {hasHistory: true, throwsSynchronously: false},
  {hasHistory: false, throwsSynchronously: false},
  {hasHistory: true, throwsSynchronously: true}
])('checked frame rejection preserves history ($hasHistory) with synchronous throw ($throwsSynchronously)', async ({
  hasHistory,
  throwsSynchronously
}, {skip}) => {
  const testDevice = await getWebGPUTestDevice();
  if (!testDevice) return skip();
  const device = testDevice;

  const textures = new GPUTextureHistory(device, {
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    usage: Texture.COPY_SRC | Texture.COPY_DST
  });
  const history = new GPUGraphFrameHistory(
    device,
    [{history: textures, previous: 'previous', current: 'current'}],
    {pixel: 0}
  );
  const readback = device.createBuffer({byteLength: 4, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  const queue = device.handle.queue;
  const waitForCompletion = vi.spyOn(queue, 'onSubmittedWorkDone');
  const submit = vi.spyOn(queue, 'submit');

  function recordFrame(pixel: number) {
    const frame = new GPUGraphFrame(device.createCommandEncoder());
    const bindings = history.beginFrame(frame, {pixel});
    const source = device.createBuffer({
      data: new Uint8Array([pixel, 0, 0, 255]),
      usage: Buffer.COPY_SRC
    });
    frame.commandEncoder.copyBufferToTexture({
      sourceBuffer: source,
      destinationTexture: bindings.textures.current,
      bytesPerRow: 256,
      rowsPerImage: 1,
      size: [1, 1, 1]
    });
    return {frame, bindings, source};
  }

  async function expectHistoryPixel(pixel: number) {
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({
      sourceTexture: textures.previousTexture,
      destinationBuffer: readback,
      width: 1,
      height: 1,
      bytesPerRow: 256
    });
    device.submit(encoder.finish());
    expect(Array.from(await readback.readAsync())).toEqual([pixel, 0, 0, 255]);
  }

  try {
    if (hasHistory) {
      const {frame, source} = recordFrame(1);
      try {
        await frame.submitChecked();
      } finally {
        source.destroy();
      }
    }
    const previous = textures.previousTexture;
    const previousPixel = hasHistory ? 1 : 0;
    const rejected = recordFrame(2);
    const submitException = new Error('queue.submit failed');
    if (throwsSynchronously) {
      submit.mockImplementationOnce(() => {
        throw submitException;
      });
    }
    // The copy was recorded with a live buffer. WebGPU rejects its use at queue submission.
    rejected.source.destroy();
    expect(rejected.bindings.valid).toBe(hasHistory);
    const validation = rejected.frame.submitChecked();
    rejected.frame.complete();
    expect(history.previousState.pixel).toBe(previousPixel);
    expect(textures.previousTexture).toBe(previous);
    if (throwsSynchronously) {
      await expect(validation).rejects.toBe(submitException);
    } else {
      await expect(validation).rejects.toBeInstanceOf(GPUValidationError);
    }

    expect(history.previousState.pixel).toBe(previousPixel);
    expect(textures.previousTexture).toBe(previous);
    if (hasHistory) await expectHistoryPixel(previousPixel);

    const accepted = recordFrame(3);
    try {
      expect(accepted.bindings.valid).toBe(hasHistory);
      expect(accepted.bindings.previousState.pixel).toBe(previousPixel);
      expect(accepted.bindings.textures.previous).toBe(previous);
      const submissionCount = submit.mock.calls.length;
      const acceptance = accepted.frame.submitChecked();
      accepted.frame.complete();
      expect(history.previousState.pixel).toBe(previousPixel);
      expect(textures.previousTexture).toBe(previous);
      await acceptance;
      accepted.frame.complete();
      expect(submit.mock.calls).toHaveLength(submissionCount + 1);
      expect(waitForCompletion).not.toHaveBeenCalled();
      expect(history.previousState.pixel).toBe(3);
      expect(textures.previousTexture).toBe(accepted.bindings.textures.current);
      await expectHistoryPixel(3);
    } finally {
      accepted.source.destroy();
    }
  } finally {
    submit.mockRestore();
    waitForCompletion.mockRestore();
    readback.destroy();
    textures.destroy();
  }
});
