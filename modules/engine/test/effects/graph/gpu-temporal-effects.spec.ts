// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer, Texture, type TextureFormat} from '@luma.gl/core/api';
import type {NumberArray16} from '@math.gl/core/types';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  GPUCommandGraph,
  GPUGraphFrame,
  GPUGraphFrameHistory,
  GPUTextureHistory
} from '@luma.gl/graph/gpu-graph';
import {
  GPUCommandEffectOperation,
  gpuEffects,
  gtao,
  ssgi,
  ssr,
  addGraphTAA,
  importTemporalGraphHistory,
  type GraphEffectsProps,
  type GTAOEffectOptions,
  type SSGIEffectOptions,
  type GPUGraphEffectsResult,
  type TemporalFrame
} from '@luma.gl/engine/effects';

/** Three identical rows with a neighborhood that permits retained middle-pixel colors. */
function makePixels(center: number): Uint8Array {
  const row = [0, 0, 0, 255, center, center, center, 255, 255, 255, 255, 255];
  return new Uint8Array([...row, ...row, ...row]);
}

it('uses retained color and depth on the next graph frame and discards them on reset', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) return context.skip();
  const width = 3;
  const height = 3;
  const colorFormat = 'rgba8unorm';
  const historyUsage = Texture.SAMPLE | Texture.RENDER;
  const source = device.createTexture({
    width,
    height,
    format: colorFormat,
    data: makePixels(64),
    usage: Texture.SAMPLE | Texture.COPY_DST
  });
  const output = device.createTexture({
    width,
    height,
    format: colorFormat,
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const velocity = device.createTexture({
    width,
    height,
    format: colorFormat,
    data: new Uint8Array(width * height * 4),
    usage: Texture.SAMPLE | Texture.COPY_DST
  });
  const depth = device.createTexture({
    width,
    height,
    format: 'depth24plus',
    usage: Texture.SAMPLE | Texture.RENDER
  });
  const depthTarget = device.createFramebuffer({width, height, depthStencilAttachment: depth});
  const colorHistory = new GPUTextureHistory(device, {
    width,
    height,
    format: colorFormat,
    usage: historyUsage
  });
  const depthHistory = new GPUTextureHistory(device, {
    width,
    height,
    format: 'rgba16float',
    usage: historyUsage
  });
  const graph = new GPUCommandGraph<TemporalFrame>(device);
  const importView = <Format extends 'rgba8unorm' | 'depth24plus'>(
    id: string,
    texture: Texture,
    format: Format
  ) =>
    graph.createTextureView(
      graph.importTexture(
        {
          id,
          width,
          height,
          format,
          usage: texture.props.usage
        },
        texture
      )
    );
  const colorRoles = importTemporalGraphHistory(graph, 'color-history', colorHistory);
  const depthRoles = importTemporalGraphHistory(graph, 'depth-history', depthHistory);
  addGraphTAA(graph, {
    id: 'taa',
    input: importView('scene-color', source, colorFormat),
    output: importView('resolved-color', output, colorFormat),
    depth: importView('scene-depth', depth, 'depth24plus'),
    velocity: importView('scene-velocity', velocity, colorFormat),
    colorHistory: colorRoles,
    depthHistory: depthRoles
  });
  const compiled = graph.compile();
  const layout = output.computeMemoryLayout();
  const readback = device.createBuffer({
    byteLength: layout.byteLength,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });

  const history = new GPUGraphFrameHistory(
    device,
    [colorRoles.historyTexture, depthRoles.historyTexture],
    {camera: 0}
  );
  /** Record into the existing graph and publish both histories only after submission. */
  async function renderFrame(
    center: number,
    hardwareDepth: number,
    resetHistory = false,
    submit = true
  ) {
    source.writeData(makePixels(center));
    const encoder = device.createCommandEncoder();
    const frame = new GPUGraphFrame(encoder);
    try {
      if (resetHistory) history.invalidate();
      const bindings = history.beginFrame(frame, {camera: center});
      encoder
        .beginRenderPass({
          framebuffer: depthTarget,
          clearColor: false,
          clearDepth: hardwareDepth
        })
        .end();
      compiled.encode(encoder, {
        parameters: {currentJitter: [0, 0], previousJitter: [0, 0], resetHistory: !bindings.valid},
        textures: bindings.textures
      });
      if (!submit) return undefined;
      encoder.copyTextureToBuffer({
        sourceTexture: output,
        destinationBuffer: readback,
        bytesPerRow: layout.bytesPerRow,
        width,
        height
      });
      frame.submit();
      return (await readback.readAsync())[layout.bytesPerRow + 4];
    } finally {
      frame.complete();
    }
  }

  try {
    const missingBindings = device.createCommandEncoder();
    try {
      expect(() =>
        compiled.encode(missingBindings, {
          parameters: {currentJitter: [0, 0], previousJitter: [0, 0], resetHistory: true}
        })
      ).toThrow(/imported texture .* is required/);
    } finally {
      missingBindings.destroy();
    }
    expect(await renderFrame(64, 0.5, true)).toBe(64);
    const submittedCamera = history.previousState;
    const submittedColor = colorHistory.previousTexture;
    const submittedDepth = depthHistory.previousTexture;
    expect(await renderFrame(250, 0.7, false, false)).toBeUndefined();
    expect(history.previousState).toBe(submittedCamera);
    expect(colorHistory.previousTexture).toBe(submittedColor);
    expect(depthHistory.previousTexture).toBe(submittedDepth);
    expect(await renderFrame(128, 0.5)).toBe(70);
    expect(await renderFrame(192, 0.7)).toBe(192);
    expect(await renderFrame(128, 0.7, true)).toBe(128);
  } finally {
    compiled.destroy();
    expect(colorHistory.previousTexture.destroyed).toBe(false);
    expect(depthHistory.previousTexture.destroyed).toBe(false);
    readback.destroy();
    depthTarget.destroy();
    depthHistory.destroy();
    colorHistory.destroy();
    depth.destroy();
    velocity.destroy();
    output.destroy();
    source.destroy();
  }
});

