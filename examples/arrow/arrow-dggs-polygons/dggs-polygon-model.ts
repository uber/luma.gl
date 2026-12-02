// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';
import {Model, ShaderInputs} from '@luma.gl/engine/api';
import {DGGS_PATH_SOURCE, dggsViewport} from './dggs-polygon-model-shaders';

export type DggsPolygonShaderInputs = ShaderInputs<{
  dggsViewport: typeof dggsViewport.props;
}>;

export function createDggsPolygonShaderInputs(): DggsPolygonShaderInputs {
  return new ShaderInputs<{dggsViewport: typeof dggsViewport.props}>({
    dggsViewport
  });
}

/** Coordinates in the projected viewport's world units, preserving its latitude clamp. */
export function projectDggsViewportCenter([longitude, latitude]: [number, number]): [
  number,
  number
] {
  const clampedLatitude = (Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180;
  return [longitude / 180, Math.asinh(Math.tan(clampedLatitude)) / Math.PI];
}

export function createDggsPolygonPathModel(
  device: Device,
  shaderInputs: DggsPolygonShaderInputs
): Model {
  return new Model(device, {
    id: 'arrow-dggs-polygons',
    source: DGGS_PATH_SOURCE,
    shaderInputs,
    topology: 'line-list',
    vertexCount: 2,
    isInstanced: true,
    parameters: {
      depthWriteEnabled: false,
      blend: true,
      blendColorOperation: 'add',
      blendAlphaOperation: 'add',
      blendColorSrcFactor: 'src-alpha',
      blendColorDstFactor: 'one-minus-src-alpha',
      blendAlphaSrcFactor: 'one',
      blendAlphaDstFactor: 'one-minus-src-alpha'
    }
  });
}
