// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../utils/graph-dispose';
import {createBoundKernel} from '../gpu-core/utils/bound-kernel';

import {assert, Buffer, type CommandEncoder, type Device} from '@luma.gl/core';

import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {
  getGPUFFT2DSupport,
  GPUFFT2D,
  type GPUFFT2DStats,
  makeGPUFFT2DStats
} from '../gpu-core/gpu-fft2d';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {
  GPUCommandGraph,
  type CompiledGPUCommandGraph,
  type GPUGraphDataView
} from '../gpu-core/gpu-command-graph';
import {makeSpectralOceanInitialSpectrum} from './spectral-ocean-initial-spectrum';
import {
  SPECTRAL_OCEAN_ASSEMBLY_SHADER,
  SPECTRAL_OCEAN_EVOLUTION_SHADER,
  SPECTRAL_OCEAN_UNIFORM_BYTE_LENGTH,
  SPECTRAL_OCEAN_WORKGROUP_DIMENSION
} from './spectral-ocean-simulation-shaders';

/** Smallest supported square ocean field. */
export const SPECTRAL_OCEAN_MIN_RESOLUTION = 8;
/** Largest supported square ocean field. The bound caps owned storage near 96 MiB. */
export const SPECTRAL_OCEAN_MAX_RESOLUTION = 1024;

const DEFAULT_PATCH_SIZE = 256;
const DEFAULT_WIND_DIRECTION = Object.freeze([1, 0]) as readonly [number, number];
const DEFAULT_WIND_SPEED = 18;
const DEFAULT_AMPLITUDE = 0.0005;
const DEFAULT_CHOPPINESS = 1.3;
const DEFAULT_GRAVITY = 9.81;
const DEFAULT_SEED = 1;
const DEFAULT_FOAM_DECAY = 0.65;
const DEFAULT_FOAM_THRESHOLD = 0.82;
const DEFAULT_FOAM_GAIN = 2.4;
const DEFAULT_DELTA_TIME = 1 / 60;

/** Construction options for {@link SpectralOceanSimulation}. */
export type SpectralOceanSimulationProps = {
  /** Prefix used for every owned GPU resource label. */
  id?: string;
  /** Square power-of-two sample count from 8 through 1024. */
  resolution: number;
  /** Periodic world-space patch width and depth. Defaults to 256. */
  patchSize?: number;
  /** Horizontal wind direction in X/Z. It is normalized during construction. */
  windDirection?: readonly [number, number];
  /** Wind speed in world-space units per second. Defaults to 18. */
  windSpeed?: number;
  /** Phillips-spectrum energy scale. Defaults to 0.0005. */
  amplitude?: number;
  /** Horizontal displacement multiplier. Defaults to 1.3. */
  choppiness?: number;
  /** Gravitational acceleration. Defaults to 9.81. */
  gravity?: number;
  /** Deterministic unsigned 32-bit initial-spectrum seed. Defaults to 1. */
  seed?: number;
  /** Exponential whitecap-history decay per second. Defaults to 0.65. */
  foamDecay?: number;
  /** Horizontal-displacement Jacobian below which whitecaps form. Defaults to 0.82. */
  foamThreshold?: number;
  /** Compression-to-whitecap response multiplier. Defaults to 2.4. */
  foamGain?: number;
};

/** Per-step inputs recorded by {@link SpectralOceanSimulation.encode}. */
export type SpectralOceanSimulationEncodeOptions = {
  /** Absolute simulation time in seconds. */
  time: number;
  /** Elapsed history time in seconds. Defaults to 1/60 and only affects foam decay. */
  deltaTime?: number;
  /** Discards retained foam before evaluating current compression. Defaults to false. */
  resetFoamHistory?: boolean;
};

