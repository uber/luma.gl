// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Texture} from '@luma.gl/core';
import {WebGPUBuffer, WebGPUDevice, WebGPUTexture} from '@luma.gl/core/webgpu';
import {commands} from 'vitest/browser';

/** Opt-in output directory under the repository's ignored Vitest artifacts. */
export const REPLAY_DIRECTORY = '.vitest/screen-space-effects-replay';

/** Pads a frame number so a lexical listing preserves replay order. */
export function frameName(frame: number): string {
  return String(frame).padStart(3, '0');
}

/** Writes a tightly packed binary artifact through Vitest's browser file API. */
export async function writeReplayBytes(path: string, bytes: Uint8Array): Promise<void> {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  await commands.writeFile(`${REPLAY_DIRECTORY}/${path}`, btoa(binary), 'base64');
}

/** Copies logical rows without including WebGPU readback alignment bytes. */
export function packReplayRows(
  bytes: Uint8Array,
  width: number,
  height: number,
  bytesPerRow: number
): Uint8Array<ArrayBuffer> {
  const rowSize = width * 4;
  const packed = new Uint8Array(height * rowSize);
  for (let row = 0; row < height; row++) {
    packed.set(bytes.subarray(row * bytesPerRow, row * bytesPerRow + rowSize), row * rowSize);
  }
  return packed;
}

/** Exports one frame as color, packed normals/roughness, motion, and hardware depth planes. */
export async function captureReplayFrame(
  frame: number,
  textures: readonly [Texture, Texture, Texture, Texture]
): Promise<string> {
  const [{width, height, device}] = textures;
  if (!(device instanceof WebGPUDevice)) throw new Error('Replay capture requires WebGPU');
  const layout = textures[0].computeMemoryLayout();
  const readbacks = textures.map(() =>
    device.createBuffer({byteLength: layout.byteLength, usage: Buffer.COPY_DST | Buffer.MAP_READ})
  );
  const encoder = device.createCommandEncoder();
  try {
    for (const [index, sourceTexture] of textures.entries()) {
      const destinationBuffer = readbacks[index];
      if (index === 3) {
        // The portable copy path accepts color only. WebGPU can copy depth32float directly.
        if (
          !(sourceTexture instanceof WebGPUTexture && destinationBuffer instanceof WebGPUBuffer)
        ) {
          throw new Error('Expected native WebGPU depth and readback handles');
        }
        encoder.handle.copyTextureToBuffer(
          {texture: sourceTexture.handle, aspect: 'depth-only'},
          {buffer: destinationBuffer.handle, bytesPerRow: layout.bytesPerRow},
          {width, height}
        );
      } else {
        encoder.copyTextureToBuffer({
          sourceTexture,
          destinationBuffer,
          bytesPerRow: layout.bytesPerRow,
          width,
          height
        });
      }
    }
    device.submit(encoder.finish());
    const planes = await Promise.all(readbacks.map(buffer => buffer.readAsync()));
    const frameBytes = new Uint8Array(width * height * 16);
    for (const [index, plane] of planes.entries()) {
      frameBytes.set(
        packReplayRows(plane, width, height, layout.bytesPerRow),
        width * height * index * 4
      );
    }
    await writeReplayBytes(`inputs/${frameName(frame)}.bin`, frameBytes);
    return await hashReplayBytes(frameBytes);
  } finally {
    encoder.destroy();
    for (const readback of readbacks) readback.destroy();
  }
}

/** Writes one manifest or result sidecar into the replay directory. */
export async function writeReplayJson(path: string, value: unknown): Promise<void> {
  await commands.writeFile(`${REPLAY_DIRECTORY}/${path}`, JSON.stringify(value, null, 2) + '\n');
}

/** Writes and fingerprints the exact scene manifest, including the camera matrices. */
export async function writeReplayManifest(value: unknown): Promise<string> {
  const content = JSON.stringify(value, null, 2) + '\n';
  await commands.writeFile(`${REPLAY_DIRECTORY}/scene.json`, content);
  return hashReplayBytes(new TextEncoder().encode(content));
}

async function hashReplayBytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
