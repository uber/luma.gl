// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  addSparseTileCounts,
  addSparseTileScatter
} from '../../../src/splats/training/sparse-tile-layout';
import {expect, it} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import {
  addDifferentiableSplatTiles,
  addPerspectiveSplatTiles,
  trainSplatScene,
  binDifferentiableSplatTiles
} from '@luma.gl/engine/splats/training';

const WIDTH = 23;
const HEIGHT = 17;
const RECORD_SIZE = 9;
const PARAMETERS = new Float32Array([
  7.2, 7.1, 0.42, 0.06, 0.55, 0.83, 0.9, 0.2, 0.45, 10.6, 8.3, 0.32, -0.08, 0.43, 0.68, 0.15, 0.8,
  0.53
]);
const IMAGE_GRADIENT = Float32Array.from(
  {length: WIDTH * HEIGHT * 4},
  (_, index) => Math.sin(index * 0.021) + 0.23 * Math.cos(index * 0.014)
);

// Full-frame double-precision painter's algorithm. Independent of tile lists and GPU replay.
function renderReference(parameters: number[], front: number): Float64Array {
  const image = new Float64Array(WIDTH * HEIGHT * 4);
  for (const splat of [1 - front, front]) {
    const [centerX, centerY, precisionXX, precisionXY, precisionYY, opacity, red, green, blue] =
      parameters.slice(splat * RECORD_SIZE);
    for (let pixel = 0; pixel < WIDTH * HEIGHT; pixel++) {
      const deltaX = (pixel % WIDTH) + 0.5 - centerX;
      const deltaY = Math.floor(pixel / WIDTH) + 0.5 - centerY;
      const distance =
        precisionXX * deltaX ** 2 + 2 * precisionXY * deltaX * deltaY + precisionYY * deltaY ** 2;
      if (distance > 16) continue;
      const alpha = opacity * Math.exp(-distance / 2);
      for (const [channel, color] of [red, green, blue].entries()) {
        const index = pixel * 4 + channel;
        image[index] += alpha * (color - image[index]);
      }
    }
  }
  return image;
}

function loss(parameters: number[], front: number): number {
  return renderReference(parameters, front).reduce(
    (sum, intensity, index) => sum + intensity * IMAGE_GRADIENT[index],
    0
  );
}