/** Immutable references to GPU buffers ready for storage or vertex-stage rendering. */
export type SpectralOceanSimulationOutputs = {
  /** `resolution * resolution` row-major `vec4<f32>` records containing `(dx, height, dz, 0)`. */
  readonly displacementBuffer: Buffer;
  /** Row-major `vec4<f32>` records containing unit `(nx, ny, nz)` and bounded foam intensity. */
  readonly normalFoamBuffer: Buffer;
  readonly resolution: number;
  readonly vertexCount: number;
  /** Byte stride of both output record formats. */
  readonly byteStride: 16;
};

/** Immutable allocation and dispatch plan for one ocean instance. */
export type SpectralOceanSimulationStats = {
  resolution: number;
  elementCount: number;
  patchSize: number;
  cellSize: number;
  complexBufferByteLength: number;
  outputBufferByteLength: number;
  simulationStorageBufferCount: number;
  simulationUniformBufferCount: number;
  simulationBufferByteLength: number;
  workgroupSize: readonly [number, number, number];
  workgroupCount: readonly [number, number, number];
  evolutionDispatchCount: number;
  inverseFFTDispatchCount: number;
  assemblyDispatchCount: number;
  dispatchCountPerEncode: number;
  fft: GPUFFT2DStats;
};

/** Result returned by {@link getSpectralOceanSimulationSupport}. */
export type SpectralOceanSimulationSupport = {
  supported: boolean;
  reason?: string;
  /** Available whenever the physical configuration and resolution are valid. */
  stats?: SpectralOceanSimulationStats;
};

type ResolvedSpectralOceanSimulationProps = {
  id: string;
  resolution: number;
  patchSize: number;
  windDirection: readonly [number, number];
  windSpeed: number;
  amplitude: number;
  choppiness: number;
  gravity: number;
  seed: number;
  foamDecay: number;
  foamThreshold: number;
  foamGain: number;
};

/** Per-encoding inputs for one graph-owned ocean. */
export type GPUStepSpectralOceanProps<Parameters = SpectralOceanSimulationEncodeOptions> =
  SpectralOceanSimulationProps & {
    id: string;
    getStepOptions: (parameters: Parameters) => SpectralOceanSimulationEncodeOptions;
  };

/** Borrowed displacement and normal/foam records for consumers in the same graph. */
export type GPUStepSpectralOceanResult = {
  readonly displacement: GPUGraphDataView<'float32x4'>;
  readonly normalFoam: GPUGraphDataView<'float32x4'>;
  readonly resolution: number;
};

/** Compose an ocean step, including its inverse FFTs, in a caller-owned command graph. */
export const gpuStepSpectralOcean = {
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {getStepOptions, ...props}: GPUStepSpectralOceanProps<Parameters>
  ): GPUCommandGraphContribution<GPUStepSpectralOceanResult> {
    const resolvedProps = resolveSpectralOceanSimulationProps(props);
    const support = getSpectralOceanSimulationSupport(graph.device, props);
    if (!support.supported || !support.stats) throw new Error(support.reason);
    return contributeOceanStep(graph, resolvedProps, support.stats, getStepOptions);
  }
} as const satisfies GPUCommandGraphContributor<
  SpectralOceanSimulationEncodeOptions,
  GPUStepSpectralOceanProps
>;

/**
 * GPU-resident Tessendorf-style periodic ocean field built on {@link GPUFFT2D}.
 *
 * Construction uploads a deterministic Phillips spectrum. Each `encode()` records time evolution,
 * three ordered inverse transforms, and surface assembly onto the caller's command encoder. The
 * simulation never submits work or maps its outputs to the CPU.
 */
export class SpectralOceanSimulation {
  readonly device: Device;
  readonly id: string;
  readonly resolution: number;
  readonly patchSize: number;
  readonly windDirection: readonly [number, number];
  readonly windSpeed: number;
  readonly amplitude: number;
  readonly choppiness: number;
  readonly gravity: number;
  readonly seed: number;
  readonly foamDecay: number;
  readonly foamThreshold: number;
  readonly foamGain: number;
  readonly stats: SpectralOceanSimulationStats;
  readonly outputs: SpectralOceanSimulationOutputs;

