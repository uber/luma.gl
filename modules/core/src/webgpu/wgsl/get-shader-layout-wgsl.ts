// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderLayout} from '../../api/index';
import {
  scanWGSLInterface,
  type ScanWGSLInterfaceOptions
} from '../../api/adapter-utils/wgsl-interface-scan';

export type {ScanWGSLInterfaceOptions};

/**
 * Scans the pipeline interface needed to create a WebGPU shader layout.
 * Returns `null` when the interface is ambiguous or uses unsupported syntax.
 */
export function getShaderLayoutFromWGSL(
  source: string,
  options: ScanWGSLInterfaceOptions = {}
): ShaderLayout | null {
  return scanWGSLInterface(source, options);
}
