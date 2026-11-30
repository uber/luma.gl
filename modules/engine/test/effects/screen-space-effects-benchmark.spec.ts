// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/// <reference types="vite/client" />

import {Buffer, Texture, type CommandEncoder, type Device} from '@luma.gl/core';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {CubeGeometry, EffectRenderer, Model} from '@luma.gl/engine';
import {gtao, ssr} from '@luma.gl/engine/effects';
import type {ShaderModule} from '@luma.gl/shaders';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, test} from 'vitest';
import {
  captureReplayFrame,
  frameName,
  packReplayRows,
  writeReplayBytes,
  writeReplayManifest,
  writeReplayJson
} from './screen-space-effects-replay';

/** Render extent used by both effects and all compared modes. */
const WIDTH = 640;
/** Render extent used by both effects and all compared modes. */
const HEIGHT = 360;
/** Length of each static hold and moving sequence. */
const PHASE_FRAMES = 16;
/** Enable frame capture for native reference runners. */
const EXPORT_REPLAY = import.meta.env['VITE_LUMA_EFFECTS_REPLAY'] === '1';

/** Scene uniforms shared by the boxes and floor. */
const sceneUniforms = {
  name: 'benchmarkScene',
  uniformTypes: {
    projection: 'mat4x4<f32>',
    view: 'mat4x4<f32>',
    size: 'vec3<f32>',
    position: 'vec3<f32>',
    previousPosition: 'vec3<f32>',
    color: 'vec4<f32>'
  }
} as const satisfies ShaderModule;

/** Rasterizes scene color, view normals/roughness, and unjittered motion. */
const SCENE_SHADER = /* wgsl */ `
struct SceneUniforms {
  projection: mat4x4f,
  view: mat4x4f,
  size: vec3f,
  position: vec3f,
  previousPosition: vec3f,
  color: vec4f,
};
@group(0) @binding(auto) var<uniform> benchmarkScene: SceneUniforms;
struct Attributes {
  @location(0) positions: vec3f,
  @location(1) normals: vec3f,
};
struct SceneVertex {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) currentClip: vec4f,
  @location(2) previousClip: vec4f,
};
struct SceneTargets {
  @location(0) color: vec4f,
  @location(1) normal: vec4f,
  @location(2) motion: vec2f,
};
@vertex fn vertexMain(attributes: Attributes) -> SceneVertex {
  let localPosition = attributes.positions * benchmarkScene.size;
  let transform = benchmarkScene.projection * benchmarkScene.view;
  let current = transform * vec4f(localPosition + benchmarkScene.position, 1.0);
  let previous = transform * vec4f(localPosition + benchmarkScene.previousPosition, 1.0);
  let normal = (benchmarkScene.view * vec4f(attributes.normals, 0.0)).xyz;
  return SceneVertex(current, normal, current, previous);
}
@fragment fn fragmentMain(vertex: SceneVertex) -> SceneTargets {
  let normal = normalize(vertex.normal);
  let current = vertex.currentClip.xy / vertex.currentClip.w;
  let previous = vertex.previousClip.xy / vertex.previousClip.w;
  let shade = 0.65 + 0.35 * max(0.0, dot(normal, vec3f(0.408, 0.816, 0.408)));
  return SceneTargets(
    vec4f(benchmarkScene.color.rgb * shade, 1.0),
    vec4f(normal * 0.5 + 0.5, benchmarkScene.color.a),
    (current - previous) * vec2f(0.5, -0.5)
  );
}
`;