  private readonly compiled: CompiledGPUCommandGraph<SpectralOceanSimulationEncodeOptions>;
  private destroyed = false;

  constructor(device: Device, props: SpectralOceanSimulationProps) {
    const resolvedProps = resolveSpectralOceanSimulationProps(props);
    const support = getSpectralOceanSimulationSupport(device, props);
    if (!support.supported || !support.stats) {
      throw new Error(support.reason);
    }

    this.device = device;
    this.id = resolvedProps.id;
    this.resolution = resolvedProps.resolution;
    this.patchSize = resolvedProps.patchSize;
    this.windDirection = resolvedProps.windDirection;
    this.windSpeed = resolvedProps.windSpeed;
    this.amplitude = resolvedProps.amplitude;
    this.choppiness = resolvedProps.choppiness;
    this.gravity = resolvedProps.gravity;
    this.seed = resolvedProps.seed;
    this.foamDecay = resolvedProps.foamDecay;
    this.foamThreshold = resolvedProps.foamThreshold;
    this.foamGain = resolvedProps.foamGain;
    this.stats = support.stats;
    using graph = new GPUCommandGraph<SpectralOceanSimulationEncodeOptions>(device, {
      id: `${this.id}-graph`
    });
    const contribution = {
      ...props,
      id: this.id,
      getStepOptions: (options: SpectralOceanSimulationEncodeOptions) => options
    };
    graph.add(gpuStepSpectralOcean, contribution);
    const ocean = graph.getContribution(this.id, gpuStepSpectralOcean);
    const displacementBuffer = ocean.displacement.buffer.defaultBuffer;
    const normalFoamBuffer = ocean.normalFoam.buffer.defaultBuffer;
    // The ocean contribution always imports these fixed buffers over the owning allocation.
    assert(displacementBuffer instanceof Buffer && normalFoamBuffer instanceof Buffer);
    this.compiled = graph.compile();
    this.outputs = Object.freeze({
      displacementBuffer,
      normalFoamBuffer,
      resolution: this.resolution,
      vertexCount: this.stats.elementCount,
      byteStride: 16
    });
  }

  /**
   * Records one complete ocean step and returns stable class-owned output references.
   *
   * The first step starts with zero-initialized foam history. `resetFoamHistory` clears retained
   * history before current-frame compression is evaluated; it does not suppress newly formed foam.
   */
  encode(
    commandEncoder: CommandEncoder,
    options: SpectralOceanSimulationEncodeOptions
  ): SpectralOceanSimulationOutputs {
    if (this.destroyed) {
      throw new Error('SpectralOceanSimulation has been destroyed.');
    }
    if (commandEncoder.device !== this.device) {
      throw new Error('SpectralOceanSimulation command encoder belongs to a different device.');
    }
    this.compiled.encode(commandEncoder, {parameters: options});
    return this.outputs;
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Releases every class-owned GPU resource. Safe to call more than once. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.compiled.destroy();
  }
}