it('publishes independently supplied GTAO and SSGI histories only on submitted frames', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) return context.skip();

  const width = 4;
  const height = 4;
  type LightingFrame = TemporalFrame & {
    projectionMatrix: Readonly<NumberArray16>;
    inverseProjectionMatrix: Readonly<NumberArray16>;
    frameIndex: number;
  };
  const graph = new GPUCommandGraph<LightingFrame>(device);
  const resources: {destroy(): void}[] = [];
  function own<Resource extends {destroy(): void}>(resource: Resource): Resource {
    resources.push(resource);
    return resource;
  }
  function importTexture<Format extends TextureFormat>(
    id: string,
    texture: Texture,
    format: Format
  ) {
    return graph.createTextureView(
      graph.importTexture(
        {
          id,
          width,
          height,
          format,
          usage: texture.props.usage
        },
        texture
      )
    );
  }
  function makeHistory<Format extends TextureFormat>(id: string, format: Format) {
    const pair = own(
      new GPUTextureHistory(graph.device, {
        id,
        width: 2,
        height: 2,
        format,
        usage: Texture.SAMPLE | Texture.RENDER
      })
    );
    return {pair, roles: importTemporalGraphHistory(graph, id, pair)};
  }

  try {
    const sampledColor = (data: Uint8Array) =>
      own(
        device.createTexture({
          width,
          height,
          format: 'rgba8unorm',
          data,
          usage: Texture.SAMPLE | Texture.COPY_DST
        })
      );
    const source = sampledColor(
      new Uint8Array(Array.from({length: width * height}, () => [48, 96, 144, 255]).flat())
    );
    const normal = sampledColor(new Uint8Array(width * height * 4));
    const velocity = sampledColor(new Uint8Array(width * height * 4));
    const depth = own(
      device.createTexture({
        width,
        height,
        format: 'depth24plus',
        usage: Texture.SAMPLE | Texture.RENDER
      })
    );
    const depthTarget = own(
      device.createFramebuffer({width, height, depthStencilAttachment: depth})
    );
    const output = own(
      device.createTexture({
        width,
        height,
        format: 'rgba8unorm',
        usage: Texture.RENDER | Texture.COPY_SRC
      })
    );
    const ao = makeHistory('ao', 'rgba8unorm');
    const aoDepth = makeHistory('ao-depth', 'rgba16float');
    const diffuse = makeHistory('diffuse', 'rgba16float');
    const diffuseDepth = makeHistory('diffuse-depth', 'rgba16float');
    const trace = {
      projectionMatrix: 'projectionMatrix',
      inverseProjectionMatrix: 'inverseProjectionMatrix',
      frameIndex: 'frameIndex'
    } as const;
    const temporal = {
      inverseProjectionMatrix: 'inverseProjectionMatrix',
      currentJitter: 'currentJitter',
      previousJitter: 'previousJitter'
    } as const;
    const sharedBindings = {
      depthTexture: importTexture('depth', depth, 'depth24plus'),
      normalTexture: importTexture('normal', normal, 'rgba8unorm'),
      velocityTexture: importTexture('velocity', velocity, 'rgba8unorm')
    };
    const ambientColor = graph.createTextureView(
      graph.createTransientTexture({
        id: 'ambient-color',
        width,
        height,
        format: 'rgba8unorm',
        usage: Texture.SAMPLE | Texture.RENDER
      })
    );
    graph.add<GraphEffectsProps<LightingFrame, readonly [GTAOEffectOptions]>>(gpuEffects, {
      id: 'ambient-occlusion',
      input: importTexture('source', source, 'rgba8unorm'),
      output: ambientColor,
      bindings: sharedBindings,
      effects: [
        {
          effect: gtao,
          options: {resolutionScale: 0.5},
          history: {gtaoHistory: ao.roles, gtaoHistoryDepth: aoDepth.roles},
          frameUniforms: {gtaoEvaluate: trace, gtaoTemporal: temporal},
          resetUniforms: {gtaoTemporal: {historyWeight: 0}}
        }
      ]
    });
    graph.add<GraphEffectsProps<LightingFrame, readonly [SSGIEffectOptions]>>(gpuEffects, {
      id: 'indirect-lighting',
      input: graph.getContribution<GPUGraphEffectsResult>('ambient-occlusion').output,
      output: importTexture('output', output, 'rgba8unorm'),
      bindings: sharedBindings,
      effects: [
        {
          effect: ssgi,
          options: {resolutionScale: 0.5},
          history: {ssgiHistory: diffuse.roles, ssgiHistoryDepth: diffuseDepth.roles},
          frameUniforms: {ssgiTrace: trace, ssgiTemporal: temporal},
          resetUniforms: {ssgiTemporal: {historyWeight: 0}}
        }
      ]
    });
    const compiled = own(graph.compile());
    expect(compiled.stats.physicalTransientTextureCount).toBeLessThan(
      compiled.stats.logicalTransientTextureCount
    );
    const layout = output.computeMemoryLayout();
    const readback = own(
      device.createBuffer({byteLength: layout.byteLength, usage: Buffer.COPY_DST | Buffer.MAP_READ})
    );
    const projectionMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as const;
    const ambientHistory = new GPUGraphFrameHistory(
      device,
      [ao.roles.historyTexture, aoDepth.roles.historyTexture],
      -1
    );
    const diffuseHistory = new GPUGraphFrameHistory(
      device,
      [diffuse.roles.historyTexture, diffuseDepth.roles.historyTexture],
      -1
    );
    const pairs = [ao.pair, aoDepth.pair, diffuse.pair, diffuseDepth.pair];
    let publishedIndex = -1;
    for (const [frameIndex, shouldSubmit] of [false, true, false, true].entries()) {
      const previousTextures = pairs.map(pair => pair.previousTexture);
      const currentTextures = pairs.map(pair => pair.currentTexture);
      const encoder = device.createCommandEncoder();
      const frame = new GPUGraphFrame(encoder);
      device.handle.pushErrorScope('validation');
      try {
        const ambient = ambientHistory.beginFrame(frame, frameIndex);
        const indirect = diffuseHistory.beginFrame(frame, frameIndex);
        for (const binding of [ambient, indirect]) {
          expect(binding.previousState).toBe(publishedIndex);
          expect(binding.valid).toBe(publishedIndex >= 0);
        }
        encoder.beginRenderPass({framebuffer: depthTarget, clearColor: false, clearDepth: 1}).end();
        compiled.encode(encoder, {
          parameters: {
            projectionMatrix,
            inverseProjectionMatrix: projectionMatrix,
            frameIndex,
            currentJitter: [0, 0],
            previousJitter: [0, 0],
            resetHistory: !ambient.valid || !indirect.valid
          },
          textures: {...ambient.textures, ...indirect.textures}
        });
        if (shouldSubmit) {
          encoder.copyTextureToBuffer({
            sourceTexture: output,
            destinationBuffer: readback,
            bytesPerRow: layout.bytesPerRow,
            width,
            height
          });
          frame.submit();
        }
        expect(ambientHistory.previousState).toBe(publishedIndex);
        expect(diffuseHistory.previousState).toBe(publishedIndex);
        for (const [index, pair] of pairs.entries()) {
          expect(pair.previousTexture).toBe(previousTextures[index]);
        }
      } finally {
        frame.complete();
        expect(await device.handle.popErrorScope()).toBeNull();
      }

      if (shouldSubmit) publishedIndex = frameIndex;
      expect(ambientHistory.previousState).toBe(publishedIndex);
      expect(diffuseHistory.previousState).toBe(publishedIndex);
      for (const [index, pair] of pairs.entries()) {
        expect(pair.previousTexture).toBe(
          (shouldSubmit ? currentTextures : previousTextures)[index]
        );
        expect(pair.currentTexture).toBe(
          (shouldSubmit ? previousTextures : currentTextures)[index]
        );
      }
      if (shouldSubmit) {
        const bytes = await readback.readAsync();
        expect(Array.from(bytes.slice(layout.bytesPerRow + 4, layout.bytesPerRow + 8))).toEqual([
          48, 96, 144, 255
        ]);
      } else {
        expect(encoder.destroyed).toBe(true);
      }
    }
  } finally {
    for (const resource of resources.reverse()) resource.destroy();
  }
});

