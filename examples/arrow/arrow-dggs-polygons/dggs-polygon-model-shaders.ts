// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '@luma.gl/shaders/assembler';

export type DggsViewportUniforms = {
  center: [number, number];
  scale: number;
  aspect: number;
  color: [number, number, number, number];
  verticesPerCell: number;
};

export const dggsViewport: ShaderModule<DggsViewportUniforms> = {
  name: 'dggsViewport',
  uniformTypes: {
    center: 'vec2<f32>',
    scale: 'f32',
    aspect: 'f32',
    color: 'vec4<f32>',
    verticesPerCell: 'u32'
  }
};

export const DGGS_PATH_SOURCE = /* wgsl */ `\
@group(0) @binding(auto) var<storage, read> vertices: array<vec2f>;
@group(0) @binding(auto) var<storage, read> vertexCounts: array<u32>;

struct DggsViewportUniforms {
  center: vec2f,
  scale: f32,
  aspect: f32,
  color: vec4f,
  verticesPerCell: u32,
};

@group(0) @binding(auto) var<uniform> dggsViewport: DggsViewportUniforms;

@vertex
fn vertexMain(
  @builtin(vertex_index) endpoint: u32,
  @builtin(instance_index) instanceIndex: u32
) -> @builtin(position) vec4f {
  let segmentsPerCell = dggsViewport.verticesPerCell - 1u;
  let cellRow = instanceIndex / segmentsPerCell;
  let segment = instanceIndex % segmentsPerCell;
  // Cell rows stay in source order, including rows with no valid boundary.
  if (segment + 1u >= vertexCounts[cellRow]) {
    return vec4f(2.0, 2.0, 0.0, 1.0);
  }
  let pointIndex = cellRow * dggsViewport.verticesPerCell + segment + endpoint;
  let point = (vertices[pointIndex] - dggsViewport.center) * dggsViewport.scale;
  return vec4f(point.x / max(dggsViewport.aspect, 0.2), point.y, 0.0, 1.0);
}

@fragment
fn fragmentMain() -> @location(0) vec4f {
  return dggsViewport.color;
}
`;
