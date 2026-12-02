// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it, vi} from 'vitest';
import {Buffer, Texture, type Device} from '@luma.gl/core/api';
import {Model} from '@luma.gl/engine/api';
import {GPUEvaluationScope, backendRegistry} from '@luma.gl/graph/gpu-simple-graph';
import {getWebGLTestDevice, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {GPURenderOperation} from '../../src/gpu-core/gpu-render-operation';
import {GPURenderInputs} from '../../src/gpu-core/gpu-render-inputs';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {GPUGraphCompiler} from '../../src/gpu-core/gpu-graph-compiler';
import {
  GPUSimpleGraph,
  GPUSimpleGraphValue,
  simpleGraphOperations
} from '@luma.gl/graph/gpu-simple-graph';

function makeOperation(output: Texture, destroy: () => void): GPURenderOperation {
  return new GPURenderOperation({
    id: 'two-passes',
    createNodes: graph => {
      const temporary = graph.createTransientTexture({
        id: 'temporary',
        format: 'rgba8unorm',
        width: 4,
        height: 4,
        usage: Texture.RENDER | Texture.SAMPLE
      });
      const target = graph.importTexture(
        {
          id: 'output',
          format: 'rgba8unorm',
          width: 4,
          height: 4,
          usage: Texture.RENDER | Texture.COPY_SRC
        },
        output
      );
      const temporaryView = graph.createTextureView(temporary);
      const inputs = new GPURenderInputs({textures: {image: {source: temporaryView}}});
      return [
        {
          type: 'render',
          id: 'clear',
          attachments: {colorAttachments: [temporaryView]},
          compile: () => ({
            getRenderPassProps: () => ({clearColor: [1, 0, 0, 1]}),
            encode: () => {}
          })
        },
        {
          type: 'render',
          id: 'sample',
          inputs,
          attachments: {colorAttachments: [graph.createTextureView(target)]},
          compile: ({device}) => {
            const model = new Model(device, {
              source: `@group(0) @binding(0) var image: texture_2d<f32>;
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let positions = array<vec2<f32>, 3>(vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  return vec4(positions[index], 0.0, 1.0);
}
@fragment fn fragmentMain(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  return textureLoad(image, vec2<i32>(position.xy), 0);
}`,
              vs: `#version 300 es
void main() {
  vec2 positions[3] = vec2[3](vec2(-1., -1.), vec2(3., -1.), vec2(-1., 3.));
  gl_Position = vec4(positions[gl_VertexID], 0., 1.);
}`,
              fs: `#version 300 es
precision highp float;
uniform sampler2D image;
out vec4 color;
void main() { color = texelFetch(image, ivec2(gl_FragCoord.xy), 0); }`,
              vertexCount: 3,
              colorAttachmentFormats: ['rgba8unorm'],
              shaderLayout: {
                attributes: [],
                bindings: [
                  {name: 'image', type: 'texture', group: 0, location: 0, sampleType: 'float'}
                ]
              }
            });
            return {
              encode: context => {
                inputs.apply(model, context);
                model.draw(context.renderPass);
              },
              destroy: () => {
                model.destroy();
                destroy();
              }
            };
          }
        }
      ];
    }
  });
}

function makeTarget(device: Device): Texture {
  return device.createTexture({
    format: 'rgba8unorm',
    width: 4,
    height: 4,
    usage: Texture.RENDER | Texture.COPY_SRC
  });
}

async function readFirstPixel(texture: Texture): Promise<number[]> {
  const layout = texture.computeMemoryLayout({width: 4, height: 4});
  const buffer = texture.device.createBuffer({
    byteLength: layout.byteLength,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  try {
    texture.readBuffer({width: 4, height: 4}, buffer);
    return Array.from(new Uint8Array(await buffer.readAsync()).slice(0, 4));
  } finally {
    buffer.destroy();
  }
}

for (const [backend, getDevice] of [
  ['webgl', getWebGLTestDevice],
  ['webgpu', getWebGPUTestDevice]
] as const) {
  it(`shares render textures and executes ordered passes on ${backend}`, async ({skip}) => {
    const device = await getDevice();
    if (!device) return skip();
    const output = makeTarget(device);
    const destroy = vi.fn();
    const graph = new GPUSimpleGraph(device);
    graph.add(makeOperation(output, destroy));
    const compiled = graph.compile();
    try {
      expect(compiled.renderGraph?.preflight.nodes.map(node => node.id)).toEqual([
        'clear',
        'sample'
      ]);
      expect(compiled.renderGraph?.stats.logicalTextureCount).toBe(2);
      if (backend === 'webgl') {
        expect(() => new GPUCommandGraph(device)).toThrow(/WebGPU/);
        compiled.runSync();
      } else {
        const scope = new GPUEvaluationScope(device);
        const submit = vi.spyOn(device, 'submit');
        await compiled.run({scope});
        expect(submit).not.toHaveBeenCalled();
        expect(() => compiled.destroy()).toThrow();
        scope.submit();
        expect(submit).toHaveBeenCalledTimes(1);
        submit.mockRestore();
      }
      expect(await readFirstPixel(output)).toEqual([255, 0, 0, 255]);
      await compiled.run();
      expect(await readFirstPixel(output)).toEqual([255, 0, 0, 255]);
    } finally {
      compiled.destroy();
      compiled.destroy();
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(output.destroyed).toBe(false);
      output.destroy();
    }
  });
}

it('lowers the same render primitive into separate full graph nodes through GPUGraph', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const output = makeTarget(device);
  const destroy = vi.fn();
  const operation = makeOperation(output, destroy);
  const program = new GPUGraph();
  program.add(operation);
  const compilation = new GPUGraphCompiler(device).compile(program);
  const compiled = compilation.graph.compile();
  try {
    expect(compilation.lowering.nodes.map(node => node.nodeId)).toEqual(['clear', 'sample']);
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder, {parameters: undefined});
    device.submit(encoder.finish());
    expect(await readFirstPixel(output)).toEqual([255, 0, 0, 255]);
  } finally {
    compiled.destroy();
    output.destroy();
  }
});

it('rejects sampled WebGL subresource views instead of silently sampling the full texture', async ({
  skip
}) => {
  const device = await getWebGLTestDevice();
  if (!device) return skip();
  for (const props of [
    {baseMipLevel: 1, mipLevelCount: 1},
    {baseMipLevel: 0, mipLevelCount: 1}
  ]) {
    const graph = new GPUSimpleGraph(device);
    graph.add(
      new GPURenderOperation({
        id: 'mip',
        createNodes: resources => {
          const texture = resources.createTransientTexture({
            id: 'texture',
            format: 'rgba8unorm',
            width: 4,
            height: 4,
            mipLevels: 2,
            usage: Texture.SAMPLE | Texture.RENDER
          });
          return [
            {
              type: 'render',
              id: 'sample-mip',
              resources: [{texture: resources.createTextureView(texture, props), usage: 'sampled'}],
              compile: () => ({encode: () => {}})
            }
          ];
        }
      })
    );
    expect(() => graph.compile()).toThrow(/full-resource view/);
  }
});

for (const [backend, getDevice] of [
  ['webgl', getWebGLTestDevice],
  ['webgpu', getWebGPUTestDevice]
] as const) {
  it(`draws from evaluator output targets in order on ${backend}`, async ({skip}) => {
    const device = await getDevice();
    if (!device) return skip();
    const output = makeTarget(device);
    const colors = device.createBuffer({
      byteLength: 12,
      usage: Buffer.VERTEX | Buffer.COPY_DST | Buffer.COPY_SRC
    });
    const graph = new GPUSimpleGraph(device);
    graph.addValue(
      'colors',
      simpleGraphOperations.multiply(
        GPUSimpleGraphValue.upload(new Float32Array([0.5, 0.5, 0.5])),
        2
      )
    );
    graph.add(
      new GPURenderOperation({
        id: 'draw-colors',
        createNodes: resources => {
          const buffer = resources.importBuffer(
            {id: 'colors', byteLength: 12, usage: Buffer.VERTEX},
            colors
          );
          const inputs = new GPURenderInputs({
            attributes: {
              colorValue: {source: resources.createDataView(buffer, {format: 'float32', length: 3})}
            }
          });
          const texture = resources.importTexture(
            {id: 'target', format: 'rgba8unorm', width: 4, height: 4, usage: Texture.RENDER},
            output
          );
          return [
            {
              type: 'render',
              id: 'draw',
              inputs,
              attachments: {colorAttachments: [resources.createTextureView(texture)]},
              compile: () => {
                const model = new Model(device, {
                  source: `struct VertexOutput { @builtin(position) position: vec4<f32>, @location(0) color: f32 };
@vertex fn vertexMain(@builtin(vertex_index) index: u32, @location(0) colorValue: f32) -> VertexOutput {
  let positions = array<vec2<f32>, 3>(vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  var output: VertexOutput;
  output.position = vec4(positions[index], 0.0, 1.0);
  output.color = colorValue;
  return output;
}
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4<f32> { return vec4(input.color, 0.0, 0.0, 1.0); }`,
                  vs: `#version 300 es
in float colorValue;
out float color;
void main() { vec2 positions[3] = vec2[3](vec2(-1., -1.), vec2(3., -1.), vec2(-1., 3.));
gl_Position = vec4(positions[gl_VertexID], 0., 1.); color = colorValue; }`,
                  fs: `#version 300 es
precision highp float;
in float color;
out vec4 result;
void main() { result = vec4(color, 0., 0., 1.); }`,
                  vertexCount: 3,
                  colorAttachmentFormats: ['rgba8unorm'],
                  bufferLayout: inputs.bufferLayout,
                  shaderLayout: {
                    attributes: [{name: 'colorValue', location: 0, type: 'f32'}],
                    bindings: []
                  }
                });
                return {
                  encode: context => {
                    inputs.apply(model, context);
                    model.draw(context.renderPass);
                  },
                  destroy: () => model.destroy()
                };
              }
            }
          ];
        }
      })
    );
    const compiled = graph.compile({outputTargets: {colors: {buffer: colors}}});
    try {
      if (backend === 'webgl') {
        await backendRegistry.add('webgl', import('@luma.gl/graph/gpu-simple-graph/webgl'));
        compiled.runSync();
      } else {
        const scope = new GPUEvaluationScope(device);
        const submit = vi.spyOn(device, 'submit');
        await compiled.run({scope});
        expect(submit).not.toHaveBeenCalled();
        scope.submit();
        expect(submit).toHaveBeenCalledTimes(1);
        submit.mockRestore();
      }
      expect(await readFirstPixel(output)).toEqual([255, 0, 0, 255]);
    } finally {
      compiled.destroy();
      colors.destroy();
      output.destroy();
    }
  });
}

it('binds a graph storage buffer in a WebGPU render pass', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const output = makeTarget(device);
  const storageData = new Float32Array(68);
  storageData.set([1, 0, 0, 1], 64);
  const values = device.createBuffer({data: storageData, usage: Buffer.STORAGE});
  const operation = new GPURenderOperation({
    id: 'storage-render',
    createNodes: graph => {
      const source = graph.importBuffer(
        {id: 'values', byteLength: storageData.byteLength, usage: Buffer.STORAGE},
        values
      );
      const target = graph.importTexture(
        {
          id: 'output',
          width: 4,
          height: 4,
          format: 'rgba8unorm',
          usage: Texture.RENDER | Texture.COPY_SRC
        },
        output
      );
      const inputs = new GPURenderInputs({
        storage: {colors: {source, access: 'read', byteOffset: 256, byteLength: 16}}
      });
      return [
        {
          type: 'render',
          id: 'storage-draw',
          inputs,
          attachments: {colorAttachments: [graph.createTextureView(target)]},
          compile: () => {
            const model = new Model(device, {
              source: `@group(0) @binding(0) var<storage, read> colors: array<vec4<f32>>;
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let positions = array<vec2<f32>, 3>(vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  return vec4(positions[index], 0.0, 1.0);
}
@fragment fn fragmentMain() -> @location(0) vec4<f32> { return colors[0]; }`,
              vertexCount: 3,
              colorAttachmentFormats: ['rgba8unorm'],
              shaderLayout: {
                attributes: [],
                bindings: [{name: 'colors', type: 'read-only-storage', group: 0, location: 0}]
              }
            });
            return {
              encode: context => {
                inputs.apply(model, context);
                model.draw(context.renderPass);
              },
              destroy: () => model.destroy()
            };
          }
        }
      ];
    }
  });
  try {
    const program = new GPUGraph();
    program.add(operation);
    const compiled = new GPUGraphCompiler(device).compile(program).graph.compile();
    try {
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {parameters: undefined});
      device.submit(encoder.finish());
      expect(await readFirstPixel(output)).toEqual([255, 0, 0, 255]);
    } finally {
      compiled.destroy();
    }
    const simple = new GPUSimpleGraph(device);
    simple.add(operation);
    const compiledSimple = simple.compile();
    try {
      await compiledSimple.run();
      expect(await readFirstPixel(output)).toEqual([255, 0, 0, 255]);
    } finally {
      compiledSimple.destroy();
    }
  } finally {
    values.destroy();
    output.destroy();
  }
});

