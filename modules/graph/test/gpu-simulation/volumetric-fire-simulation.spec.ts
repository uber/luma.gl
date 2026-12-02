// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Buffer, Texture} from '@luma.gl/core/api';
import {Model} from '@luma.gl/engine/api';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {GPUGraphFrame} from '../../src/gpu-core/gpu-graph-frame-history';
import {
  gpuStepVolumetricFire,
  makeVolumetricFireSimulationUniformData,
  MAX_VOLUMETRIC_FIRE_EMITTERS,
  VolumetricFireSimulation,
  type GPUStepVolumetricFireProps,
  type GPUStepVolumetricFireResult,
  type VolumetricFireSimulationStepOptions
} from '@luma.gl/graph/gpu-simulation';
import {fromHalfFloat, toHalfFloat} from '@luma.gl/shaders';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';

const PASSIVE_STEP_OPTIONS = {
  buoyancy: 0,
  smokeWeight: 0,
  turbulence: 0,
  vorticity: 0,
  velocityDissipation: 1,
  densityDissipation: 1,
  temperatureDissipation: 1,
  fuelDissipation: 1,
  reactionRate: 0,
  heatRelease: 0,
  smokeYield: 0,
  cooling: 0,
  boundaryDamping: 1,
  obstacleThreshold: 0.5,
  emitters: [],
  reset: false
} as const satisfies Omit<VolumetricFireSimulationStepOptions, 'deltaTime'>;

