// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {EffectPass} from '../../../../api/passes/effect-renderer';
import type {EffectResource} from '../../../../api/passes/fullscreen-effect-module';
import {gaussianBlur} from '../image-blur-filters/gaussianblur';

/** Named targets used by the horizontal and vertical Gaussian passes. */
export type DetailTarget = 'horizontal' | 'blurred';

/** Default Gaussian footprint in full-resolution source pixels. */
export const DETAIL_RADIUS = 8;

/** Full-resolution, linear targets for detail-band subtraction. */
const DETAIL_TARGET = {
  format: 'rgba8unorm',
  sampler: {minFilter: 'linear', magFilter: 'linear'}
} as const satisfies EffectResource;

/** Shared target specifications for display-referred detail effects. */
export const DETAIL_RESOURCES = {horizontal: DETAIL_TARGET, blurred: DETAIL_TARGET} as const;

/** Reuses the Gaussian kernel with independent uniforms for each detail effect. */
export function makeDetailBlurPasses<ModuleName extends string>(name: ModuleName, radius: number) {
  const module = {
    ...gaussianBlur,
    name,
    source: gaussianBlur.source.replaceAll('gaussianBlur', name),
    fs: gaussianBlur.fs.replaceAll('gaussianBlur', name)
  } as const;

  return [
    {
      kind: 'sample',
      module,
      uniforms: {delta: [1, 0], radius},
      output: 'horizontal'
    },
    {
      kind: 'sample',
      module,
      inputs: {sourceTexture: 'horizontal'},
      uniforms: {delta: [0, 1], radius},
      output: 'blurred'
    }
  ] as const satisfies EffectPass<DetailTarget>[];
}

/** Routes the unmodified input and its blurred copy to the final draw. */
export const DETAIL_COMPOSITE_INPUTS = {
  sourceTexture: 'previous',
  detailTexture: 'blurred'
} as const;

/** Binds the blurred color image in both fragment backends. */
export const DETAIL_BINDINGS = [
  {name: 'detailTexture', group: 0},
  {name: 'detailTextureSampler', group: 0}
] as const;

/** Blur texture declarations shared by the WGSL detail passes. */
export const DETAIL_WGSL = /* wgsl */ `
@group(0) @binding(auto) var detailTexture: texture_2d<f32>;
@group(0) @binding(auto) var detailTextureSampler: sampler;
fn readDetailBlur(texCoord: vec2f) -> vec4f {
  return textureSampleLevel(detailTexture, detailTextureSampler, texCoord, 0.0);
}
`;

/** Blur texture declarations shared by the GLSL detail passes. */
export const DETAIL_GLSL = /* glsl */ `
uniform sampler2D detailTexture;
vec4 readDetailBlur(vec2 texCoord) {
  return textureLod(detailTexture, texCoord, 0.0);
}
`;