/** Reports whether a device can allocate and dispatch the requested ocean field. */
export function getSpectralOceanSimulationSupport(
  device: Device,
  props: SpectralOceanSimulationProps
): SpectralOceanSimulationSupport {
  let resolvedProps: ResolvedSpectralOceanSimulationProps;
  let stats: SpectralOceanSimulationStats;
  try {
    resolvedProps = resolveSpectralOceanSimulationProps(props);
    stats = makeSpectralOceanSimulationStatsFromResolved(resolvedProps);
  } catch (error) {
    return {supported: false, reason: (error as Error).message};
  }

  const fftSupport = getGPUFFT2DSupport(device, {
    width: resolvedProps.resolution,
    height: resolvedProps.resolution
  });
  if (!fftSupport.supported) {
    return {supported: false, reason: fftSupport.reason, stats};
  }
  if (device.limits.maxStorageBuffersPerShaderStage < 5) {
    return {
      supported: false,
      reason: 'SpectralOceanSimulation requires five compute storage buffers per shader stage.',
      stats
    };
  }
  if (device.limits.maxUniformBuffersPerShaderStage < 1) {
    return {
      supported: false,
      reason: 'SpectralOceanSimulation requires one compute uniform buffer per shader stage.',
      stats
    };
  }
  if (
    device.limits.maxComputeInvocationsPerWorkgroup <
      SPECTRAL_OCEAN_WORKGROUP_DIMENSION * SPECTRAL_OCEAN_WORKGROUP_DIMENSION ||
    device.limits.maxComputeWorkgroupSizeX < SPECTRAL_OCEAN_WORKGROUP_DIMENSION ||
    device.limits.maxComputeWorkgroupSizeY < SPECTRAL_OCEAN_WORKGROUP_DIMENSION
  ) {
    return {
      supported: false,
      reason: 'SpectralOceanSimulation requires 8 by 8 compute workgroups.',
      stats
    };
  }
  if (
    stats.workgroupCount[0] > device.limits.maxComputeWorkgroupsPerDimension ||
    stats.workgroupCount[1] > device.limits.maxComputeWorkgroupsPerDimension
  ) {
    return {
      supported: false,
      reason: 'SpectralOceanSimulation workgroup count exceeds the device dispatch limit.',
      stats
    };
  }
  if (stats.outputBufferByteLength > device.limits.maxStorageBufferBindingSize) {
    return {
      supported: false,
      reason: 'SpectralOceanSimulation output exceeds maxStorageBufferBindingSize.',
      stats
    };
  }
  if (stats.outputBufferByteLength > device.limits.maxBufferSize) {
    return {
      supported: false,
      reason: 'SpectralOceanSimulation output exceeds maxBufferSize.',
      stats
    };
  }
  return {supported: true, stats};
}

/** Builds the immutable CPU-side allocation and dispatch plan without allocating GPU resources. */
export function makeSpectralOceanSimulationStats(
  props: SpectralOceanSimulationProps
): SpectralOceanSimulationStats {
  return makeSpectralOceanSimulationStatsFromResolved(resolveSpectralOceanSimulationProps(props));
}

function makeSpectralOceanSimulationStatsFromResolved(
  props: ResolvedSpectralOceanSimulationProps
): SpectralOceanSimulationStats {
  const fft = makeGPUFFT2DStats(props.resolution, props.resolution);
  const elementCount = props.resolution * props.resolution;
  const complexBufferByteLength = elementCount * 2 * Float32Array.BYTES_PER_ELEMENT;
  const outputBufferByteLength = elementCount * 4 * Float32Array.BYTES_PER_ELEMENT;
  const inverseFFTDispatchCount = 3 * fft.dispatchCountPerEncode;
  return Object.freeze({
    resolution: props.resolution,
    elementCount,
    patchSize: props.patchSize,
    cellSize: props.patchSize / props.resolution,
    complexBufferByteLength,
    outputBufferByteLength,
    simulationStorageBufferCount: 9,
    simulationUniformBufferCount: 1,
    simulationBufferByteLength:
      7 * complexBufferByteLength + 2 * outputBufferByteLength + SPECTRAL_OCEAN_UNIFORM_BYTE_LENGTH,
    workgroupSize: Object.freeze([
      SPECTRAL_OCEAN_WORKGROUP_DIMENSION,
      SPECTRAL_OCEAN_WORKGROUP_DIMENSION,
      1
    ]) as readonly [number, number, number],
    workgroupCount: Object.freeze([
      Math.ceil(props.resolution / SPECTRAL_OCEAN_WORKGROUP_DIMENSION),
      Math.ceil(props.resolution / SPECTRAL_OCEAN_WORKGROUP_DIMENSION),
      1
    ]) as readonly [number, number, number],
    evolutionDispatchCount: 1,
    inverseFFTDispatchCount,
    assemblyDispatchCount: 1,
    dispatchCountPerEncode: inverseFFTDispatchCount + 2,
    fft
  });
}

