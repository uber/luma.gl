// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, test, vi} from 'vitest';
import {Buffer, Texture, TextureView, type Device} from '@luma.gl/core';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  GPUGraph,
  GPUCommandGraph,
  GPUCopyOperation,
  GPUUploadOperation,
  GPUExpressionOperation,
  type GPUGraphOperationLowering
} from '@luma.gl/graph/gpu-graph';
import {GPUSimpleGraph} from '@luma.gl/graph/gpu-simple-graph';

function makeTexture(device: Device, width: number, value?: number) {
  return device.createTexture({
    format: 'rgba8unorm',
    width,
    height: width,
    usage: Texture.COPY_SRC | Texture.COPY_DST | Texture.SAMPLE,
    ...(value === undefined ? {} : {data: new Uint8Array(width * width * 4).fill(value)})
  });
}
async function readPixel(texture: Texture, mipLevel = 0, z = 0) {
  const buffer = texture.device.createBuffer({
    byteLength: 256,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  texture.readBuffer({width: 1, height: 1, depthOrArrayLayers: 1, mipLevel, z}, buffer);
  try {
    return Array.from((await buffer.readAsync()).subarray(0, 4));
  } finally {
    buffer.destroy();
  }
}
for (const simple of [false, true]) {
  for (const keepFirst of [false, true]) {
    test(`private texture reuse respects selected outputs (simple=${simple}, keepFirst=${keepFirst})`, async ({
      skip
    }) => {
      const device = await getWebGPUTestDevice();
      if (!device) return skip();
      const graph = simple ? new GPUSimpleGraph() : new GPUGraph();
      graph.addInput('source', {type: 'texture', format: 'rgba8unorm'});
      let inputName = 'source';
      for (const output of ['first', 'second', 'third', 'result']) {
        graph.add(new GPUCopyOperation({input: inputName, output}));
        inputName = output;
      }
      const compiled = graph.compile<Record<string, Texture>>(device, {
        outputs: keepFirst ? ['first', 'result'] : ['result']
      });
      const source = makeTexture(device, 2, 91);
      const target = makeTexture(device, 2);
      const create = vi.spyOn(device, 'createTexture');
      try {
        const outputs = await compiled.run({inputs: {source}, outputTargets: {result: target}});
        try {
          const ids = create.mock.calls
            .map(([props]) => props.id)
            .filter(id => ['first', 'second', 'third'].includes(id ?? ''));
          expect(ids).toEqual(keepFirst ? ['first', 'second', 'third'] : ['first', 'second']);
          expect(outputs['result']).toBe(target);
          expect(await readPixel(target)).toEqual([91, 91, 91, 91]);
          if (keepFirst) {
            expect(outputs['first']).toBeInstanceOf(Texture);
            expect(await readPixel(outputs['first'])).toEqual([91, 91, 91, 91]);
          }
        } finally {
          if (keepFirst) outputs['first'].destroy();
        }
      } finally {
        create.mockRestore();
        compiled.destroy();
        source.destroy();
        target.destroy();
      }
    });
  }
  test(`texture copies and numeric operations preserve independent outputs on repeated runs (${simple})`, async ({
    skip
  }) => {
    const device = await getWebGPUTestDevice();
    if (!device) return skip();
    const graph = simple ? new GPUSimpleGraph() : new GPUGraph();
    graph.addInput('image', {type: 'texture', format: 'rgba8unorm'});
    graph.add([
      new GPUCopyOperation({input: 'image', output: 'temporary'}),
      new GPUUploadOperation({
        output: 'numbers',
        format: 'float32',
        data: new Float32Array([2, 3])
      }),
      new GPUExpressionOperation({output: 'scaled', expression: 'numbers * 3'}),
      new GPUCopyOperation({input: 'temporary', output: 'result'})
    ]);
    const compiled = graph.compile(device, {
      outputs: {
        result: {type: 'texture', format: 'rgba8unorm'},
        scaled: {type: 'vector', format: 'float32'}
      }
    });
    try {
      expect(compiled.supportsCallerOwnedEncoding).toBe(!simple);
      for (const [width, value] of [
        [2, 31],
        [4, 173]
      ]) {
        const input = makeTexture(device, width, value);
        const result = await compiled.run({inputs: {image: input}});
        try {
          if (!(result.result instanceof Texture)) throw new Error('Expected allocated texture');
          expect(result.result.width).toBe(width);
          expect(await readPixel(result.result)).toEqual([value, value, value, value]);
          const bytes = await result.scaled.data[0].buffer.readAsync();
          expect(Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, 2))).toEqual([6, 9]);
          expect(input.destroyed).toBe(false);
        } finally {
          result.result.destroy();
          result.scaled.destroy();
          input.destroy();
        }
      }
    } finally {
      compiled.destroy();
    }
  });

  test(`caller encoding preserves selected mip/layer inputs and borrowed targets (${simple})`, async ({
    skip
  }) => {
    const device = await getWebGPUTestDevice();
    if (!device) return skip();
    const graph = simple ? new GPUSimpleGraph() : new GPUGraph();
    graph.addInput('image', {type: 'texture', format: 'rgba8unorm'});
    graph.add(new GPUCopyOperation({input: 'image', output: 'result'}));
    const compiled = graph.compile<{result: TextureView}>(device);
    const input = device.createTexture({
      format: 'rgba8unorm',
      dimension: '2d-array',
      width: 4,
      height: 4,
      depth: 2,
      mipLevels: 2,
      usage: Texture.COPY_SRC | Texture.COPY_DST
    });
    const output = device.createTexture({
      format: 'rgba8unorm',
      dimension: '2d-array',
      width: 8,
      height: 8,
      depth: 3,
      mipLevels: 3,
      usage: Texture.COPY_SRC | Texture.COPY_DST
    });
    input.writeData(new Uint8Array(16).fill(127), {
      mipLevel: 1,
      z: 1,
      width: 2,
      height: 2,
      depthOrArrayLayers: 1
    });
    const source = input.createView({
      dimension: '2d',
      baseMipLevel: 1,
      mipLevelCount: 1,
      baseArrayLayer: 1,
      arrayLayerCount: 1
    });
    const destination = output.createView({
      dimension: '2d',
      baseMipLevel: 2,
      mipLevelCount: 1,
      baseArrayLayer: 2,
      arrayLayerCount: 1
    });
    const submit = vi.spyOn(device, 'submit');
    expect(compiled.supportsCallerOwnedEncoding).toBe(true);
    const execution = compiled.prepare({
      inputs: {image: source},
      outputTargets: {result: destination}
    });
    const encoder = device.createCommandEncoder();
    try {
      execution.encode(encoder);
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      expect(submit).toHaveBeenCalledTimes(1);
      submit.mockRestore();
      expect(await readPixel(output, 2, 2)).toEqual([127, 127, 127, 127]);
      expect(execution.outputs.result).toBe(destination);
      execution.destroy();
      expect(output.destroyed).toBe(false);
      expect(destination.destroyed).toBe(false);
    } finally {
      submit.mockRestore();
      execution.destroy();
      encoder.destroy();
      source.destroy();
      destination.destroy();
      input.destroy();
      output.destroy();
      compiled.destroy();
    }
  });
}