it('renders the fire volume without publishing a discarded reset', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();

  const obstacleTexture = device.createTexture({
    dimension: '3d',
    width: 8,
    height: 8,
    depth: 8,
    format: 'r8unorm',
    usage: Texture.SAMPLE
  });
  const outputTexture = device.createTexture({
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const bytesPerRow = 256;
  const readback = device.createBuffer({
    byteLength: bytesPerRow * 2,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  type FrameParameters = {fire: VolumetricFireSimulationStepOptions};
  using graph = new GPUCommandGraph<FrameParameters>(device);
  try {
    graph.add<GPUStepVolumetricFireProps<FrameParameters>>(gpuStepVolumetricFire, {
      id: 'fire',
      dimensions: [8, 8, 8],
      pressureIterations: 2,
      obstacleTexture,
      getStepOptions: ({fire}) => fire
    });
    const {combustion} = graph.getContribution<GPUStepVolumetricFireResult>('fire');
    const color = graph.importTexture(
      {
        id: 'pixel',
        width: 1,
        height: 1,
        format: 'rgba8unorm',
        usage: outputTexture.props.usage
      },
      outputTexture
    );
    let renderedVolume: Texture | undefined;
    graph.addRenderPass({
      id: 'sample-combustion',
      resources: [{texture: combustion, usage: 'sampled'}],
      attachments: {colorAttachments: [graph.createTextureView(color)]},
      compile: ({device: renderDevice}) => {
        const model = new Model(renderDevice, {
          source: /* wgsl */ `
@group(0) @binding(0) var volume: texture_3d<f32>;

@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let vertices = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(vertices[index], 0.0, 1.0);
}

@fragment fn fragmentMain() -> @location(0) vec4f {
  return vec4f(textureLoad(volume, vec3i(4, 4, 4), 0).r, 0.0, 0.0, 1.0);
}`,
          vertexCount: 3,
          colorAttachmentFormats: ['rgba8unorm'],
          shaderLayout: {
            attributes: [],
            bindings: [
              {
                name: 'volume',
                type: 'texture',
                group: 0,
                location: 0,
                viewDimension: '3d',
                sampleType: 'float'
              }
            ]
          }
        });
        return {
          encode: ({getTexture, getTextureView, renderPass}) => {
            renderedVolume = getTexture(combustion);
            model.setBindings({volume: getTextureView(combustion)});
            model.draw(renderPass);
          },
          destroy: () => model.destroy()
        };
      }
    });

    using compiled = graph.compile();
    const activeEmitters = [
      {position: [0.5, 0.5, 0.5], radius: 0.3, density: 1, rate: 60}
    ] as const;
    const passiveStep = {...PASSIVE_STEP_OPTIONS, deltaTime: 1 / 60};
    const resetStep = {...passiveStep, reset: true};
    {
      using initial = new GPUGraphFrame(device.createCommandEncoder());
      compiled.encode(initial.commandEncoder, {
        parameters: {fire: {...resetStep, emitters: activeEmitters}}
      });
      initial.submit();
    }
    {
      using discarded = new GPUGraphFrame(device.createCommandEncoder());
      compiled.encode(discarded.commandEncoder, {parameters: {fire: resetStep}});
    }
    {
      using frame = new GPUGraphFrame(device.createCommandEncoder());
      for (const [resultIndex, fire] of [passiveStep, resetStep].entries()) {
        compiled.encode(frame.commandEncoder, {parameters: {fire}});
        frame.commandEncoder.copyTextureToBuffer({
          sourceTexture: outputTexture,
          destinationBuffer: readback,
          width: 1,
          height: 1,
          bytesPerRow,
          byteOffset: resultIndex * bytesPerRow
        });
      }
      frame.submit();
    }
    const pixels = await readback.readAsync();
    expect(pixels[0]).toBeGreaterThan(20);
    expect(pixels[bytesPerRow]).toBe(0);
    expect(renderedVolume?.destroyed).toBe(false);
    compiled.destroy();
    expect(renderedVolume?.destroyed).toBe(true);
    expect(obstacleTexture.destroyed).toBe(false);
    expect(outputTexture.destroyed).toBe(false);
  } finally {
    obstacleTexture.destroy();
    outputTexture.destroy();
    readback.destroy();
  }
});

it('VolumetricFireSimulation packs its fixed shader ABI', () => {
  const uniformData = makeVolumetricFireSimulationUniformData([8, 12, 10], {
    deltaTime: 1 / 60,
    time: 3.5,
    emitters: Array.from({length: MAX_VOLUMETRIC_FIRE_EMITTERS + 2}, (_, emitterIndex) => ({
      position: [0.2 + emitterIndex * 0.01, 0.1, 0.5] as const,
      radius: 0.08,
      density: 0.75,
      temperature: 1.25,
      fuel: 0.9,
      rate: 1.1,
      velocity: [0, 1, 0] as const,
      impulse: 1.4
    }))
  });

  expect(uniformData.length, 'the cross-kernel ABI has a fixed byte layout').toBe(72);
  expect(
    Boolean(approximatelyEqual(Array.from(uniformData.slice(0, 4)), [8, 12, 10, 1 / 60])),
    'dimensions and the deterministic time step are packed first'
  ).toBe(true);
  expect(uniformData[4], 'absolute simulation time is preserved').toBe(3.5);
  expect(uniformData[6], 'source records are capped to the shader capacity').toBe(
    MAX_VOLUMETRIC_FIRE_EMITTERS
  );
  expect(
    Boolean(approximatelyEqual(Array.from(uniformData.slice(24, 28)), [-2.4, -4.8, 0, 0.64])),
    'normalized emitter coordinates are converted into centered grid-cell units'
  ).toBe(true);
  expect(
    () => makeVolumetricFireSimulationUniformData([8, 8, 8], {deltaTime: 0}),
    'non-positive timesteps are rejected before upload'
  ).toThrow(/deltaTime/);
  expect(
    () =>
      makeVolumetricFireSimulationUniformData([8, 8, 8], {
        deltaTime: 1 / 60,
        emitters: [{position: [1.1, 0.5, 0.5], radius: 0.1}]
      }),
    'active emitters must stay inside the normalized volume'
  ).toThrow(/emitter/);
  void 0;
});

it('VolumetricFireSimulation orders steps and preserves borrowed resources', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const dimensions: [number, number, number] = [8, 8, 8];
  const obstacleData = new Uint8Array(dimensions[0] * dimensions[1] * dimensions[2]);
  obstacleData[4 + 4 * dimensions[0] + 4 * dimensions[0] * dimensions[1]] = 255;
  const obstacleTexture = device.createTexture({
    id: 'volumetric-fire-test-obstacles',
    dimension: '3d',
    width: dimensions[0],
    height: dimensions[1],
    depth: dimensions[2],
    format: 'r8unorm',
    data: obstacleData,
    usage: Texture.SAMPLE | Texture.COPY_DST
  });
  const simulation = new VolumetricFireSimulation(device, {
    id: 'volumetric-fire-test',
    dimensions,
    pressureIterations: 2,
    obstacleTexture
  });
  dimensions[0] = 12;

  try {
    expect(simulation.dimensions[0], 'the simulation owns an immutable dimensions copy').toBe(8);
    expect(simulation.stats.nodeOrder, 'the graph exposes the complete solver sequence').toEqual([
      'advect-fire-velocity',
      'measure-divergence-and-clear-pressure',
      'project-pressure-1',
      'project-pressure-2',
      'project-fire-velocity',
      'advect-react-and-emit',
      'commit-combustion'
    ]);

    const commandEncoder = device.createCommandEncoder({id: 'volumetric-fire-ordered-steps'});
    simulation.encode(commandEncoder, {
      ...PASSIVE_STEP_OPTIONS,
      deltaTime: 1 / 60,
      reset: true,
      emitters: [
        {
          position: [0.5, 0.2, 0.5],
          radius: 0.28,
          density: 1,
          temperature: 1,
          fuel: 1,
          rate: 60,
          velocity: [0, 1, 0],
          impulse: 1.2
        }
      ]
    });
    simulation.encode(commandEncoder, {...PASSIVE_STEP_OPTIONS, deltaTime: 1 / 60});
    device.submit(commandEncoder.finish());

    const combustion = await readRgba16FloatVolume(simulation.combustionTexture, [8, 8, 8]);
    let maximumDensity = 0;
    for (let valueOffset = 0; valueOffset < combustion.length; valueOffset += 4) {
      maximumDensity = Math.max(maximumDensity, combustion[valueOffset]);
    }
    expect(
      Boolean(maximumDensity > 0.1),
      'encoder-ordered uniform uploads preserve the first step before the second step advances it'
    ).toBe(true);
    expect(
      getVolumeValue(combustion, [8, 8, 8], 4, 4, 4, 0),
      'solid voxels contain no combustion state'
    ).toBe(0);

    const disabledEmitterEncoder = device.createCommandEncoder({
      id: 'volumetric-fire-disabled-emitter'
    });
    simulation.encode(disabledEmitterEncoder, {
      ...PASSIVE_STEP_OPTIONS,
      deltaTime: 1 / 60,
      reset: true,
      emitters: [
        {
          position: [0.5, 0.25, 0.5],
          radius: 0.3,
          rate: 0,
          velocity: [1, 1, 1],
          impulse: 100
        }
      ]
    });
    device.submit(disabledEmitterEncoder.finish());
    const disabledEmitterVelocity = await readRgba16FloatVolume(
      simulation.velocityTexture,
      [8, 8, 8]
    );
    expect(
      Boolean(disabledEmitterVelocity.every(value => Math.abs(value) < 0.001)),
      'a zero-rate emitter injects no momentum'
    ).toBe(true);

    simulation.combustionTexture.writeData(
      makeRgba16FloatVolume([8, 8, 8], (x, y, z) =>
        x === 3 && y === 3 && z === 3 ? [1, 0, 0, 63.5] : [0, 0, 0, 0]
      ),
      {width: 8, height: 8, depthOrArrayLayers: 8}
    );
    const ageEncoder = device.createCommandEncoder({id: 'volumetric-fire-age-clamp'});
    simulation.encode(ageEncoder, {...PASSIVE_STEP_OPTIONS, deltaTime: 1});
    device.submit(ageEncoder.finish());
    const agedCombustion = await readRgba16FloatVolume(simulation.combustionTexture, [8, 8, 8]);
    expect(
      getVolumeValue(agedCombustion, [8, 8, 8], 3, 3, 3, 3),
      'combustion age saturates before half-float storage'
    ).toBe(64);
  } finally {
    simulation.destroy();
    expect(
      Boolean(obstacleTexture.destroyed),
      'the caller-owned obstacle texture is borrowed'
    ).toBe(false);
    obstacleTexture.destroy();
  }

  void 0;
});

it('VolumetricFireSimulation pressure projection reduces divergence', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const dimensions = [17, 8, 8] as const;
  const initialVelocityData = makeRgba16FloatVolume(dimensions, (xCoordinate, _y, _z) => [
    Math.sin((Math.PI * xCoordinate) / 2),
    0,
    0,
    0
  ]);
  const initialVelocity = decodePackedRgba16FloatVolume(initialVelocityData);
  const simulation = new VolumetricFireSimulation(device, {
    id: 'volumetric-fire-projection-test',
    dimensions,
    pressureIterations: 64
  });

  try {
    simulation.velocityTexture.writeData(initialVelocityData, {
      width: dimensions[0],
      height: dimensions[1],
      depthOrArrayLayers: dimensions[2]
    });
    const initialDivergence = getBackwardDivergenceRms(initialVelocity, dimensions);
    const commandEncoder = device.createCommandEncoder({id: 'volumetric-fire-projection-step'});
    simulation.encode(commandEncoder, {...PASSIVE_STEP_OPTIONS, deltaTime: 1 / 120});
    device.submit(commandEncoder.finish());

    const projectedVelocity = await readRgba16FloatVolume(simulation.velocityTexture, dimensions);
    const projectedDivergence = getBackwardDivergenceRms(projectedVelocity, dimensions);
    expect(
      Boolean(initialDivergence > 0.5),
      'the seeded velocity field is observably divergent'
    ).toBe(true);
    expect(
      Boolean(projectedDivergence / initialDivergence < 0.25),
      `projection reduces divergence (${projectedDivergence} from ${initialDivergence})`
    ).toBe(true);
    expect(
      Boolean(projectedVelocity.every(Number.isFinite)),
      'projection keeps the half-float velocity field finite'
    ).toBe(true);
  } finally {
    simulation.destroy();
  }

  void 0;
});

it('VolumetricFireSimulation advances transport and reaction', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const dimensions = [16, 6, 6] as const;
  const simulation = new VolumetricFireSimulation(device, {
    id: 'volumetric-fire-transport-test',
    dimensions,
    pressureIterations: 1
  });

  try {
    simulation.velocityTexture.writeData(
      makeRgba16FloatVolume(dimensions, () => [2, 0, 0, 0]),
      {width: dimensions[0], height: dimensions[1], depthOrArrayLayers: dimensions[2]}
    );
    simulation.combustionTexture.writeData(
      makeRgba16FloatVolume(dimensions, (x, y, z) =>
        x === 3 && y === 3 && z === 3 ? [1, 0, 0, 0] : [0, 0, 0, 0]
      ),
      {width: dimensions[0], height: dimensions[1], depthOrArrayLayers: dimensions[2]}
    );

    let previousCenterX = 3;
    for (let stepIndex = 0; stepIndex < 2; stepIndex++) {
      const commandEncoder = device.createCommandEncoder({
        id: `volumetric-fire-transport-step-${stepIndex}`
      });
      simulation.encode(commandEncoder, {...PASSIVE_STEP_OPTIONS, deltaTime: 0.5});
      device.submit(commandEncoder.finish());
      const combustion = await readRgba16FloatVolume(simulation.combustionTexture, dimensions);
      const {mass, centerX} = getDensityMassAndCenter(combustion, dimensions);
      expect(
        Boolean(mass > 0.8 && mass < 1.2),
        `step ${stepIndex + 1} preserves density mass`
      ).toBe(true);
      expect(
        Boolean(centerX - previousCenterX > 0.75),
        `step ${stepIndex + 1} advects density along the velocity field`
      ).toBe(true);
      expect(
        Boolean(Math.abs(centerX - (stepIndex + 4)) < 0.25),
        `step ${stepIndex + 1} moves density approximately one grid cell`
      ).toBe(true);
      previousCenterX = centerX;
    }

    simulation.velocityTexture.writeData(
      makeRgba16FloatVolume(dimensions, () => [0, 0, 0, 0]),
      {width: dimensions[0], height: dimensions[1], depthOrArrayLayers: dimensions[2]}
    );
    simulation.combustionTexture.writeData(
      makeRgba16FloatVolume(dimensions, (x, y, z) =>
        x === 8 && y === 3 && z === 3 ? [0, 1, 1, 0] : [0, 0, 0, 0]
      ),
      {width: dimensions[0], height: dimensions[1], depthOrArrayLayers: dimensions[2]}
    );
    const reactionEncoder = device.createCommandEncoder({id: 'volumetric-fire-reaction-step'});
    simulation.encode(reactionEncoder, {
      ...PASSIVE_STEP_OPTIONS,
      deltaTime: 0.1,
      reactionRate: 2,
      heatRelease: 1,
      smokeYield: 0.5
    });
    device.submit(reactionEncoder.finish());
    const reactedCombustion = await readRgba16FloatVolume(simulation.combustionTexture, dimensions);
    const density = getVolumeValue(reactedCombustion, dimensions, 8, 3, 3, 0);
    const temperature = getVolumeValue(reactedCombustion, dimensions, 8, 3, 3, 1);
    const fuel = getVolumeValue(reactedCombustion, dimensions, 8, 3, 3, 2);
    expect(Boolean(fuel < 0.9), 'reaction consumes hot fuel').toBe(true);
    expect(Boolean(temperature > 1.1), 'reaction releases heat').toBe(true);
    expect(Boolean(density > 0.05), 'reaction produces smoke density').toBe(true);
  } finally {
    simulation.destroy();
  }

  void 0;
});