function contributeOceanStep<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: ResolvedSpectralOceanSimulationProps,
  stats: SpectralOceanSimulationStats,
  getStepOptions: GPUStepSpectralOceanProps<Parameters>['getStepOptions']
): GPUCommandGraphContribution<GPUStepSpectralOceanResult> {
  const {device} = graph;
  const {id, resolution} = props;
  const ownedBuffers: Buffer[] = [];
  const destroy = () => {
    for (const buffer of ownedBuffers) buffer.destroy();
  };
  const importOwnedBuffer = (buffer: Buffer) => {
    ownedBuffers.push(buffer);
    return graph.importBuffer(
      {id: buffer.id, byteLength: buffer.byteLength, usage: buffer.usage},
      buffer
    );
  };
  const createOutput = (name: string) =>
    graph.createDataView(
      importOwnedBuffer(
        device.createBuffer({
          id: `${id}-${name}`,
          byteLength: stats.outputBufferByteLength,
          usage: Buffer.STORAGE | Buffer.VERTEX | Buffer.COPY_SRC
        })
      ),
      {format: 'float32x4', length: stats.elementCount}
    );

  try {
    const initialSpectrum = importOwnedBuffer(
      device.createBuffer({
        id: `${id}-initial-spectrum`,
        data: makeSpectralOceanInitialSpectrum(props),
        usage: Buffer.STORAGE
      })
    );
    const displacement = createOutput('displacements');
    // Foam reads the previous value and replaces it in queue order. Discarding an encoder
    // drops the writes together with its rendering commands.
    const normalFoam = createOutput('normal-foam');
    const parameters = graph.createTransientBuffer({
      id: `${id}-uniforms`,
      byteLength: SPECTRAL_OCEAN_UNIFORM_BYTE_LENGTH,
      usage: Buffer.UNIFORM | Buffer.COPY_DST
    });
    const spectra = ['height', 'displacement-x', 'displacement-z'].map(name =>
      createTransientView(graph, `${id}-${name}-spectrum`, 'float32x2', stats.elementCount)
    );
    const fields = ['height', 'displacement-x', 'displacement-z'].map(name =>
      createTransientView(graph, `${id}-${name}-field`, 'float32x2', stats.elementCount)
    );
    const [heightSpectrum, displacementXSpectrum, displacementZSpectrum] = spectra;
    const [heightField, displacementXField, displacementZField] = fields;
    const [x, y, z] = stats.workgroupCount;

    graph.addCopyPass({
      id: `${id}-upload-parameters`,
      resources: [{buffer: parameters, usage: 'copy-destination'}],
      compile: () => ({
        encode: context => {
          const options = getStepOptions(context.parameters);
          validateSpectralOceanSimulationEncodeOptions(options);
          device.writeBufferViaCommandEncoder(
            context.commandEncoder,
            context.getBuffer(parameters),
            makeSpectralOceanUniformData({
              ...props,
              time: options.time,
              deltaTime: options.deltaTime ?? DEFAULT_DELTA_TIME,
              resetFoamHistory: options.resetFoamHistory ?? false
            })
          );
        }
      })
    });
    graph.addComputePass({
      id: `${id}-evolve`,
      resources: [
        {buffer: initialSpectrum, usage: 'storage-read'},
        ...spectra.map(buffer => ({buffer, usage: 'storage-write' as const})),
        {buffer: parameters, usage: 'uniform'}
      ],
      compile: () => {
        const {kernel} = createBoundKernel(device, {
          id: `${id}-evolution`,
          source: SPECTRAL_OCEAN_EVOLUTION_SHADER,
          shaderLayout: {
            bindings: [
              {name: 'initialSpectrum', type: 'read-only-storage', group: 0, location: 0},
              {name: 'heightSpectrum', type: 'storage', group: 0, location: 1},
              {name: 'displacementXSpectrum', type: 'storage', group: 0, location: 2},
              {name: 'displacementZSpectrum', type: 'storage', group: 0, location: 3},
              {name: 'parameters', type: 'uniform', group: 0, location: 4}
            ]
          }
        });
        return {
          encode: ({computePass, getBuffer}) =>
            kernel.dispatch(computePass, {
              bindings: {
                initialSpectrum: getBuffer(initialSpectrum),
                heightSpectrum: getBuffer(heightSpectrum),
                displacementXSpectrum: getBuffer(displacementXSpectrum),
                displacementZSpectrum: getBuffer(displacementZSpectrum),
                parameters: getBuffer(parameters)
              },
              x,
              y,
              z
            }),
          destroy: () => kernel.destroy()
        };
      }
    });

    // Keep the inverse transforms ordered so their scratch lifetimes can share storage.
    let previousTransformEnd: string | undefined;
    for (const [index, input] of spectra.entries()) {
      const transform = new GPUFFT2D({
        id: `${id}-fft-${index}`,
        width: resolution,
        height: resolution,
        direction: 'inverse',
        input,
        output: fields[index]
      });
      const [first, ...remaining] = transform.getCommandNodes(graph);
      graph.add(
        previousTransformEnd
          ? {...first, dependsOn: [...(first.dependsOn ?? []), previousTransformEnd]}
          : first
      );
      graph.add(remaining);
      previousTransformEnd = (remaining.at(-1) ?? first).id;
    }

    graph.addComputePass({
      id: `${id}-assemble`,
      resources: [
        ...fields.map(buffer => ({buffer, usage: 'storage-read' as const})),
        {buffer: displacement, usage: 'storage-write'},
        {buffer: normalFoam, usage: 'storage-read-write'},
        {buffer: parameters, usage: 'uniform'}
      ],
      compile: () => {
        const {kernel} = createBoundKernel(device, {
          id: `${id}-assembly`,
          source: SPECTRAL_OCEAN_ASSEMBLY_SHADER,
          shaderLayout: {
            bindings: [
              {name: 'heightField', type: 'read-only-storage', group: 0, location: 0},
              {name: 'displacementXField', type: 'read-only-storage', group: 0, location: 1},
              {name: 'displacementZField', type: 'read-only-storage', group: 0, location: 2},
              {name: 'displacements', type: 'storage', group: 0, location: 3},
              {name: 'normalFoam', type: 'storage', group: 0, location: 4},
              {name: 'parameters', type: 'uniform', group: 0, location: 5}
            ]
          }
        });
        return {
          encode: ({computePass, getBuffer}) =>
            kernel.dispatch(computePass, {
              bindings: {
                heightField: getBuffer(heightField),
                displacementXField: getBuffer(displacementXField),
                displacementZField: getBuffer(displacementZField),
                displacements: getBuffer(displacement),
                normalFoam: getBuffer(normalFoam),
                parameters: getBuffer(parameters)
              },
              x,
              y,
              z
            }),
          destroy: () => kernel.destroy()
        };
      }
    });
    return {result: {displacement, normalFoam, resolution}, destroy};
  } catch (error) {
    destroy();
    throw error;
  }
}