/** Creates a glossy floor, rough wall, colored blocker, and a thin post. */
function createScene(device: Device) {
  const usage = Texture.RENDER | Texture.SAMPLE | (EXPORT_REPLAY ? Texture.COPY_SRC : 0);
  const extent = {width: WIDTH, height: HEIGHT, usage};
  const color = device.createTexture({...extent, format: 'rgba8unorm'});
  const normalTexture = device.createTexture({...extent, format: 'rgba8unorm'});
  const velocityTexture = device.createTexture({...extent, format: 'rg16float'});
  const depthTexture = device.createTexture({...extent, format: 'depth32float'});
  const framebuffer = device.createFramebuffer({
    width: WIDTH,
    height: HEIGHT,
    colorAttachments: [color, normalTexture, velocityTexture],
    depthStencilAttachment: depthTexture
  });
  const projection = new Matrix4()
    .perspective({
      fovy: Math.PI / 3,
      aspect: WIDTH / HEIGHT,
      near: 0.1,
      far: 30
    })
    .multiplyLeft(new Matrix4([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 1]));
  const inverseProjectionMatrix = projection.clone().invert();
  const view = new Matrix4().lookAt({eye: [0, 2.7, 5.4], center: [0, 0.55, -0.8], up: [0, 1, 0]});
  const objects = [
    {name: 'floor', size: [4, 0.08, 4], position: [0, -0.08, -0.5], color: [0.23, 0.26, 0.3, 0.2]},
    {name: 'wall', size: [4, 1.4, 0.08], position: [0, 1.4, -3.5], color: [0.5, 0.3, 0.12, 0.8]},
    {
      name: 'blocker',
      size: [0.45, 0.65, 0.35],
      position: [-0.8, 0.65, -1],
      color: [1, 0.2, 0.08, 0.55]
    },
    {
      name: 'post',
      size: [0.035, 0.65, 0.035],
      position: [0.65, 0.65, -0.4],
      color: [0.08, 0.65, 1, 0.35]
    }
  ].map(object => ({
    ...object,
    model: new Model(device, {
      id: object.name,
      source: SCENE_SHADER,
      modules: [sceneUniforms],
      geometry: new CubeGeometry({indices: true}),
      colorAttachmentFormats: ['rgba8unorm', 'rgba8unorm', 'rg16float'],
      depthStencilAttachmentFormat: 'depth32float',
      parameters: {depthWriteEnabled: true, depthCompare: 'less'}
    })
  }));
  return {
    color,
    view,
    bindings: {normalTexture, velocityTexture, depthTexture},
    projection,
    inverseProjectionMatrix,
    /** Draws both transforms needed to reconstruct the blocker motion. */
    draw(position: number, previousPosition: number) {
      const encoder = device.createCommandEncoder();
      try {
        for (const object of objects) {
          const moving = object.name === 'blocker';
          object.model.shaderInputs.setProps({
            benchmarkScene: {
              projection,
              view,
              size: object.size,
              color: object.color,
              position: moving ? [position, 0.65, -1] : object.position,
              previousPosition: moving ? [previousPosition, 0.65, -1] : object.position
            }
          });
          object.model.predraw(encoder);
        }
        const pass = encoder.beginRenderPass({
          framebuffer,
          clearColors: [
            new Float32Array([0, 0, 0, 1]),
            new Float32Array([0.5, 0.5, 1, 1]),
            new Float32Array([0, 0, 0, 0])
          ],
          clearDepth: 1
        });
        for (const {model} of objects) model.draw(pass);
        pass.end();
        device.submit(encoder.finish());
      } finally {
        encoder.destroy();
      }
    },
    /** Releases the benchmark-owned capture resources. */
    destroy() {
      for (const {model} of objects) model.destroy();
      framebuffer.destroy();
      for (const texture of [color, normalTexture, velocityTexture, depthTexture])
        texture.destroy();
    }
  };
}

/** Returns nearest-rank timing percentiles in milliseconds. */
function summarizeTimings(samples: number[]) {
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    medianMs: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p90Ms: sorted[Math.ceil(sorted.length * 0.9) - 1]
  };
}

