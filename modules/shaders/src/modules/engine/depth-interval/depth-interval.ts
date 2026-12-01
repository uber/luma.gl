// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModule} from '../../../lib/shader-module/shader-module';
import type {ShaderPlugin} from '../../../lib/shader-plugin';

/** Fragment bindings shared by the single-sample and multisampled depth filters. */
const bindingLayout: ShaderModule['bindingLayout'] = [
  {name: 'depthIntervalBound', group: 1, visibility: 2},
  {name: 'depthIntervalCompare', group: 1, visibility: 2}
];

/** WebGPU depth filter for a single-sample depth texture. Returns the surviving coverage bit. */
export const depthIntervalPlugin: ShaderPlugin = {
  name: 'depthInterval',
  module: {
    name: 'depthInterval',
    bindingLayout,
    source: /* wgsl */ `
@group(1) @binding(auto) var depthIntervalBound: texture_depth_2d;
@group(1) @binding(auto) var<uniform> depthIntervalCompare: vec4<u32>;

fn filterDepthInterval(pixel: vec2<i32>, depth: f32, coverage: u32) -> u32 {
  let bound = textureLoad(depthIntervalBound, pixel, 0);
  let keep = (depth > bound) == (depthIntervalCompare.x != 0u);
  return select(0u, coverage & 1u, keep);
}
`
  }
};

/** WebGPU depth filter for an MSAA depth texture. Writes surviving samples into the returned coverage mask. */
export const multisampledDepthIntervalPlugin: ShaderPlugin = {
  name: 'multisampledDepthInterval',
  module: {
    name: 'multisampledDepthInterval',
    bindingLayout,
    source: /* wgsl */ `
@group(1) @binding(auto) var depthIntervalBound: texture_depth_multisampled_2d;
@group(1) @binding(auto) var<uniform> depthIntervalCompare: vec4<u32>;

fn filterDepthInterval(pixel: vec2<i32>, depth: f32, coverage: u32) -> u32 {
  let keepGreater = depthIntervalCompare.x != 0u;
  var mask = 0u;
  for (var sampleIndex = 0u; sampleIndex < textureNumSamples(depthIntervalBound); sampleIndex++) {
    if ((depth > textureLoad(depthIntervalBound, pixel, sampleIndex)) == keepGreater) {
      mask |= 1u << sampleIndex;
    }
  }
  return coverage & mask;
}
`
  }
};