function resolveSpectralOceanSimulationProps(
  props: SpectralOceanSimulationProps
): ResolvedSpectralOceanSimulationProps {
  validateResolution(props.resolution);
  const patchSize = props.patchSize ?? DEFAULT_PATCH_SIZE;
  const windDirection = props.windDirection ?? DEFAULT_WIND_DIRECTION;
  const windSpeed = props.windSpeed ?? DEFAULT_WIND_SPEED;
  const amplitude = props.amplitude ?? DEFAULT_AMPLITUDE;
  const choppiness = props.choppiness ?? DEFAULT_CHOPPINESS;
  const gravity = props.gravity ?? DEFAULT_GRAVITY;
  const seed = props.seed ?? DEFAULT_SEED;
  const foamDecay = props.foamDecay ?? DEFAULT_FOAM_DECAY;
  const foamThreshold = props.foamThreshold ?? DEFAULT_FOAM_THRESHOLD;
  const foamGain = props.foamGain ?? DEFAULT_FOAM_GAIN;

  validatePositiveFinite('patchSize', patchSize);
  validatePositiveFinite('windSpeed', windSpeed);
  validatePositiveFinite('amplitude', amplitude);
  validateNonNegativeFinite('choppiness', choppiness);
  validatePositiveFinite('gravity', gravity);
  validateNonNegativeFinite('foamDecay', foamDecay);
  validatePositiveFinite('foamGain', foamGain);
  if (!Number.isFinite(foamThreshold) || foamThreshold < 0 || foamThreshold > 1) {
    throw new Error('SpectralOceanSimulation foamThreshold must be from 0 through 1.');
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error('SpectralOceanSimulation seed must be an unsigned 32-bit integer.');
  }
  if (!Number.isFinite(windDirection[0]) || !Number.isFinite(windDirection[1])) {
    throw new Error('SpectralOceanSimulation windDirection components must be finite.');
  }
  const windLength = Math.hypot(windDirection[0], windDirection[1]);
  if (windLength === 0) {
    throw new Error('SpectralOceanSimulation windDirection must be non-zero.');
  }

  return {
    id: props.id ?? 'spectral-ocean-simulation',
    resolution: props.resolution,
    patchSize,
    windDirection: Object.freeze([
      windDirection[0] / windLength,
      windDirection[1] / windLength
    ]) as readonly [number, number],
    windSpeed,
    amplitude,
    choppiness,
    gravity,
    seed,
    foamDecay,
    foamThreshold,
    foamGain
  };
}

