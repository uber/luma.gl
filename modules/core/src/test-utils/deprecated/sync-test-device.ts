// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {CanvasContextProps} from '@luma.gl/core/api';
import {WebGLDevice} from '@luma.gl/core/webgl';

const DEFAULT_CANVAS_CONTEXT_PROPS: CanvasContextProps = {
  width: 1,
  height: 1
};

/**
 * Create a test WebGLDevice
 * @note This WebGL Device is create synchronously and can be used directly but will not have WebGL debugging initialized
 * @deprecated Use getWebGLTestDevice().
 */
export function createTestDevice(): WebGLDevice | null {
  if (cachedWebglDevice) {
    return cachedWebglDevice;
  }

  if (
    typeof navigator === 'undefined' ||
    typeof document === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined'
  ) {
    return null;
  }

  try {
    // TODO - We do not use luma.createDevice since createTestDevice currently expect WebGL context to be created synchronously
    cachedWebglDevice = new WebGLDevice({createCanvasContext: DEFAULT_CANVAS_CONTEXT_PROPS});
    return cachedWebglDevice;
  } catch (error) {
    // biome-ignore lint/suspicious/noConsole: synchronous test-device creation reports setup failures to stderr.
    console.error(`Failed to created device: ${(error as Error).message}`);
    // biome-ignore lint/suspicious/noDebugger: explicit debug break for synchronous test-device failures.
    debugger;
    return null;
  }
}

/**
 * A pre-created WebGLDevice
 * @note This WebGL Device is create synchronously and can be used directly but will not have WebGL debugging initialized
 * @deprecated Use getWebGLTestDevice().
 */
let cachedWebglDevice: WebGLDevice | null = null;

export const webglDevice = createTestDevice();
