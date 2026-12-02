// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Model} from '@luma.gl/engine/api';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';

const DUMMY_WGSL = /* WGSL */ `
@vertex fn vertexMain() -> @builtin(position) vec4<f32> {
  return vec4<f32>(0.0, 0.0, 0.0, 1.0);
}

@fragment fn fragmentMain(@builtin(position) coord_in: vec4<f32>) -> @location(0) vec4<f32> {
  return vec4<f32>(coord_in.x, coord_in.y, 0.0, 1.0);
}
`;

const DUMMY_VS = `#version 300 es
  void main() { gl_Position = vec4(1.0); }
`;

const DUMMY_FS = `#version 300 es
  precision highp float;
  out vec4 fragColor;
  void main() { fragColor = vec4(1.0); }
`;

for (const backend of ['webgl', 'webgpu'] as const) {
  it(`Model#plugins and legacy declarations compile together on ${backend}`, async () => {
    const device = backend === 'webgl' ? await getWebGLTestDevice() : await getWebGPUTestDevice();
    if (!device) return;
    const wgsl = device.type === 'webgpu';
    const model = await Model.createAsync(device, {
      id: 'mixed-plugin-declarations',
      vs: DUMMY_VS,
      fs: DUMMY_FS.replace('vec4(1.0)', 'vec4(legacyValue())'),
      source: DUMMY_WGSL.replace(
        'vec4<f32>(coord_in.x, coord_in.y, 0.0, 1.0)',
        'vec4<f32>(legacyValue())'
      ),
      plugins: [
        {
          name: 'declaration-provider',
          injections: [
            {
              stage: 'fragment',
              target: '#decl',
              glsl: 'float pluginValue() { return 1.0; }',
              wgsl: 'fn pluginValue() -> f32 { return 1.0; }'
            }
          ]
        }
      ],
      inject: {
        'fs:#decl': wgsl
          ? 'fn legacyValue() -> f32 { return pluginValue(); }'
          : 'float legacyValue() { return pluginValue(); }'
      }
    });
    try {
      const source = wgsl ? model.source : model.fs;
      expect(source).toContain('pluginValue');
      expect(source).toContain('legacyValue');
    } finally {
      model.destroy();
    }
  });
}

it.each([
  {integer: false, parameters: '@location(0) color: vec4<f32>, @builtin(front_facing) front: bool'},
  {integer: true, parameters: '@location(0) color: vec4<f32>, @builtin(front_facing) front: bool'},
  {integer: false, parameters: '@location(0) color: vec4<f32> // final parameter\n'},
  {integer: false, parameters: '@location(0) color: vec4<f32>, // trailing comma\n'},
  {integer: false, parameters: '/* comments only */ // no parameters\n'}
])('Model#plugin interStageVariables compile with direct fragment inputs ($parameters, integer=$integer)', async ({
  integer,
  parameters
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  device.handle.pushErrorScope('validation');
  let model: Model | undefined;
  try {
    model = await Model.createAsync(device, {
      id: 'direct-fragment-plugin-interStageVariables',
      source: `
struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) color: vec4<f32>,
};
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> VertexOutput {
  return VertexOutput(vec4<f32>(f32(index), 0.0, 0.0, 1.0), vec4<f32>(1.0));
}
@fragment fn fragmentMain(${parameters}) -> @location(0) vec4<f32> {
  return vec4<f32>(f32(pluginValue));
}`,
      plugins: [
        {
          name: 'direct-fragment-varying',
          defines: {PLUGIN_VALUE: 1},
          interStageVariables: {pluginValue: {type: integer ? 'u32' : 'f32'}},
          injections: [
            {
              stage: 'vertex',
              target: '#main-start',
              wgsl: `
#if PLUGIN_VALUE == 1
pluginValue = ${integer ? 'u32' : 'f32'}(1);
#else
pluginValue = ${integer ? 'u32' : 'f32'}(0);
#endif
`
            }
          ]
        }
      ]
    });
    expect(model.source).toContain('@location(1)');
  } finally {
    model?.destroy();
    expect(await device.handle.popErrorScope()).toBeNull();
  }
});

it('Model#GLSL module helpers can access plugin inputs and interStageVariables', async () => {
  const device = await getWebGLTestDevice();
  if (!device) return;
  const model = await Model.createAsync(device, {
    id: 'plugin-interface-before-module-helpers',
    vs: DUMMY_VS,
    fs: DUMMY_FS.replace('vec4(1.0)', 'readPluginValue()'),
    plugins: [
      {
        name: 'helper-interface',
        vertexInputs: {pluginInput: 'f32'},
        interStageVariables: {pluginValue: {type: 'f32'}},
        module: {
          name: 'pluginHelpers',
          vs: 'void writePluginValue() { pluginValue = pluginInput; }',
          fs: 'vec4 readPluginValue() { return vec4(pluginValue); }'
        },
        injections: [{stage: 'vertex', target: '#main-start', glsl: 'writePluginValue();'}]
      }
    ]
  });
  try {
    expect(model.pipeline).toBeTruthy();
  } finally {
    model.destroy();
  }
});

it.each(['webgl', 'webgpu'] as const)('Model#plugin-owned hooks compile on %s', async backend => {
  const device = backend === 'webgl' ? await getWebGLTestDevice() : await getWebGPUTestDevice();
  if (!device) return;
  const model = await Model.createAsync(device, {
    vs: DUMMY_VS,
    fs: DUMMY_FS.replace('fragColor = vec4(1.0);', 'fragColor = vec4(1.0); TINT(fragColor);'),
    source: DUMMY_WGSL.replace(
      'return vec4<f32>(coord_in.x, coord_in.y, 0.0, 1.0);',
      'var color = vec4<f32>(1.0); TINT(&color); return color;'
    ),
    plugins: [
      {
        name: 'consumer',
        injections: [
          {stage: 'fragment', target: 'TINT', glsl: 'color.r = 0.5;', wgsl: '(*color).r = 0.5;'}
        ]
      },
      {
        name: 'provider',
        injectionTargets: [
          {name: 'TINT', stage: 'fragment', glsl: {parameters: '\n  inout vec4 color\n'}},
          {
            name: 'TINT',
            stage: 'fragment',
            wgsl: {parameters: '\n  color: ptr<function, vec4<f32>>\n'}
          }
        ]
      }
    ]
  });
  try {
    expect(model.pipeline).toBeTruthy();
  } finally {
    model.destroy();
  }
});
