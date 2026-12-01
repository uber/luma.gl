// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders';
import type {Device} from '@luma.gl/core/api';

import type {PickingBindings, PickingProps, PickingUniforms} from './picking-uniforms';
import {pickingUniforms} from './picking-uniforms';
import {picking as colorPicking} from './color-picking';
import {picking as indexColorPicking} from './index-color-picking';
import {picking as indexPicking} from './index-picking';
import {supportsIndexPicking} from './picking-manager';

/**
 * Unified object-picking shader module.
 * Uses color picking on GLSL/WebGL paths and index picking on WGSL/WebGPU paths.
 */
export const picking = {
  ...pickingUniforms,
  name: 'picking',
  source: indexPicking.source,
  vs: colorPicking.vs,
  fs: colorPicking.fs
} as const satisfies ShaderModule<PickingProps, PickingUniforms, PickingBindings>;

/** Returns the object-index picking shader module supported by this device. */
export function getIndexPickingModule(device: Device): typeof indexPicking {
  return (supportsIndexPicking(device) ? indexPicking : indexColorPicking) as typeof indexPicking;
}