test('custom render lowering produces scaled textures with inferred attachment usage', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const graph = new GPUGraph();
  graph.addInput('image', {type: 'texture', format: 'rgba8unorm'});
  graph.add({
    id: 'clear',
    type: 'test-clear',
    contract: {
      values: [
        {value: 'image', access: 'read', textureUsage: 'sampled'},
        {value: 'result', access: 'write', textureUsage: 'render-attachment'}
      ],
      outputs: {
        result: {
          type: 'texture',
          format: 'rgba8unorm',
          extent: {like: 'image', scale: [0.5, 0.5]}
        }
      }
    }
  });
  const lowerings: GPUGraphOperationLowering[] = [
    {
      type: 'test-clear',
      lower: (_operation, context) => {
        const output = context.resolveTextureView('result');
        context.graph.addRenderPass({
          id: 'clear',
          attachments: {colorAttachments: [output]},
          compile: () => ({
            getRenderPassProps: () => ({clearColor: [1, 0, 0, 1], clearDepth: false}),
            encode: () => {}
          })
        });
      }
    }
  ];
  const compiled = graph.compile<{result: Texture}>(device, {lowerings});
  const input = makeTexture(device, 8);
  try {
    const {result} = await compiled.run({inputs: {image: input}});
    try {
      expect(result.width).toBe(4);
      expect(await readPixel(result)).toEqual([255, 0, 0, 255]);
    } finally {
      result.destroy();
    }
  } finally {
    compiled.destroy();
    input.destroy();
  }
});

for (const simple of [false, true]) {
  test(`cube views default to six layers within cube arrays (${simple})`, async ({skip}) => {
    const device = await getWebGPUTestDevice();
    if (!device) return skip();
    const graph = simple ? new GPUSimpleGraph() : new GPUGraph();
    graph.addInput('image', {type: 'texture', format: 'rgba8unorm', dimension: 'cube'});
    graph.add(new GPUCopyOperation({input: 'image', output: 'result'}));
    const compiled = graph.compile<{result: Texture}>(device);
    const input = device.createTexture({
      format: 'rgba8unorm',
      dimension: 'cube-array',
      width: 2,
      height: 2,
      depth: 12,
      usage: Texture.COPY_SRC | Texture.COPY_DST | Texture.SAMPLE
    });
    const target = device.createTexture({
      format: 'rgba8unorm',
      dimension: 'cube',
      width: 2,
      height: 2,
      depth: 6,
      usage: Texture.COPY_SRC | Texture.COPY_DST | Texture.SAMPLE
    });
    for (const layer of [0, 1]) {
      input.writeData(new Uint8Array(2 * 2 * 6 * 4).fill(31 + layer), {
        width: 2,
        height: 2,
        depthOrArrayLayers: 6,
        z: layer * 6
      });
    }
    try {
      for (const baseArrayLayer of [0, 6]) {
        const image = input.createView({dimension: 'cube', baseArrayLayer});
        try {
          const {result} = await compiled.run({inputs: {image}});
          try {
            expect(result.depth).toBe(6);
            expect(result.dimension).toBe('cube');
            expect(await readPixel(result, 0, 5)).toEqual(Array(4).fill(31 + baseArrayLayer / 6));
          } finally {
            result.destroy();
          }
          const borrowed = await compiled.run({inputs: {image}, outputTargets: {result: target}});
          expect(borrowed.result).toBe(target);
          expect(await readPixel(target, 0, 5)).toEqual(Array(4).fill(31 + baseArrayLayer / 6));
        } finally {
          image.destroy();
        }
      }
    } finally {
      input.destroy();
      target.destroy();
      compiled.destroy();
    }
  });
}

