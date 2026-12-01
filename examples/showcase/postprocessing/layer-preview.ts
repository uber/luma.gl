// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {EffectDefinition} from '@luma.gl/engine';
import type {ShaderModule} from '@luma.gl/shaders/assembler';

/** Composites the gallery layer over a neutral opaque color. */
const module = {
  name: 'layerPreviewBackdrop',
  source: /* wgsl */ `
fn layerPreviewBackdrop_filterColor_ext(color: vec4f, texSize: vec2f, texCoord: vec2f) -> vec4f {
  return vec4f(mix(vec3f(0.46, 0.48, 0.52), color.rgb, color.a), 1.0);
}
`,
  fs: /* glsl */ `
vec4 layerPreviewBackdrop_filterColor_ext(vec4 color, vec2 texSize, vec2 texCoord) {
  return vec4(mix(vec3(0.46, 0.48, 0.52), color.rgb, color.a), 1.0);
}
`
} as const satisfies ShaderModule;

/** Presents the straight-alpha layer over a neutral background in the gallery. */
export const layerPreviewBackdrop = {
  name: module.name,
  passes: [{kind: 'filter', module, output: 'previous'}]
} as const satisfies EffectDefinition<never>;