it('VolumetricFireSimulation enforces obstacle faces and blocks tunneling', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const cornerDimensions = [8, 8, 8] as const;
  const cornerObstacles = new Uint8Array(
    cornerDimensions[0] * cornerDimensions[1] * cornerDimensions[2]
  );
  cornerObstacles[getScalarOffset(cornerDimensions, 5, 4, 4)] = 255;
  const cornerObstacleTexture = device.createTexture({
    id: 'volumetric-fire-positive-face-obstacle',
    dimension: '3d',
    width: cornerDimensions[0],
    height: cornerDimensions[1],
    depth: cornerDimensions[2],
    format: 'r8unorm',
    data: cornerObstacles,
    usage: Texture.SAMPLE | Texture.COPY_DST
  });
  const cornerSimulation = new VolumetricFireSimulation(device, {
    id: 'volumetric-fire-face-test',
    dimensions: cornerDimensions,
    pressureIterations: 1,
    obstacleTexture: cornerObstacleTexture
  });

  try {
    const initialVelocity = makeRgba16FloatVolume(cornerDimensions, (x, y, z) =>
      x === 4 && y === 4 && z === 4 ? [-1, 0, 0, 0] : [0, 0, 0, 0]
    );
    cornerSimulation.velocityTexture.writeData(initialVelocity, {
      width: cornerDimensions[0],
      height: cornerDimensions[1],
      depthOrArrayLayers: cornerDimensions[2]
    });
    const commandEncoder = device.createCommandEncoder({id: 'volumetric-fire-face-step'});
    cornerSimulation.encode(commandEncoder, {...PASSIVE_STEP_OPTIONS, deltaTime: 0.001});
    device.submit(commandEncoder.finish());
    const constrainedVelocity = await readRgba16FloatVolume(
      cornerSimulation.velocityTexture,
      cornerDimensions
    );
    expect(
      Boolean(Math.abs(getVolumeValue(constrainedVelocity, cornerDimensions, 4, 4, 4, 0)) < 0.02),
      'a solid positive face removes normal flux regardless of its sign'
    ).toBe(true);
  } finally {
    cornerSimulation.destroy();
    cornerObstacleTexture.destroy();
  }

  const wallDimensions = [12, 6, 6] as const;
  const wallObstacles = new Uint8Array(wallDimensions[0] * wallDimensions[1] * wallDimensions[2]);
  for (let zCoordinate = 0; zCoordinate < wallDimensions[2]; zCoordinate++) {
    for (let yCoordinate = 0; yCoordinate < wallDimensions[1]; yCoordinate++) {
      wallObstacles[getScalarOffset(wallDimensions, 6, yCoordinate, zCoordinate)] = 255;
    }
  }
  const wallObstacleTexture = device.createTexture({
    id: 'volumetric-fire-wall-obstacles',
    dimension: '3d',
    width: wallDimensions[0],
    height: wallDimensions[1],
    depth: wallDimensions[2],
    format: 'r8unorm',
    data: wallObstacles,
    usage: Texture.SAMPLE | Texture.COPY_DST
  });
  const wallSimulation = new VolumetricFireSimulation(device, {
    id: 'volumetric-fire-wall-test',
    dimensions: wallDimensions,
    pressureIterations: 1,
    obstacleTexture: wallObstacleTexture
  });

  try {
    wallSimulation.velocityTexture.writeData(
      makeRgba16FloatVolume(wallDimensions, xCoordinate =>
        xCoordinate >= 7 ? [4, 0, 0, 0] : [0, 0, 0, 0]
      ),
      {
        width: wallDimensions[0],
        height: wallDimensions[1],
        depthOrArrayLayers: wallDimensions[2]
      }
    );
    wallSimulation.combustionTexture.writeData(
      makeRgba16FloatVolume(wallDimensions, xCoordinate =>
        xCoordinate === 1 || xCoordinate === 3 || xCoordinate === 4 ? [1, 0, 0, 0] : [0, 0, 0, 0]
      ),
      {
        width: wallDimensions[0],
        height: wallDimensions[1],
        depthOrArrayLayers: wallDimensions[2]
      }
    );
    const commandEncoder = device.createCommandEncoder({id: 'volumetric-fire-wall-step'});
    wallSimulation.encode(commandEncoder, {...PASSIVE_STEP_OPTIONS, deltaTime: 1});
    device.submit(commandEncoder.finish());
    const combustion = await readRgba16FloatVolume(
      wallSimulation.combustionTexture,
      wallDimensions
    );
    let farSideDensity = 0;
    let totalDensity = 0;
    for (let zCoordinate = 0; zCoordinate < wallDimensions[2]; zCoordinate++) {
      for (let yCoordinate = 0; yCoordinate < wallDimensions[1]; yCoordinate++) {
        for (let xCoordinate = 0; xCoordinate < wallDimensions[0]; xCoordinate++) {
          const density = getVolumeValue(
            combustion,
            wallDimensions,
            xCoordinate,
            yCoordinate,
            zCoordinate,
            0
          );
          totalDensity += density;
          if (xCoordinate >= 7) {
            farSideDensity += density;
          }
        }
      }
    }
    expect(
      Boolean(totalDensity > 0.5),
      'the wall fixture preserves transported combustion mass'
    ).toBe(true);
    expect(
      Boolean(farSideDensity < 0.01),
      'a one-voxel wall blocks long advection backtraces'
    ).toBe(true);
  } finally {
    wallSimulation.destroy();
    wallObstacleTexture.destroy();
  }

  void 0;
});

