// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer, Texture, type TextureFormat} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph, GPUTextureHistory} from '@luma.gl/graph/gpu-graph';
import {
  GPUCommandEffectOperation,
  clusteredVolumetricLighting,
  importTemporalGraphHistory,
  type SceneEffectAttachments,
  type TemporalFrame
} from '@luma.gl/engine/effects';

/** A near/far depth boundary gives the temporal neighborhood distinct transmittance. */
const DEPTH_SOURCE = /* wgsl */ `
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let vertices = array(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
  return vec4f(vertices[index], 0., 1.);
}
@fragment fn fragmentMain(@builtin(position) position: vec4f) -> @builtin(frag_depth) f32 {
  return select(0.8, 0.35, position.x < 4.);
}
`;

it.each([
  1, 0.5
])('retains and rejects volumetric graph history at %s scale', async (scale, context) => {
  const device = await getWebGPUTestDevice();
  if (!device) return context.skip();
  const size = 6;
  const historySize = Math.round(size * scale);
  const graph = new GPUCommandGraph<TemporalFrame>(device);
  const resources: {destroy(): void}[] = [];
  /** Releases test-owned resources in reverse dependency order. */
  function own<Resource extends {destroy(): void}>(resource: Resource): Resource {
    resources.push(resource);
    return resource;
  }

  /** Imports a whole sampleable texture with its public format. */
  function importView<Format extends TextureFormat>(id: string, texture: Texture, format: Format) {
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

  /** Creates a borrowed storage binding and preserves its graph dependency. */
  function importStorage(id: string, data: Float32Array | Uint32Array) {
    const usage = Buffer.STORAGE | Buffer.COPY_DST;
    const buffer = own(device.createBuffer({id, data, usage}));
    return graph.importBuffer({id, byteLength: buffer.byteLength, usage}, buffer);
  }

  /** Allocates and imports a retained previous/current pair. */
  function makeHistory<Format extends TextureFormat>(id: string, format: Format) {
    const texture = own(
      new GPUTextureHistory(device, {
        id,
        format,
        width: historySize,
        height: historySize,
        usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_SRC | Texture.COPY_DST
      })
    );
    return {texture, roles: importTemporalGraphHistory(graph, id, texture)};
  }

  try {
    const source = own(
      device.createTexture({
        width: size,
        height: size,
        format: 'rgba8unorm',
        data: new Uint8Array(size * size * 4)
      })
    );
    const velocity = own(
      device.createTexture({
        width: size,
        height: size,
        format: 'rg16float',
        usage: Texture.SAMPLE | Texture.COPY_DST,
        data: new Uint16Array(size * size * 2)
      })
    );
    const depth = graph.createTextureView(
      graph.createTransientTexture({
        id: 'scene-depth',
        width: size,
        height: size,
        format: 'depth32float',
        usage: Texture.SAMPLE | Texture.RENDER
      })
    );
    const output = own(
      device.createTexture({
        width: size,
        height: size,
        format: 'rgba8unorm',
        usage: Texture.RENDER
      })
    );
    graph.addRenderPass({
      id: 'scene-depth-capture',
      attachments: {colorAttachments: [], depthStencilAttachment: depth},
      compile: () => {
        const vertex = device.createShader({stage: 'vertex', source: DEPTH_SOURCE});
        const fragment = device.createShader({stage: 'fragment', source: DEPTH_SOURCE});
        const pipeline = device.createRenderPipeline({
          vs: vertex,
          fs: fragment,
          topology: 'triangle-list',
          colorAttachmentFormats: [],
          depthStencilAttachmentFormat: 'depth32float',
          parameters: {depthWriteEnabled: true, depthCompare: 'always'}
        });
        return {
          encode: ({renderPass}) => {
            renderPass.setPipeline(pipeline);
            renderPass.draw({vertexCount: 3});
          },
          destroy: () => {
            pipeline.destroy();
            fragment.destroy();
            vertex.destroy();
          }
        };
      }
    });
    const radiance = makeHistory('volume-radiance', 'rgba16float');
    const depthHistory = makeHistory('volume-depth', 'rg16float');
    const {color, ...bindings} = {
      color: importView('scene-color', source, 'rgba8unorm'),
      depthTexture: depth,
      velocityTexture: importView('scene-motion', velocity, 'rg16float')
    } satisfies SceneEffectAttachments<ReturnType<typeof importView>>;
    const pointLights = importStorage('pointLights', new Float32Array(8));
    const clusterLightCounts = importStorage('clusterLightCounts', new Uint32Array(1));
    const clusterLightIndices = importStorage('clusterLightIndices', new Uint32Array(1));
    graph.add(
      new GPUCommandEffectOperation<TemporalFrame>({
        id: 'volume',
        input: color,
        output: importView('scene-output', output, 'rgba8unorm'),
        bindings,
        effects: [
          {
            effect: clusteredVolumetricLighting,
            options: {resolutionScale: scale},
            storage: {pointLights, clusterLightCounts, clusterLightIndices},
            history: {
              clusteredVolumeHistory: radiance.roles,
              clusteredVolumeDepthHistory: depthHistory.roles
            },
            frameUniforms: {
              clusteredVolumetricTemporal: {
                currentJitter: 'currentJitter',
                previousJitter: 'previousJitter'
              }
            },
            resetUniforms: {clusteredVolumetricTemporal: {historyWeight: 0}},
            uniforms: {
              clusteredVolumetricTrace: {
                density: 1,
                heightFalloff: 0,
                maxDistance: 1,
                sampleCount: 8,
                pointLightCount: 0,
                directionalIntensity: 0,
                pointLightIntensity: 0
              }
            }
          }
        ]
      })
    );
    const compiled = own(graph.compile());
    const trace = compiled.preflight.nodes.find(node =>
      node.id.endsWith('clusteredVolumetricTrace')
    );
    expect(trace?.resources?.filter(resource => resource.usage === 'storage-read')).toHaveLength(3);

    /** Seeds previous history and reads transmittance before advancing both roles together. */
    async function drawFrame(
      resetHistory: boolean,
      previousDepth: number,
      frameJitter: Pick<TemporalFrame, 'currentJitter' | 'previousJitter'> = {
        currentJitter: [0, 0],
        previousJitter: [0, 0]
      },
      shiftDepthBoundary = false
    ): Promise<number> {
      const previousRadiance = device.createFramebuffer({
        width: historySize,
        height: historySize,
        colorAttachments: [radiance.texture.previousTexture]
      });
      const previousLinearDepth = device.createFramebuffer({
        width: historySize,
        height: historySize,
        colorAttachments: [depthHistory.texture.previousTexture]
      });
      const encoder = device.createCommandEncoder();
      const layout = radiance.texture.currentTexture.computeMemoryLayout();
      const readback = device.createBuffer({
        usage: Buffer.COPY_DST | Buffer.MAP_READ,
        byteLength: layout.byteLength
      });
      try {
        encoder.beginRenderPass({framebuffer: previousRadiance, clearColor: [0, 0, 0, 0]}).end();
        if (shiftDepthBoundary) {
          const depthPixels = Float16Array.from(
            {length: historySize * historySize * 2},
            (_, channel) =>
              channel % 2 === 0 &&
              Math.floor(channel / 2) % historySize >= Math.floor(historySize / 2)
                ? previousDepth
                : 0
          );
          depthHistory.texture.previousTexture.writeData(depthPixels);
        } else {
          encoder
            .beginRenderPass({
              framebuffer: previousLinearDepth,
              clearColor: [previousDepth, 0, 0, 1]
            })
            .end();
        }
        compiled.encode(encoder, {
          parameters: {...frameJitter, resetHistory},
          textures: {...radiance.roles.getBindings(), ...depthHistory.roles.getBindings()}
        });
        encoder.copyTextureToBuffer({
          sourceTexture: radiance.texture.currentTexture,
          destinationBuffer: readback,
          bytesPerRow: layout.bytesPerRow,
          width: historySize,
          height: historySize
        });
        device.submit(encoder.finish());
        radiance.texture.advance();
        depthHistory.texture.advance();
        const bytes = await readback.readAsync();
        const center = Math.floor(historySize / 2);
        const offset = center * layout.bytesPerRow + center * 8 + 6;
        // Positive finite half-floats have the same order as their unsigned bit patterns.
        return new DataView(bytes.buffer, bytes.byteOffset).getUint16(offset, true);
      } finally {
        readback.destroy();
        encoder.destroy();
        previousRadiance.destroy();
        previousLinearDepth.destroy();
      }
    }

    const withoutHistory = await drawFrame(true, 0.35);
    expect(withoutHistory).toBeGreaterThan(0);
    expect(await drawFrame(false, 0.35)).toBeLessThan(withoutHistory);
    expect(await drawFrame(false, 0.05)).toBe(withoutHistory);
    // An invalid velocity forces camera reprojection. With identity camera
    // transforms, one texel of jitter should select the neighboring depth.
    velocity.writeData(new Float16Array(size * size * 2).fill(2));
    expect(await drawFrame(false, 0.35, undefined, true)).toBeLessThan(withoutHistory);
    expect(
      await drawFrame(
        false,
        0.35,
        {
          currentJitter: [1 / historySize, 0],
          previousJitter: [0, 0]
        },
        true
      )
    ).toBe(withoutHistory);
    expect(
      await drawFrame(
        false,
        0.35,
        {
          currentJitter: [0, 0],
          previousJitter: [-1 / historySize, 0]
        },
        true
      )
    ).toBe(withoutHistory);
  } finally {
    for (const resource of resources.reverse()) resource.destroy();
  }
});