function validateResolution(resolution: number): void {
  if (!Number.isInteger(resolution)) {
    throw new Error('SpectralOceanSimulation resolution must be an integer.');
  }
  if (resolution < SPECTRAL_OCEAN_MIN_RESOLUTION || resolution > SPECTRAL_OCEAN_MAX_RESOLUTION) {
    throw new Error(
      `SpectralOceanSimulation resolution must be from ${SPECTRAL_OCEAN_MIN_RESOLUTION} through ${SPECTRAL_OCEAN_MAX_RESOLUTION}.`
    );
  }
  if ((resolution & (resolution - 1)) !== 0) {
    throw new Error('SpectralOceanSimulation resolution must be a power of two.');
  }
}

function validatePositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`SpectralOceanSimulation ${name} must be positive and finite.`);
  }
}

function validateNonNegativeFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`SpectralOceanSimulation ${name} must be non-negative and finite.`);
  }
}

function validateSpectralOceanSimulationEncodeOptions(
  options: SpectralOceanSimulationEncodeOptions
): void {
  if (!Number.isFinite(options.time)) {
    throw new Error('SpectralOceanSimulation time must be finite.');
  }
  if (options.deltaTime !== undefined) {
    validateNonNegativeFinite('deltaTime', options.deltaTime);
  }
  if (options.resetFoamHistory !== undefined && typeof options.resetFoamHistory !== 'boolean') {
    throw new Error('SpectralOceanSimulation resetFoamHistory must be boolean.');
  }
}

function makeSpectralOceanUniformData(props: {
  resolution: number;
  patchSize: number;
  gravity: number;
  choppiness: number;
  time: number;
  deltaTime: number;
  foamDecay: number;
  foamThreshold: number;
  foamGain: number;
  resetFoamHistory: boolean;
}): Uint32Array {
  const data = new ArrayBuffer(SPECTRAL_OCEAN_UNIFORM_BYTE_LENGTH);
  const unsignedValues = new Uint32Array(data);
  const floatValues = new Float32Array(data);
  unsignedValues[0] = props.resolution;
  unsignedValues[1] = props.resetFoamHistory ? 1 : 0;
  floatValues[4] = props.patchSize;
  floatValues[5] = props.gravity;
  floatValues[6] = props.choppiness;
  floatValues[7] = props.time;
  floatValues[8] = props.deltaTime;
  floatValues[9] = props.foamDecay;
  floatValues[10] = props.foamThreshold;
  floatValues[11] = props.foamGain;
  return unsignedValues;
}