it.each([
  'velocity',
  'camera'
] as const)('graph SSR restores $0 history weight after a reset and rejects disocclusion', async (reprojection, context) => {
  const device = await getWebGPUTestDevice();
  if (!device) return context.skip();
  const width = 4;
  const height = 4;
  const graph = new GPUCommandGraph<TemporalFrame>(device);
  const resources: {destroy(): void}[] = [];
  function own<Resource extends {destroy(): void}>(resource: Resource): Resource {
    resources.push(resource);
    return resource;
  }
  function makeView<Format extends TextureFormat>(id: string, texture: Texture, format: Format) {
    return graph.createTextureView(
      graph.importTexture(
        {
          id,
          format,
          width: texture.width,
          height: texture.height,
          usage: texture.props.usage
        },
        texture
      )
    );
  }
  function makeHistory<Format extends TextureFormat>(id: string, format: Format, size = 2) {
    const pair = own(
      new GPUTextureHistory(graph.device, {
        id,
        format,
        width: size,
        height: size,
        usage: Texture.SAMPLE | Texture.RENDER
      })
    );
    return {pair, roles: importTemporalGraphHistory(graph, id, pair)};
  }
  try {
    const source = own(
      device.createTexture({
        width,
        height,
        format: 'rgba8unorm',
        usage: Texture.SAMPLE | Texture.COPY_DST,
        data: new Uint8Array(width * height * 4)
      })
    );
    const normal = own(
      device.createTexture({
        width,
        height,
        format: 'rgba8unorm',
        usage: Texture.SAMPLE | Texture.COPY_DST,
        data: Uint8Array.from(Array.from({length: width * height}, () => [128, 128, 255, 0]).flat())
      })
    );
    const velocity = own(
      device.createTexture({
        width,
        height,
        format: 'rgba8unorm',
        usage: Texture.SAMPLE | Texture.COPY_DST,
        data: new Uint8Array(width * height * 4)
      })
    );
    const depth = own(
      device.createTexture({
        width,
        height,
        format: 'depth24plus',
        usage: Texture.SAMPLE | Texture.RENDER
      })
    );
    const depthTarget = own(
      device.createFramebuffer({width, height, depthStencilAttachment: depth})
    );
    const output = own(
      device.createTexture({
        width,
        height,
        format: 'rgba8unorm',
        usage: Texture.RENDER | Texture.COPY_SRC
      })
    );
    const reflection = makeHistory('reflection', 'rgba16float');
    const previousDepth = makeHistory(
      'reflection-depth',
      reprojection === 'camera' ? 'rgba8unorm' : 'rgba16float',
      reprojection === 'camera' ? width : 2
    );
    const previousNormal =
      reprojection === 'camera' ? makeHistory('reflection-normal', 'rgba8unorm', width) : undefined;
    const history = {
      ssrHistory: reflection.roles,
      ssrHistoryDepth: previousDepth.roles,
      ...(previousNormal ? {ssrHistoryNormal: previousNormal.roles} : {})
    };
    graph.add(
      new GPUCommandEffectOperation<TemporalFrame>({
        id: 'ssr',
        input: makeView('color', source, 'rgba8unorm'),
        output: makeView('output', output, 'rgba8unorm'),
        bindings: {
          depthTexture: makeView('depth', depth, 'depth24plus'),
          normalTexture: makeView('normal', normal, 'rgba8unorm'),
          ...(reprojection === 'velocity'
            ? {velocityTexture: makeView('velocity', velocity, 'rgba8unorm')}
            : {})
        },
        effects: [
          {
            effect: ssr,
            options: {quality: 'balanced' as const, reprojection},
            history,
            // Deliberately miss all new rays so retained confidence is visible.
            uniforms: {ssrTrace: {intensity: 0}, ssrComposite: {debugMode: 1}},
            frameUniforms: {
              ssrTemporal: {currentJitter: 'currentJitter', previousJitter: 'previousJitter'}
            },
            resetUniforms: {
              [reprojection === 'camera' ? 'ssrCameraTemporal' : 'ssrTemporal']: {historyWeight: 0}
            }
          }
        ]
      })
    );
    const compiled = own(graph.compile());
    const layout = output.computeMemoryLayout();
    const readback = own(
      device.createBuffer({byteLength: layout.byteLength, usage: Buffer.COPY_DST | Buffer.MAP_READ})
    );
    const histories = [reflection, previousDepth, ...(previousNormal ? [previousNormal] : [])];

    async function renderFrame(resetHistory: boolean, currentDepth: number): Promise<number> {
      const encoder = graph.device.createCommandEncoder();
      const targets = [
        {texture: reflection.pair.previousTexture, color: [1, 0, 0, 1] as const},
        {
          texture: previousDepth.pair.previousTexture,
          color:
            reprojection === 'camera' ? ([128 / 255, 0, 0, 1] as const) : ([0.5, 0, 0, 1] as const)
        },
        ...(previousNormal
          ? [
              {
                texture: previousNormal.pair.previousTexture,
                color: [128 / 255, 128 / 255, 1, 0] as const
              }
            ]
          : [])
      ].map(({texture, color}) => ({
        framebuffer: graph.device.createFramebuffer({
          width: texture.width,
          height: texture.height,
          colorAttachments: [texture]
        }),
        color
      }));
      try {
        for (const {framebuffer, color} of targets) {
          encoder.beginRenderPass({framebuffer, clearColor: [...color]}).end();
        }
        encoder
          .beginRenderPass({framebuffer: depthTarget, clearColor: false, clearDepth: currentDepth})
          .end();
        compiled.encode(encoder, {
          parameters: {currentJitter: [0, 0], previousJitter: [0, 0], resetHistory},
          textures: Object.assign({}, ...histories.map(({roles}) => roles.getBindings()))
        });
        encoder.copyTextureToBuffer({
          sourceTexture: output,
          destinationBuffer: readback,
          bytesPerRow: layout.bytesPerRow,
          width,
          height
        });
        graph.device.submit(encoder.finish());
        for (const {pair} of histories) pair.advance();
        return (await readback.readAsync())[layout.bytesPerRow + 4];
      } finally {
        for (const {framebuffer} of targets) framebuffer.destroy();
        encoder.destroy();
      }
    }

    expect(await renderFrame(true, 0.5)).toBe(0);
    expect(await renderFrame(false, 0.5)).toBeCloseTo(204, -1);
    expect(await renderFrame(false, 0.75)).toBe(0);
  } finally {
    for (const resource of resources.reverse()) resource.destroy();
  }
});