function approximatelyEqual(actual: number[], expected: number[], epsilon = 1e-5): boolean {
  return actual.every((value, index) => Math.abs(value - expected[index]) <= epsilon);
}

function makeRgba16FloatVolume(
  dimensions: readonly [number, number, number],
  getValue: (
    xCoordinate: number,
    yCoordinate: number,
    zCoordinate: number
  ) => readonly [number, number, number, number]
): Uint16Array {
  const data = new Uint16Array(dimensions[0] * dimensions[1] * dimensions[2] * 4);
  for (let zCoordinate = 0; zCoordinate < dimensions[2]; zCoordinate++) {
    for (let yCoordinate = 0; yCoordinate < dimensions[1]; yCoordinate++) {
      for (let xCoordinate = 0; xCoordinate < dimensions[0]; xCoordinate++) {
        const valueOffset = getValueOffset(dimensions, xCoordinate, yCoordinate, zCoordinate, 0);
        const value = getValue(xCoordinate, yCoordinate, zCoordinate);
        for (let channel = 0; channel < 4; channel++) {
          data[valueOffset + channel] = toHalfFloat(value[channel]);
        }
      }
    }
  }
  return data;
}

function decodePackedRgba16FloatVolume(data: Uint16Array): Float32Array {
  return Float32Array.from(data, fromHalfFloat);
}

