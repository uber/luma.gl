// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {EffectDefinition} from '@luma.gl/engine';
import type {ShaderModule} from '@luma.gl/shaders/assembler';

/** Transform and surface color for one mesh in the scene attachment example. */
export const sceneEffectsUniforms = {
  name: 'sceneEffects',
  uniformTypes: {
    model: 'mat4x4<f32>',
    view: 'mat4x4<f32>',
    projection: 'mat4x4<f32>',
    albedo: 'vec3<f32>'
  }
} as const satisfies ShaderModule;

/** WebGPU writes lit color and view-space normal/roughness in a single draw. */
export const SCENE_EFFECTS_WGSL = /* wgsl */ `
struct sceneEffectsUniforms {
  model: mat4x4f,
  view: mat4x4f,
  projection: mat4x4f,
  albedo: vec3f,
};
@group(0) @binding(auto) var<uniform> sceneEffects: sceneEffectsUniforms;

struct VertexInputs {
  @location(0) positions: vec3f,
  @location(1) normals: vec3f,
};
struct SceneVertex {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
};
struct SceneAttachments {
  @location(0) color: vec4f,
  @location(1) normalRoughness: vec4f,
};
@vertex fn vertexMain(input: VertexInputs) -> SceneVertex {
  let world = sceneEffects.model * vec4f(input.positions, 1.0);
  let normal = (sceneEffects.model * vec4f(input.normals, 0.0)).xyz;
  return SceneVertex(sceneEffects.projection * sceneEffects.view * world, world.xyz, normalize(normal));
}
@fragment fn fragmentMain(input: SceneVertex) -> SceneAttachments {
  let normal = normalize(input.normal);
  fragmentInputs.pbr_vPosition = input.world;
  fragmentInputs.pbr_vNormal = normal;
  fragmentInputs.pbr_vUV0 = vec2f(0.0);
  fragmentInputs.pbr_vUV1 = vec2f(0.0);
  let viewNormal = normalize((sceneEffects.view * vec4f(normal, 0.0)).xyz);
  return SceneAttachments(
    pbr_filterColor(vec4f(sceneEffects.albedo, 1.0)),
    vec4f(viewNormal * 0.5 + 0.5, 0.4)
  );
}
`;

/** The portable capture uses the same PBR scene and attachment layout. */
export const SCENE_EFFECTS_VERTEX_GLSL = /* glsl */ `\
#version 300 es
in vec3 positions;
in vec3 normals;
layout(std140) uniform sceneEffectsUniforms {
  mat4 model;
  mat4 view;
  mat4 projection;
  vec3 albedo;
} sceneEffects;
out vec3 sceneViewNormal;
out vec3 sceneAlbedo;

void main() {
  vec4 world = sceneEffects.model * vec4(positions, 1.0);
  vec3 normal = normalize(mat3(sceneEffects.model) * normals);
  gl_Position = sceneEffects.projection * sceneEffects.view * world;
  pbr_vPosition = world.xyz;
  pbr_vNormal = normal;
  pbr_vUV0 = vec2(0.0);
  pbr_vUV1 = vec2(0.0);
  sceneViewNormal = mat3(sceneEffects.view) * normal;
  sceneAlbedo = sceneEffects.albedo;
}
`;

/** Writes lit color and encoded normals into the portable color attachments. */
export const SCENE_EFFECTS_FRAGMENT_GLSL = /* glsl */ `\
#version 300 es
precision highp float;
in vec3 sceneViewNormal;
in vec3 sceneAlbedo;
layout(location = 0) out vec4 color;
layout(location = 1) out vec4 normalRoughness;

void main() {
  color = pbr_filterColor(vec4(sceneAlbedo, 1.0));
  normalRoughness = vec4(normalize(sceneViewNormal) * 0.5 + 0.5, 0.4);
}
`;

/** Encodes the tone-mapped linear color before display-space grading and AA. */
export const displayEncodingEffect = {
  name: 'displayEncoding',
  resources: {},
  passes: [
    {
      kind: 'fullscreen',
      shaderPass: {
        name: 'displayEncoding',
        source: /* wgsl */ `
fn displayEncoding_filterColor_ext(color: vec4f, size: vec2f, coordinates: vec2f) -> vec4f {
  let linear = max(color.rgb, vec3f(0.0));
  let encoded = select(
    1.055 * pow(linear, vec3f(1.0 / 2.4)) - 0.055,
    linear * 12.92,
    linear <= vec3f(0.0031308)
  );
  return vec4f(encoded, color.a);
}
`,
        passes: [{filter: true}]
      },
      output: 'previous'
    }
  ]
} as const satisfies EffectDefinition<never>;