/** Accumulates frame-to-frame RGB changes over the frame and its affected pixels. */
function measureChange(
  current: Uint8Array,
  previous: Uint8Array,
  rowStride: number,
  neutral: number
) {
  let affectedPixels = 0;
  let squaredChange = 0;
  let affectedSquaredChange = 0;
  for (let row = 0; row < HEIGHT; row++) {
    for (let column = 0; column < WIDTH; column++) {
      const offset = row * rowStride + column * 4;
      let pixelChange = 0;
      let affected = false;
      for (let channel = offset; channel < offset + 3; channel++) {
        pixelChange += ((current[channel] - previous[channel]) / 255) ** 2;
        affected ||=
          Math.abs(current[channel] - neutral) > 2 || Math.abs(previous[channel] - neutral) > 2;
      }
      squaredChange += pixelChange;
      if (affected) {
        affectedPixels++;
        affectedSquaredChange += pixelChange;
      }
    }
  }
  return {affectedPixels, squaredChange, affectedSquaredChange};
}

/** Baseline for issue #4059 using the production declarative velocity-history paths. */
test('measures rendered GTAO and SSR pass time and temporal stability', async context => {
  const device = await webgpuAdapter.create({
    createCanvasContext: {canvas: document.createElement('canvas')},
    featureLevel: 'core-max',
    debugGPUTime: true
  });
  try {
    const timestamps = device._enableDebugGPUTime();
    if (!timestamps) return context.skip('WebGPU timestamp queries unavailable');
    device.getCanvasContext().setDrawingBufferSize(WIDTH, HEIGHT);
    const scene = createScene(device);
    const {bytesPerRow, byteLength} = scene.color.computeMemoryLayout();
    const readback = device.createBuffer({byteLength, usage: Buffer.COPY_DST | Buffer.MAP_READ});
    const frameHashes: string[] = [];
    let sceneHash: string | undefined;
    try {
      for (const effectName of ['gtao', 'ssr'] as const) {
        const results = [];
        for (const history of [false, true]) {
          const renderer =
            effectName === 'gtao'
              ? new EffectRenderer(device, {
                  colorFormat: 'rgba8unorm',
                  effects: [{effect: gtao, options: {resolutionScale: 0.5, composition: 'color'}}]
                })
              : new EffectRenderer(device, {
                  colorFormat: 'rgba8unorm',
                  effects: [{effect: ssr, options: {quality: 'balanced'}}]
                });
          renderer.resize([WIDTH, HEIGHT]);
          const timings: number[] = [];
          const changes = ['static', 'motion', 'settled'].map(phase => ({
            phase,
            squaredChange: 0,
            affectedSquaredChange: 0,
            affectedPixels: 0,
            framePairs: 0
          }));
          let previous: Uint8Array | undefined;
          let previousPosition = -0.8;
          let passCount = 0;
          try {
            for (let frame = 0; frame < PHASE_FRAMES * 3; frame++) {
              const phase = Math.floor(frame / PHASE_FRAMES);
              const position =
                -0.8 + 1.6 * Math.min(1, Math.max(0, (frame - PHASE_FRAMES + 1) / PHASE_FRAMES));
              scene.draw(position, previousPosition);
              previousPosition = position;
              if (EXPORT_REPLAY && effectName === 'gtao' && !history) {
                const {normalTexture, velocityTexture, depthTexture} = scene.bindings;
                frameHashes.push(
                  await captureReplayFrame(frame, [
                    scene.color,
                    normalTexture,
                    velocityTexture,
                    depthTexture
                  ])
                );
              }
              const encoder: CommandEncoder = device.commandEncoder;
              const {projection, inverseProjectionMatrix} = scene;
              const output = renderer.encodeToTexture(encoder, {
                sourceTexture: scene.color,
                bindings: scene.bindings,
                uniforms: {
                  gtaoEvaluate: {
                    projectionMatrix: projection,
                    inverseProjectionMatrix,
                    radius: 1,
                    frameIndex: frame
                  },
                  gtaoTemporal: {inverseProjectionMatrix, ...(history ? {} : {historyWeight: 0})},
                  gtaoComposite: {debugMode: 1},
                  ssrTrace: {
                    projectionMatrix: projection,
                    inverseProjectionMatrix,
                    frameIndex: frame
                  },
                  ssrTemporal: {inverseProjectionMatrix, ...(history ? {} : {historyWeight: 0})},
                  ssrSpatial: {inverseProjectionMatrix},
                  ssrComposite: {inverseProjectionMatrix, debugMode: 1}
                }
              });
              if (!output) throw new Error('Missing benchmark output');
              encoder.copyTextureToBuffer({
                sourceTexture: output,
                destinationBuffer: readback,
                bytesPerRow,
                width: WIDTH,
                height: HEIGHT
              });
              const slots = encoder.getTimeProfilingSlotCount();
              const snapshot = encoder.captureTimestampQuerySet?.(timestamps);
              if (!snapshot) throw new Error('Missing GPU timestamp snapshot');
              device.submit();
              const values = await snapshot.readResults({firstQuery: 0, queryCount: slots});
              let nanoseconds = 0n;
              for (let slot = 0; slot < slots; slot += 2)
                nanoseconds += values[slot + 1] - values[slot];
              if (frame >= 8) {
                timings.push(Number(nanoseconds) / 1e6);
                passCount = slots / 2;
              }
              const pixels = await readback.readAsync();
              if (EXPORT_REPLAY && history) {
                sceneHash ??= await writeReplayManifest({
                  version: 1,
                  width: WIDTH,
                  height: HEIGHT,
                  phaseFrames: PHASE_FRAMES,
                  projection: Array.from(scene.projection),
                  inverseProjection: Array.from(scene.inverseProjectionMatrix),
                  view: Array.from(scene.view),
                  inverseView: Array.from(scene.view.clone().invert()),
                  frameHashes
                });
                await writeReplayBytes(
                  `${effectName}/${frameName(frame)}.rgba8`,
                  packReplayRows(pixels, WIDTH, HEIGHT, bytesPerRow)
                );
              }
              if (
                previous &&
                frame % PHASE_FRAMES !== 0 &&
                (phase === 1 || frame % PHASE_FRAMES >= 8)
              ) {
                const change = measureChange(
                  pixels,
                  previous,
                  bytesPerRow,
                  effectName === 'gtao' ? 255 : 0
                );
                changes[phase].squaredChange += change.squaredChange;
                changes[phase].affectedSquaredChange += change.affectedSquaredChange;
                changes[phase].affectedPixels += change.affectedPixels;
                changes[phase].framePairs++;
              }
              previous = pixels;
            }
            if (EXPORT_REPLAY && history) {
              await writeReplayJson(`${effectName}/run.json`, {
                implementation: 'luma.gl',
                effect: effectName,
                adapter: device.info,
                timedScope: 'Sum of GPU effect passes including seed and debug composite',
                options:
                  effectName === 'gtao'
                    ? {resolutionScale: 0.5, radius: 1, historyWeight: 0.88}
                    : {quality: 'balanced', reprojection: 'velocity', historyWeight: 0.8},
                warmupFrames: 8,
                gpuMilliseconds: timings,
                sceneHash
              });
            }
            expect(timings.some(time => time > 0)).toBe(true);
            for (const {affectedPixels} of changes) expect(affectedPixels).toBeGreaterThan(0);
            results.push({
              history,
              passCount,
              samples: timings.length,
              ...summarizeTimings(timings),
              stability: changes.map(
                ({phase, squaredChange, affectedSquaredChange, affectedPixels, framePairs}) => ({
                  phase,
                  framePairs,
                  affectedPixelPairs: affectedPixels,
                  rmsRgb: Math.sqrt(squaredChange / (WIDTH * HEIGHT * framePairs * 3)),
                  affectedRmsRgb: Math.sqrt(affectedSquaredChange / (affectedPixels * 3))
                })
              )
            });
          } finally {
            renderer.destroy();
          }
        }
        console.log(
          JSON.stringify({
            effect: effectName,
            width: WIDTH,
            height: HEIGHT,
            adapter: device.info,
            browser: navigator.userAgent,
            results
          })
        );
      }
    } finally {
      readback.destroy();
      scene.destroy();
    }
  } finally {
    device._disableDebugGPUTime();
    device.destroy();
  }
}, 180_000);