async function readRgba16FloatVolume(
  texture: Texture,
  dimensions: readonly [number, number, number]
): Promise<Float32Array> {
  const readOptions = {
    width: dimensions[0],
    height: dimensions[1],
    depthOrArrayLayers: dimensions[2]
  };
  const layout = texture.computeMemoryLayout(readOptions);
  const readback = texture.device.createBuffer({
    id: `${texture.id}-test-readback`,
    byteLength: layout.byteLength,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  try {
    texture.readBuffer(readOptions, readback);
    const bytes = await readback.readAsync();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const values = new Float32Array(dimensions[0] * dimensions[1] * dimensions[2] * 4);
    for (let zCoordinate = 0; zCoordinate < dimensions[2]; zCoordinate++) {
      for (let yCoordinate = 0; yCoordinate < dimensions[1]; yCoordinate++) {
        for (let xCoordinate = 0; xCoordinate < dimensions[0]; xCoordinate++) {
          const valueOffset = getValueOffset(dimensions, xCoordinate, yCoordinate, zCoordinate, 0);
          const byteOffset =
            zCoordinate * layout.bytesPerImage +
            yCoordinate * layout.bytesPerRow +
            xCoordinate * layout.bytesPerPixel;
          for (let channel = 0; channel < 4; channel++) {
            values[valueOffset + channel] = fromHalfFloat(
              view.getUint16(byteOffset + channel * Uint16Array.BYTES_PER_ELEMENT, true)
            );
          }
        }
      }
    }
    return values;
  } finally {
    readback.destroy();
  }
}

function getBackwardDivergenceRms(
  velocity: Float32Array,
  dimensions: readonly [number, number, number]
): number {
  let squaredDivergence = 0;
  let sampleCount = 0;
  for (let zCoordinate = 2; zCoordinate < dimensions[2] - 2; zCoordinate++) {
    for (let yCoordinate = 2; yCoordinate < dimensions[1] - 2; yCoordinate++) {
      for (let xCoordinate = 2; xCoordinate < dimensions[0] - 2; xCoordinate++) {
        const divergence =
          getVolumeValue(velocity, dimensions, xCoordinate, yCoordinate, zCoordinate, 0) -
          getVolumeValue(velocity, dimensions, xCoordinate - 1, yCoordinate, zCoordinate, 0) +
          getVolumeValue(velocity, dimensions, xCoordinate, yCoordinate, zCoordinate, 1) -
          getVolumeValue(velocity, dimensions, xCoordinate, yCoordinate - 1, zCoordinate, 1) +
          getVolumeValue(velocity, dimensions, xCoordinate, yCoordinate, zCoordinate, 2) -
          getVolumeValue(velocity, dimensions, xCoordinate, yCoordinate, zCoordinate - 1, 2);
        squaredDivergence += divergence * divergence;
        sampleCount++;
      }
    }
  }
  return Math.sqrt(squaredDivergence / sampleCount);
}

function getDensityMassAndCenter(
  combustion: Float32Array,
  dimensions: readonly [number, number, number]
): {mass: number; centerX: number} {
  let mass = 0;
  let weightedX = 0;
  for (let zCoordinate = 0; zCoordinate < dimensions[2]; zCoordinate++) {
    for (let yCoordinate = 0; yCoordinate < dimensions[1]; yCoordinate++) {
      for (let xCoordinate = 0; xCoordinate < dimensions[0]; xCoordinate++) {
        const density = getVolumeValue(
          combustion,
          dimensions,
          xCoordinate,
          yCoordinate,
          zCoordinate,
          0
        );
        mass += density;
        weightedX += density * xCoordinate;
      }
    }
  }
  return {mass, centerX: mass > 0 ? weightedX / mass : 0};
}

function getVolumeValue(
  values: Float32Array,
  dimensions: readonly [number, number, number],
  xCoordinate: number,
  yCoordinate: number,
  zCoordinate: number,
  channel: number
): number {
  return values[getValueOffset(dimensions, xCoordinate, yCoordinate, zCoordinate, channel)];
}

function getValueOffset(
  dimensions: readonly [number, number, number],
  xCoordinate: number,
  yCoordinate: number,
  zCoordinate: number,
  channel: number
): number {
  return getScalarOffset(dimensions, xCoordinate, yCoordinate, zCoordinate) * 4 + channel;
}

function getScalarOffset(
  dimensions: readonly [number, number, number],
  xCoordinate: number,
  yCoordinate: number,
  zCoordinate: number
): number {
  return (zCoordinate * dimensions[1] + yCoordinate) * dimensions[0] + xCoordinate;
}
