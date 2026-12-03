// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {adaptSplatTopology} from '../../../src/splats/training/splat-topology';
import {Buffer, Texture} from '@luma.gl/core/api';
import {makeGPUSplatData, SplatRenderer} from '@luma.gl/engine/splats';
import {trainSplatScene} from '@luma.gl/engine/splats/training';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import {
  addSphericalHarmonicTraining,
  copyAppearanceRows
} from '../../../src/splats/training/spherical-harmonic-training';
import {addSplatComputePass} from '../../../src/splats/training/splat-compute-pass';
import {evaluateSplatSphericalHarmonics} from '../../../src/splats/splat-spherical-harmonics';

it('matches renderer RGB and differentiates the exported SH layout and camera-to-splat direction', async () => {
  const device = await getWebGPUTestDevice('core-max');
  if (!device) return;
  const graph = new GPUCommandGraph(device, {id: 'appearance-reference'});
  const buffers: Buffer[] = [];
  function storage(id: string, data: Float32Array) {
    const buffer = device!.createBuffer({
      id,
      data,
      usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC
    });
    buffers.push(buffer);
    return {
      buffer,
      handle: graph.importBuffer({id, byteLength: buffer.byteLength, usage: buffer.usage}, buffer)
    };
  }
  try {
    const world = Float32Array.of(2, 0.5, 4, 1, 1, 1, 1, 0, 0, 0, 0.5, 0.4, 0.3, 0.6);
    const coefficients = Float32Array.from({length: 9}, (_, index) => 0.4 * Math.sin(index + 1));
    coefficients[1] = 4; // The renderer clamps negative linear radiance before blending.
    // Camera center (1,-1,0.5), with a nonidentity world-to-camera rotation.
    const camera = Float32Array.of(0, -1, 0, -1, 1, 0, 0, -1, 0, 0, 1, -0.5, 16, 16, 4, 4);
    const parameters = storage('world', world),
      appearance = storage('coefficients', coefficients);
    const cameraBuffer = storage('camera', camera),
      rgb = storage('rgb', new Float32Array(3)),
      worldGradient = storage('world-gradient', new Float32Array(14)),
      shGradient = storage('sh-gradient', new Float32Array(9));
    const weights = [0.7, -0.4, 0.2];
    addSphericalHarmonicTraining(
      graph,
      1,
      {world: parameters.handle, camera: cameraBuffer.handle, coefficients: appearance.handle},
      {worldGradients: worldGradient.handle, coefficientGradients: shGradient.handle},
      (conditioned, gradient) => {
        addSplatComputePass(
          graph,
          'color-objective',
          {conditioned},
          {gradient, rgb: rgb.handle},
          [1, 1],
          `
@group(0) @binding(0) var<storage,read> conditioned:array<f32>;
@group(0) @binding(1) var<storage,read_write> gradient:array<f32>;
@group(0) @binding(2) var<storage,read_write> rgb:array<f32>;
@compute @workgroup_size(1) fn main(){
 for(var index=0u;index<14u;index++){gradient[index]=0.;}
 let weight=vec3f(.7,-.4,.2);
 for(var channel=0u;channel<3u;channel++){rgb[channel]=conditioned[11u+channel];gradient[11u+channel]=weight[channel];}
}`
        );
      }
    );
    const compiled = graph.compile();
    try {
      compiled.encode(device.commandEncoder, {parameters: undefined});
      device.submit();
      async function read(buffer: Buffer) {
        const bytes = await buffer.readAsync();
        return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      }
      const [actual, positionGradient, coefficientGradient] = await Promise.all([
        read(rgb.buffer),
        read(worldGradient.buffer),
        read(shGradient.buffer)
      ]);
      const color = (point: number[], values: number[]) =>
        evaluateSplatSphericalHarmonics(
          world.subarray(11),
          values,
          [point[0] - 1, point[1] + 1, point[2] - 0.5],
          1
        ).map(value => Math.max(0, value));
      const point = Array.from(world.slice(0, 3)),
        values = Array.from(coefficients);
      color(point, values).forEach((value, index) => expect(actual[index]).toBeCloseTo(value, 6));
      for (let index = 0; index < 12; index++) {
        const sample = (delta: number) => {
          const p = point.slice(),
            v = values.slice();
          if (index < 3) p[index] += delta;
          else v[index - 3] += delta;
          return color(p, v).reduce((sum, value, channel) => sum + value * weights[channel], 0);
        };
        expect(index < 3 ? positionGradient[index] : coefficientGradient[index - 3]).toBeCloseTo(
          (sample(1e-5) - sample(-1e-5)) / 2e-5,
          5
        );
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const buffer of buffers) buffer.destroy();
  }
});

it('renders the trained SH export at the held-out pixel with SplatRenderer', async () => {
  const device = await getWebGPUTestDevice('core-max');
  if (!device) return;
  const cameras = ['training', 'reserved'].map(imageId => ({
    imageId,
    intrinsics: [1, 1, 0.5, 0.5] as const,
    worldToCamera: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
  }));
  const reconstruction = {
    cameras,
    points: [
      {
        position: [0, 0, 4] as [number, number, number],
        observations: [{imageId: 'training', pixel: [0.5, 0.5] as [number, number]}]
      }
    ]
  };
  const photos = cameras.map((camera, index) => ({
    imageId: camera.imageId,
    width: 1,
    height: 1,
    rgba: Float32Array.from(index ? [0, 0, 0, 1] : [0.45, 0.35, 0.55, 1])
  }));
  const result = await trainSplatScene(device, reconstruction, photos, {
    iterations: 8,
    trainingImageIds: ['training'],
    sphericalHarmonicsDegree: 1,
    learningRates: {position: 0, scale: 0, rotation: 0, opacity: 0}
  });
  expect(result.splats.sphericalHarmonics!.some(value => Math.abs(value) > 0.001)).toBe(true);
  const data = makeGPUSplatData(device, result.splats);
  const texture = device.createTexture({
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    usage: Texture.RENDER_ATTACHMENT | Texture.COPY_SRC
  });
  const framebuffer = device.createFramebuffer({
    width: 1,
    height: 1,
    colorAttachments: [texture],
    depthStencilAttachment: 'depth32float'
  });
  const renderer = new SplatRenderer(device, {
    data: [data],
    viewportSize: [1, 1],
    modelViewProjectionMatrix: [2, 0, 0, 0, 0, -2, 0, 0, 0, 0, 0, 1, 0, 0, 0.1, 0],
    cameraPosition: [0, 0, 0],
    sphericalHarmonicsDegree: 1,
    toneMapping: 'none',
    depthConvention: 'reverse',
    depthCompare: 'greater'
  });
  const layout = texture.computeMemoryLayout({width: 1, height: 1});
  const readback = device.createBuffer({
    byteLength: layout.byteLength,
    usage: Buffer.MAP_READ | Buffer.COPY_DST
  });
  try {
    renderer.predraw(device.commandEncoder);
    const pass = device.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 1], clearDepth: 0});
    renderer.draw(pass);
    pass.end();
    device.submit();
    texture.readBuffer({width: 1, height: 1}, readback);
    const pixel = await readback.readAsync(0, layout.byteLength);
    const expected = evaluateSplatSphericalHarmonics(
      result.splats.colors,
      result.splats.sphericalHarmonics!,
      result.splats.positions,
      1
    ).map(value => Math.max(0, value) * result.splats.opacities[0]);
    expected.forEach((value, channel) =>
      expect(Math.abs(pixel[channel] / 255 - value)).toBeLessThan(2 / 255)
    );
    expect(expected.reduce((sum, value) => sum + value ** 2 / 3, 0)).toBeCloseTo(
      result.finalMeanSquaredError.reserved,
      5
    );
  } finally {
    readback.destroy();
    renderer.destroy();
    data.destroy();
    framebuffer.destroy();
    texture.destroy();
  }
});

it('preserves coefficients and Adam rows through pruning and splitting', () => {
  const parameters = new Float32Array(42);
  for (let row = 0; row < 3; row++)
    parameters.set([row, 0, 4, 2, 1, 1, 1, 0, 0, 0, row === 0 ? 0.01 : 0.6, 1, 0, 0], row * 14);
  const moments = new Float32Array(84);
  moments[56] = 1;
  const update = adaptSplatTopology(parameters, moments, 3, {
    initialSplats: 3,
    interval: 1,
    pruneOpacity: 0.1,
    splitGradient: 0.5
  });
  expect(update.sourceSlots).toEqual([1, 2, 2]);
  for (const stride of [9, 18]) {
    const rows = Float32Array.from({length: 3 * stride}, (_, index) => index + 1);
    expect(copyAppearanceRows(rows, stride, update.sourceSlots!)).toEqual(
      Float32Array.from([...rows.slice(stride), ...rows.slice(2 * stride)])
    );
  }
});