it('renders packed attributes with a two-byte field offset on WebGPU', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const output = makeTarget(device);
  const data = new Uint8Array([
    99, 99, 0, 0, 99, 99, 255, 0, 99, 99, 0, 255, 99, 99, 0, 255, 99, 99, 255, 0, 99, 99, 255, 255
  ]);
  const buffer = device.createBuffer({data, usage: Buffer.VERTEX});
  const graph = new GPUCommandGraph(device);
  const source = graph.importBuffer(
    {id: 'packed', byteLength: data.byteLength, usage: Buffer.VERTEX},
    buffer
  );
  const view = graph.createDataView(source, {
    format: 'unorm8x2',
    length: 6,
    byteOffset: 2,
    byteStride: 4
  });
  const inputs = new GPURenderInputs({attributes: {position: {source: view}}});
  const target = graph.importTexture(
    {
      id: 'packed-output',
      width: 4,
      height: 4,
      format: 'rgba8unorm',
      usage: Texture.RENDER | Texture.COPY_SRC
    },
    output
  );
  graph.addRenderPass({
    id: 'packed-draw',
    inputs,
    attachments: {colorAttachments: [graph.createTextureView(target)]},
    compile: () => {
      const model = new Model(device, {
        source: `@vertex fn vertexMain(@location(0) position: vec2<f32>) -> @builtin(position) vec4<f32> { return vec4(position * 2. - 1., 0., 1.); }
@fragment fn fragmentMain() -> @location(0) vec4<f32> { return vec4(1., 0., 0., 1.); }`,
        vertexCount: 6,
        bufferLayout: inputs.bufferLayout,
        shaderLayout: {
          attributes: [{name: 'position', location: 0, type: 'vec2<f32>'}],
          bindings: []
        },
        colorAttachmentFormats: ['rgba8unorm']
      });
      return {
        encode: context => {
          inputs.apply(model, context);
          model.draw(context.renderPass);
        },
        destroy: () => model.destroy()
      };
    }
  });
  const compiled = graph.compile();
  try {
    const encoder = device.createCommandEncoder();
    compiled.encode(encoder, {parameters: undefined});
    device.submit(encoder.finish());
    expect(await readFirstPixel(output)).toEqual([255, 0, 0, 255]);
  } finally {
    compiled.destroy();
    buffer.destroy();
    output.destroy();
  }
});