for (const dimension of ['2d-array', '3d'] as const) {
  test(`copy retains mip chains and ${dimension} depth`, async ({skip}) => {
    const device = await getWebGPUTestDevice();
    if (!device) return skip();
    const graph = new GPUGraph();
    graph.addInput('image', {type: 'texture', format: 'rgba8unorm', dimension});
    graph.add(new GPUCopyOperation({input: 'image', output: 'result'}));
    const compiled = graph.compile<{result: Texture}>(device);
    const input = device.createTexture({
      format: 'rgba8unorm',
      dimension,
      width: 4,
      height: 4,
      depth: 4,
      mipLevels: 2,
      usage: Texture.COPY_SRC | Texture.COPY_DST
    });
    input.writeData(new Uint8Array(4 * 4 * 4 * 4).fill(37), {
      width: 4,
      height: 4,
      depthOrArrayLayers: 4
    });
    const mipDepth = dimension === '3d' ? 2 : 4;
    input.writeData(new Uint8Array(2 * 2 * mipDepth * 4).fill(199), {
      mipLevel: 1,
      width: 2,
      height: 2,
      depthOrArrayLayers: mipDepth
    });
    try {
      const {result} = await compiled.run({inputs: {image: input}});
      try {
        expect(result.mipLevels).toBe(2);
        expect(result.depth).toBe(4);
        expect(await readPixel(result, 0, 3)).toEqual([37, 37, 37, 37]);
        expect(await readPixel(result, 1, mipDepth - 1)).toEqual([199, 199, 199, 199]);
      } finally {
        result.destroy();
      }
    } finally {
      input.destroy();
      compiled.destroy();
    }
  });
}

for (const asynchronous of [false, true]) {
  test(`fullscreen draws resolve current uniforms (async=${asynchronous})`, async ({skip}) => {
    const device = await getWebGPUTestDevice();
    if (!device) return skip();
    const graph = new GPUCommandGraph(device);
    const descriptor = {
      id: 'target',
      width: 1,
      height: 1,
      format: 'rgba8unorm' as const,
      usage: Texture.RENDER | Texture.COPY_SRC
    };
    const target = device.createTexture(descriptor);
    const colorBuffers = [
      [1, 0, 0, 1],
      [0, 1, 0, 1]
    ].map(color =>
      device.createBuffer({
        data: new Float32Array(color),
        usage: Buffer.UNIFORM
      })
    );
    const color = graph.importBuffer(
      {id: 'color', byteLength: 16, usage: Buffer.UNIFORM},
      colorBuffers[0]
    );
    const resolved = graph.createTextureView(graph.importTexture(descriptor, target));
    const multisampled =
      asynchronous &&
      graph.createTextureView(
        graph.createTransientTexture({
          ...descriptor,
          id: 'multisampled',
          usage: Texture.RENDER,
          samples: 4
        })
      );
    graph.add({
      type: 'render',
      id: 'fill',
      inputs: {uniforms: {color: {source: color}}},
      attachments: {
        colorAttachments: [multisampled || resolved],
        resolveTargets: multisampled ? [resolved] : undefined
      },
      command: {
        op: 'drawFullscreen',
        fragment: {
          entryPoint: 'fill',
          source: `@group(0) @binding(0) var<uniform> color: vec4f;
          @fragment fn fill(@location(0) uv: vec2f) -> @location(0) vec4f {return color;}`
        }
      }
    });
    const compiled = asynchronous ? await graph.compileAsync() : graph.compile();
    try {
      for (const [index, buffer] of colorBuffers.entries()) {
        const encoder = device.createCommandEncoder();
        try {
          compiled.encode(encoder, {parameters: undefined, buffers: {color: buffer}});
          device.submit(encoder.finish());
          expect(await readPixel(target)).toEqual(
            index === 0 ? [255, 0, 0, 255] : [0, 255, 0, 255]
          );
        } finally {
          encoder.destroy();
        }
      }
    } finally {
      compiled.destroy();
      expect(target.destroyed).toBe(false);
      for (const buffer of colorBuffers) {
        expect(buffer.destroyed).toBe(false);
        buffer.destroy();
      }
      target.destroy();
    }
  });
}