async function readFloats(buffer: Buffer) {
  const bytes = await buffer.readAsync();
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

async function makeTestGraph(id: string) {
  const device = await getWebGPUTestDevice('core');
  if (!device) throw new Error('WebGPU device required for numerical readback');
  const graph = new GPUCommandGraph(device, {id});
  const buffers: Buffer[] = [];
  function importBuffer(id: string, data: Float32Array | Uint32Array) {
    const buffer = device!.createBuffer({
      id,
      data,
      usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
    });
    buffers.push(buffer);
    return {
      buffer,
      handle: graph.importBuffer({id, byteLength: data.byteLength, usage: buffer.usage}, buffer)
    };
  }

  return {device, graph, buffers, importBuffer};
}

for (const front of [0, 1]) {
  it(`differentiates two overlapping tiled Gaussians with splat ${front} in front`, async ({
    annotate
  }) => {
    const {device, graph, buffers, importBuffer} = await makeTestGraph('differentiable-splat-test');
    try {
      // Nine tiles: six populated, three empty; the right and bottom edges are partial workgroups.
      const {tileOffsets: offsets, splatIndices: indices} = binDifferentiableSplatTiles(
        WIDTH,
        HEIGHT,
        PARAMETERS,
        new Float32Array([front, 1 - front])
      );
      expect(Array.from(offsets)).toEqual([0, 2, 4, 5, 7, 9, 10, 10, 10, 10]);
      const image = importBuffer('image', new Float32Array(IMAGE_GRADIENT.length).fill(NaN));
      const gradients = importBuffer('gradients', new Float32Array(PARAMETERS.length).fill(NaN));
      addDifferentiableSplatTiles(graph, {
        width: WIDTH,
        height: HEIGHT,
        splatCount: 2,
        entryCount: indices.length,
        parameters: importBuffer('parameters', PARAMETERS).handle,
        tileOffsets: importBuffer('tile-offsets', offsets).handle,
        splatIndices: importBuffer('splat-indices', indices).handle,
        image: image.handle,
        imageGradient: importBuffer('image-gradient', IMAGE_GRADIENT).handle,
        gradients: gradients.handle
      });
      const compiled = graph.compile();
      try {
        compiled.encode(device.commandEncoder, {parameters: undefined});
        device.submit();
        const actualImage = await readFloats(image.buffer);
        const actualGradients = await readFloats(gradients.buffer);
        const parameters = Array.from(PARAMETERS);
        const reference = renderReference(parameters, front);
        const imageError = Math.max(
          ...actualImage.map((value, index) => Math.abs(value - reference[index]))
        );
        expect(imageError).toBeLessThan(2e-6);
        let gradientError = 0;
        for (const [index, value] of parameters.entries()) {
          const step = 1e-5;
          const perturbed = parameters.slice();
          perturbed[index] = value + step;
          const plus = loss(perturbed, front);
          perturbed[index] = value - step;
          const numerical = (plus - loss(perturbed, front)) / (2 * step);
          const error = Math.abs(actualGradients[index] - numerical);
          expect(
            error,
            `parameter ${index}: GPU ${actualGradients[index]}, CPU ${numerical}`
          ).toBeLessThan(2e-5);
          gradientError = Math.max(gradientError, error);
        }
        await annotate(`Maximum absolute errors: image ${imageError}, gradient ${gradientError}`);
      } finally {
        compiled.destroy();
      }
    } finally {
      for (const buffer of buffers) buffer.destroy();
    }
  });
}

// Three affine world-to-camera rows, then pinhole intrinsics in pixels.
const CAMERA = new Float32Array([
  0.8, 0, 0.6, 0.12, 0, 1, 0, -0.05, -0.6, 0, 0.8, 0.23, 22, 19, 10.8, 8.6
]);
const WORLD_STRIDE = 14;

function makeWorldFixture(front: number): Float32Array {
  const result = [];
  for (const splat of [0, 1]) {
    const cameraX = (splat ? 0.14 : -0.18) - CAMERA[3];
    const cameraY = (splat ? 0.09 : -0.08) - CAMERA[7];
    const cameraZ = (splat === front ? 2.6 : 3.3) - CAMERA[11];
    result.push(0.8 * cameraX - 0.6 * cameraZ, cameraY, 0.6 * cameraX + 0.8 * cameraZ);
    result.push(
      ...(splat
        ? [0.27, 0.15, 0.21, -0.83, 0.46, 0.32, -0.58, 0.68, 0.15, 0.8, 0.53]
        : [0.16, 0.3, 0.22, 1.31, -0.24, 0.51, 0.36, 0.83, 0.9, 0.2, 0.45])
    );
  }
  return Float32Array.from(result);
}

// Build the full 3x3 world covariance, then apply the two rows of the pixel Jacobian.
function projectWorldReference(world: number[], camera = CAMERA, pixelVariance = 0) {
  const screen: number[] = [];
  const depths = [];
  const dot = (left: number[], right: number[]) =>
    left.reduce((sum, value, index) => sum + value * right[index], 0);
  const view = [0, 4, 8].map(offset => Array.from(camera.slice(offset, offset + 3)));
  for (let offset = 0; offset < world.length; offset += WORLD_STRIDE) {
    const center = world.slice(offset, offset + 3);
    const [horizontal, vertical, depth] = view.map(
      (row, index) => dot(row, center) + camera[4 * index + 3]
    );
    depths.push(depth);
    const quaternion = world.slice(offset + 6, offset + 10);
    const [w, x, y, z] = quaternion.map(value => value / Math.hypot(...quaternion));
    const rotation = [
      [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
      [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
      [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]
    ];
    const covariance = rotation.map(left =>
      rotation.map(right =>
        left.reduce(
          (sum, value, axis) => sum + value * right[axis] * world[offset + 3 + axis] ** 2,
          0
        )
      )
    );
    const [pixelX, pixelY] = [horizontal, vertical].map((coordinate, axis) =>
      view[axis].map(
        (value, index) =>
          (camera[12 + axis] * (value * depth - coordinate * view[2][index])) / depth ** 2
      )
    );
    const projectCovariance = (left: number[], right: number[]) =>
      dot(
        left,
        covariance.map(row => dot(row, right))
      );
    const varianceX = projectCovariance(pixelX, pixelX) + pixelVariance;
    const mixed = projectCovariance(pixelX, pixelY);
    const varianceY = projectCovariance(pixelY, pixelY) + pixelVariance;
    const determinant = varianceX * varianceY - mixed ** 2;
    screen.push(
      (camera[12] * horizontal) / depth + camera[14],
      (camera[13] * vertical) / depth + camera[15],
      varianceY / determinant,
      -mixed / determinant,
      varianceX / determinant,
      ...world.slice(offset + 10, offset + 14)
    );
  }
  return {screen, depths};
}

for (const [front, pixelVariance] of [
  [0, 0],
  [1, 0],
  [0, 3]
]) {
  it(`backpropagates a perspective image to world parameters with splat ${front} in front and pixel variance ${pixelVariance}`, async ({
    annotate
  }) => {
    const {device, graph, buffers, importBuffer} = await makeTestGraph('perspective-splat-test');
    try {
      const fixture = makeWorldFixture(front);
      const world = Array.from(fixture);
      const {screen, depths} = projectWorldReference(world, CAMERA, pixelVariance);
      const {tileOffsets, splatIndices} = binDifferentiableSplatTiles(
        WIDTH,
        HEIGHT,
        Float32Array.from(screen),
        Float32Array.from(depths)
      );
      const image = importBuffer('image', new Float32Array(IMAGE_GRADIENT.length).fill(NaN));
      const gradients = importBuffer('world-gradients', new Float32Array(fixture.length).fill(NaN));
      const worldBuffer = importBuffer('world', fixture);
      const cameraBuffer = importBuffer('camera', CAMERA);
      const offsetsBuffer = importBuffer('offsets', new Uint32Array(tileOffsets.length));
      const indexBuffer = importBuffer('indices', new Uint32Array((tileOffsets.length - 1) * 2));
      const boundsBuffer = importBuffer('bounds', new Uint32Array(8));
      const orderBuffer = importBuffer('order', new Uint32Array(2));
      addSparseTileCounts(
        graph,
        WIDTH,
        HEIGHT,
        2,
        worldBuffer.handle,
        cameraBuffer.handle,
        boundsBuffer.handle,
        orderBuffer.handle,
        offsetsBuffer.handle,
        undefined,
        pixelVariance
      );
      addSparseTileScatter(
        graph,
        WIDTH,
        HEIGHT,
        2,
        boundsBuffer.handle,
        orderBuffer.handle,
        offsetsBuffer.handle,
        indexBuffer.handle
      );
      addPerspectiveSplatTiles(graph, {
        width: WIDTH,
        height: HEIGHT,
        splatCount: 2,
        pixelVariance,
        entryCount: (tileOffsets.length - 1) * 2,
        camera: cameraBuffer.handle,
        worldParameters: worldBuffer.handle,
        tileOffsets: offsetsBuffer.handle,
        splatIndices: indexBuffer.handle,
        image: image.handle,
        imageGradient: importBuffer('image-gradient', IMAGE_GRADIENT).handle,
        worldGradients: gradients.handle
      });
      const compiled = graph.compile();
      try {
        compiled.encode(device.commandEncoder, {parameters: undefined});
        device.submit();
        const actualImage = await readFloats(image.buffer);
        const actualGradients = await readFloats(gradients.buffer);
        const actualOffsets = await offsetsBuffer.buffer.readAsync();
        expect(
          Array.from(
            new Uint32Array(actualOffsets.buffer, actualOffsets.byteOffset, tileOffsets.length)
          )
        ).toEqual(Array.from(tileOffsets));
        const actualIndices = await indexBuffer.buffer.readAsync();
        expect(
          Array.from(
            new Uint32Array(actualIndices.buffer, actualIndices.byteOffset, splatIndices.length)
          )
        ).toEqual(Array.from(splatIndices));
        const reference = renderReference(screen, front);
        const imageError = Math.max(
          ...actualImage.map((value, index) => Math.abs(value - reference[index]))
        );
        expect(imageError).toBeLessThan(3e-6);
        const maximumErrors = {position: 0, scale: 0, rotation: 0, appearance: 0};
        for (const [index, value] of world.entries()) {
          const step = 1e-6;
          const perturbed = world.slice();
          perturbed[index] = value + step;
          const plus = loss(projectWorldReference(perturbed, CAMERA, pixelVariance).screen, front);
          perturbed[index] = value - step;
          const minus = loss(projectWorldReference(perturbed, CAMERA, pixelVariance).screen, front);
          const numerical = (plus - minus) / (2 * step);
          const error = Math.abs(actualGradients[index] - numerical);
          const component = index % WORLD_STRIDE;
          const family =
            component < 3
              ? 'position'
              : component < 6
                ? 'scale'
                : component < 10
                  ? 'rotation'
                  : 'appearance';
          maximumErrors[family] = Math.max(maximumErrors[family], error);
          expect(
            error,
            `${family} parameter ${index}: GPU ${actualGradients[index]}, CPU ${numerical}`
          ).toBeLessThan(5e-5);
        }
        await annotate(
          `Max absolute errors: image ${imageError}, parameters ${JSON.stringify(maximumErrors)}`
        );
      } finally {
        compiled.destroy();
      }
    } finally {
      for (const buffer of buffers) buffer.destroy();
    }
  });
}

it('keeps a thin rotated Gaussian and its derivatives finite', async () => {
  const {device, graph, buffers, importBuffer} = await makeTestGraph('thin-perspective-splat');
  try {
    const camera = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 8, 8, 4.5, 4.5]);
    const world = new Float32Array([
      0,
      0,
      4,
      1,
      0.0001,
      0.0001,
      Math.cos(Math.PI / 8),
      0,
      0,
      Math.sin(Math.PI / 8),
      0.5,
      1,
      0.5,
      0.25
    ]);
    const image = importBuffer('image', new Float32Array(8 * 8 * 4));
    const gradients = importBuffer('gradients', new Float32Array(14));
    addPerspectiveSplatTiles(graph, {
      width: 8,
      height: 8,
      splatCount: 1,
      entryCount: 1,
      camera: importBuffer('camera', camera).handle,
      worldParameters: importBuffer('world', world).handle,
      tileOffsets: importBuffer('tile-offsets', new Uint32Array([0, 1])).handle,
      splatIndices: importBuffer('indices', new Uint32Array([0])).handle,
      image: image.handle,
      imageGradient: importBuffer('image-gradient', new Float32Array(8 * 8 * 4).fill(1)).handle,
      worldGradients: gradients.handle
    });
    const compiled = graph.compile();
    try {
      compiled.encode(device.commandEncoder, {parameters: undefined});
      device.submit();
      const pixels = await readFloats(image.buffer);
      expect(pixels.every(Number.isFinite)).toBe(true);
      expect(pixels[(4 * 8 + 4) * 4]).toBeCloseTo(0.5, 5);
      expect((await readFloats(gradients.buffer)).every(Number.isFinite)).toBe(true);
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const buffer of buffers) buffer.destroy();
  }
});

it('fits calibrated images and improves a reserved camera view', async ({annotate}) => {
  const device = await getWebGPUTestDevice('core');
  if (!device) throw new Error('WebGPU device required');
  const world = Array.from(makeWorldFixture(0));
  const points = [0, 1].map(i => ({
    position: world.slice(i * 14, i * 14 + 3) as [number, number, number],
    observations: [] as {imageId: string; pixel: [number, number]}[]
  }));
  const cameras = [-0.25, 0.25, 0].map((offset, i) => {
    const camera = CAMERA.slice();
    camera[3] += offset;
    const imageId = String(i);
    const {screen} = projectWorldReference(world, camera);
    for (let j = 0; j < 2; j++)
      points[j].observations.push({imageId, pixel: [screen[j * 9], screen[j * 9 + 1]]});
    return {
      imageId,
      worldToCamera: Array.from(camera.slice(0, 12)),
      intrinsics: Array.from(camera.slice(12)) as [number, number, number, number],
      photo: {
        imageId,
        width: WIDTH,
        height: HEIGHT,
        rgba: Float32Array.from(renderReference(screen, 0))
      }
    };
  });
  const result = await trainSplatScene(
    device,
    {cameras, points},
    cameras.map(c => c.photo),
    {iterations: 120, learningRate: 0.008, trainingImageIds: ['0', '1']}
  );
  for (const camera of cameras)
    expect(result.finalMeanSquaredError[camera.imageId]).toBeLessThan(
      result.initialMeanSquaredError[camera.imageId] * 0.5
    );
  expect(result.splats.opacities.length).toBe(2);
  await annotate(
    JSON.stringify({initial: result.initialMeanSquaredError, final: result.finalMeanSquaredError})
  );
}, 60000);

it('preserves small reconstruction units when the scale update is negligible', async () => {
  const device = await getWebGPUTestDevice('core');
  if (!device) throw new Error('WebGPU required');
  const reconstruction = {
    cameras: [
      {
        imageId: 'view',
        intrinsics: [8, 8, 4, 4] as const,
        worldToCamera: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
      }
    ],
    points: [
      {
        position: [0, 0, 0.00001] as [number, number, number],
        observations: [{imageId: 'view', pixel: [4, 4] as [number, number]}]
      }
    ]
  };
  const photos = [
    {imageId: 'view', width: 8, height: 8, rgba: new Float32Array(8 * 8 * 4).fill(0.5)}
  ];
  const result = await trainSplatScene(device, reconstruction, photos, {
    iterations: 1,
    learningRate: 1e-14
  });
  for (const scale of result.splats.scales)
    expect(Math.abs(scale - 1.5e-5 / 8)).toBeLessThan(1e-10);
});

it('clips sparse tile bounds, keeps stable depth ties, and clears empty views on replay', async () => {
  const {device, graph, buffers, importBuffer} = await makeTestGraph('sparse-tile-ties');
  try {
    const record = (x: number, z: number) => [x, 0, z, 0.1, 0.1, 0.1, 1, 0, 0, 0, 1, 1, 1, 1];
    const world = importBuffer(
      'world',
      new Float32Array([...record(0, 4), ...record(0, 4), ...record(100, 4), ...record(0, -4)])
    );
    const camera = importBuffer(
      'camera',
      new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 8, 8, 4.5, 4.5])
    );
    const bounds = importBuffer('bounds', new Uint32Array(16));
    const order = importBuffer('order', new Uint32Array(4));
    const offsets = importBuffer('offsets', new Uint32Array(5));
    const indices = importBuffer('indices', new Uint32Array(16).fill(99));
    addSparseTileCounts(
      graph,
      9,
      9,
      4,
      world.handle,
      camera.handle,
      bounds.handle,
      order.handle,
      offsets.handle
    );
    addSparseTileScatter(
      graph,
      9,
      9,
      4,
      bounds.handle,
      order.handle,
      offsets.handle,
      indices.handle
    );
    const image = importBuffer('image', new Float32Array(9 * 9 * 4));
    const gradients = importBuffer('gradients', new Float32Array(4 * 14));
    addPerspectiveSplatTiles(graph, {
      width: 9,
      height: 9,
      splatCount: 4,
      entryCount: 16,
      camera: camera.handle,
      worldParameters: world.handle,
      tileOffsets: offsets.handle,
      splatIndices: indices.handle,
      image: image.handle,
      imageGradient: importBuffer('upstream', new Float32Array(9 * 9 * 4).fill(1)).handle,
      worldGradients: gradients.handle
    });
    const compiled = graph.compile();
    try {
      for (const visible of [2, 1, 0]) {
        world.buffer.write(
          new Float32Array([
            ...record(visible >= 1 ? 0 : 100, 4),
            ...record(visible === 2 ? 0 : 100, 4),
            ...record(100, 4),
            ...record(0, -4)
          ])
        );
        compiled.encode(device.commandEncoder, {parameters: undefined});
        device.submit();
        const bytes = await offsets.buffer.readAsync();
        expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 5))).toEqual([
          0,
          visible,
          visible,
          visible,
          visible
        ]);
        if (visible === 2) {
          const pairs = await indices.buffer.readAsync(0, 8);
          expect(Array.from(new Uint32Array(pairs.buffer, pairs.byteOffset, 2))).toEqual([0, 1]);
        } else {
          // Four-sigma support is 0.8 pixel, so only the center pixel contributes.
          const expectedImage = new Float32Array(9 * 9 * 4);
          const expectedGradients = new Float32Array(4 * 14);
          if (visible === 1) {
            expectedImage.set([1, 1, 1, 0], 4 * (4 * 9 + 4));
            expectedGradients.set([3, 1, 1, 1], 10);
          }
          expect(Array.from(await readFloats(image.buffer))).toEqual(Array.from(expectedImage));
          const actual = await readFloats(gradients.buffer);
          expect(
            actual.every((value, index) => Math.abs(value - expectedGradients[index]) < 1e-6)
          ).toBe(true);
        }
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    for (const buffer of buffers) buffer.destroy();
  }
});
