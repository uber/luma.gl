// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';
import type {ShaderModule} from '@luma.gl/shaders/api';
import {Matrix4} from '@math.gl/core/matrix';
import {Model} from '../../api/model/model';
import {createSpinnerGeometry} from './spinner-geometry';

type SpinnerUniforms = {rotation: Matrix4; viewProjection: Matrix4};
const spinner = {
  name: 'spinner',
  uniformTypes: {rotation: 'mat4x4<f32>', viewProjection: 'mat4x4<f32>'}
} as const satisfies ShaderModule<SpinnerUniforms, SpinnerUniforms>;

const source = /* wgsl */ `
struct SpinnerUniforms { rotation: mat4x4<f32>, viewProjection: mat4x4<f32> };
@group(0) @binding(auto) var<uniform> spinner: SpinnerUniforms;
struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) normal: vec3<f32>,
  @location(1) color: vec3<f32>
};
@vertex fn vertexMain(@location(0) positions: vec3<f32>, @location(1) normals: vec3<f32>, @location(2) colors: vec3<f32>) -> VertexOut {
  return VertexOut(spinner.viewProjection * spinner.rotation * vec4<f32>(positions, 1.0),
    (spinner.rotation * vec4<f32>(normals, 0.0)).xyz, colors);
}
@fragment fn fragmentMain(input: VertexOut) -> @location(0) vec4<f32> {
  let normal = normalize(input.normal);
  let reflected = reflect(vec3<f32>(0.0, 0.0, -1.0), normal);
  let sky = smoothstep(-0.35, 0.72, reflected.y);
  let strip = 1.0 - smoothstep(0.05, 0.26, abs(reflected.y + 0.32 * reflected.x + 0.48));
  let softbox = smoothstep(0.62, 0.98, dot(reflected, vec3<f32>(-0.64, 0.48, 0.60)));
  return vec4<f32>(input.color * (0.19 + 0.56 * sky + 0.65 * strip) + vec3<f32>(0.35 * softbox), 1.0);
}`;

const vs = /* glsl */ `#version 300 es
layout(location=0) in vec3 positions;
layout(location=1) in vec3 normals;
layout(location=2) in vec3 colors;
layout(std140) uniform spinnerUniforms { mat4 rotation; mat4 viewProjection; } spinner;
out vec3 surfaceNormal;
out vec3 surfaceColor;
void main() {
  gl_Position = spinner.viewProjection * spinner.rotation * vec4(positions, 1.0);
  surfaceNormal = mat3(spinner.rotation) * normals;
  surfaceColor = colors;
}`;
const fs = /* glsl */ `#version 300 es
precision highp float;
in vec3 surfaceNormal;
in vec3 surfaceColor;
out vec4 fragColor;
void main() {
  vec3 normal = normalize(surfaceNormal);
  vec3 reflected = reflect(vec3(0.0, 0.0, -1.0), normal);
  float sky = smoothstep(-0.35, 0.72, reflected.y);
  float strip = 1.0 - smoothstep(0.05, 0.26, abs(reflected.y + 0.32 * reflected.x + 0.48));
  float softbox = smoothstep(0.62, 0.98, dot(reflected, vec3(-0.64, 0.48, 0.60)));
  fragColor = vec4(surfaceColor * (0.19 + 0.56 * sky + 0.65 * strip) + vec3(0.35 * softbox), 1.0);
}`;

/** Three interlocking metallic ribbons drawn as one indexed mesh in an existing render pass. */
export class Spinner3DModel extends Model {
  private readonly rotation = new Matrix4();

  constructor(device: Device) {
    super(device, {
      id: 'spinner-3d',
      source,
      vs,
      fs,
      modules: [spinner],
      geometry: createSpinnerGeometry(),
      parameters: {depthWriteEnabled: true, depthCompare: 'less-equal'}
    });
    this.setViewProjectionMatrix(new Matrix4().scale([0.8, 0.8, -0.35]).translate([0, 0, -1.4]));
    this.setTime(0);
  }

  /** Orient the sculpture for an elapsed time in seconds. Use zero for a static pose. */
  setTime(seconds: number): void {
    this.rotation
      .identity()
      .rotateX(0.82)
      .rotateY(seconds * 0.55 + 0.3)
      .rotateZ(seconds * 0.22);
    this.shaderInputs.setProps({spinner: {rotation: this.rotation}});
  }

  /** Position the unit-radius sculpture using the caller's camera or clip-space transform. */
  setViewProjectionMatrix(viewProjection: Matrix4): void {
    this.shaderInputs.setProps({spinner: {viewProjection}});
  }
}
