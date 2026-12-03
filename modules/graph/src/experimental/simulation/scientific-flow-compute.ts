// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../../utils/graph-dispose';
import {
  Buffer,
  type Texture,
  type Device,
  type ComputePass,
  type CommandEncoder
} from '@luma.gl/core/api';
import type {GPUGraphFrame, GPUCommandGraphEncoding} from '../../gpu-core/index';
import {FlowFramePublication, type FlowGraphStep} from './flow-frame';
import type {Kernel} from '../../execution/compute/kernel';
import {createScientificFlowKernel} from './scientific-flow-kernel';
import type {ScientificFlowField} from './scientific-flow-field';

type FlowBindings = {
  parameters: Buffer;
  previous: Buffer;
  next: Buffer;
  velocityField: Texture;
  nextVelocityField: Texture;
};

export class ScientificFlowCompute {
  readonly particleCount: number;
  readonly state: readonly [Buffer, Buffer];
  readonly uniforms: Buffer;
  readonly kernel: Kernel;
  private readonly publication = new FlowFramePublication();
  private current = 0;
  private frame = 0;
  private readonly device: Device;
  private field: ScientificFlowField;
  private nextField: ScientificFlowField;
  private timeRange: readonly [number, number] | undefined;
  private elapsedTime = 0;
  private timeCompensation = 0;
  private readonly lifetime: number;
  private readonly seed: number;
  readonly integrator: 'rk2' | 'rk4';
  constructor(
    device: Device,
    field: ScientificFlowField,
    options: {
      particleCount: number;
      lifetime: number;
      seed: number;
      integrator?: 'rk2' | 'rk4';
    }
  ) {
    if (device.type !== 'webgpu') throw new Error('ScientificFlowCompute requires WebGPU');
    this.device = device;
    this.field = field;
    this.nextField = field;
    this.particleCount = options.particleCount;
    this.lifetime = options.lifetime;
    this.seed = options.seed;
    this.integrator = options.integrator ?? 'rk4';
    if (
      !Number.isSafeInteger(this.particleCount) ||
      this.particleCount < 1 ||
      this.particleCount > 1048576 ||
      !Number.isFinite(this.lifetime) ||
      this.lifetime <= 0 ||
      !Number.isInteger(this.seed) ||
      this.seed < 0 ||
      this.seed > 0xffffffff
    )
      throw new Error('Invalid flow parameters');
    const initial = new Float32Array(this.particleCount * 4);
    for (let index = 0; index < this.particleCount; index++) initial[4 * index + 2] = -1;
    const createState = (index: number) =>
      device.createBuffer({
        id: 'scientific-flow-state-' + index,
        byteLength: initial.byteLength,
        usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
        data: initial
      });
    this.state = [createState(0), createState(1)];
    this.uniforms = device.createBuffer({
      id: 'scientific-flow-parameters',
      byteLength: 64,
      usage: Buffer.UNIFORM | Buffer.COPY_DST
    });
    this.kernel = createScientificFlowKernel(device);
  }
  /** Bind a collocated timestamp pair. The graph owns and validates these fields. */
  setTimeInterval(
    field: ScientificFlowField,
    nextField: ScientificFlowField,
    timeRange: readonly [number, number]
  ): void {
    this.publication.assertIdle();
    if (
      !timeRange.every(Number.isFinite) ||
      timeRange[1] <= timeRange[0] ||
      field.layout !== nextField.layout ||
      field.texture.width !== nextField.texture.width ||
      field.texture.height !== nextField.texture.height ||
      field.field.coordinates !== nextField.field.coordinates ||
      field.periodicLongitude !== nextField.periodicLongitude ||
      !field.field.bounds.every((value, index) => value === nextField.field.bounds[index]) ||
      (this.timeRange && (timeRange[0] !== this.time || this.remainingTime !== 0))
    ) {
      throw new Error('Invalid scientific flow interval');
    }
    if (!this.timeRange && this.frame > 0) throw new Error('Initialize time before stepping');
    this.field = field;
    this.nextField = nextField;
    this.timeRange = [timeRange[0], timeRange[1]];
    this.elapsedTime = 0;
    this.timeCompensation = 0;
  }

  get time(): number {
    return (this.timeRange?.[0] ?? 0) + this.elapsedTime;
  }

  /** Seconds to the next snapshot; infinity for steady fields. Avoid epoch subtraction. */
  get remainingTime(): number {
    return this.timeRange ? this.timeRange[1] - this.timeRange[0] - this.elapsedTime : Infinity;
  }

  /** Half-cell travel bound for either snapshot, also capped at 1/30 second. */
  get maximumTimeStep(): number {
    return Math.min(
      1 / 30,
      0.5 / Math.max(this.field.maximumCellSpeed, this.nextField.maximumCellSpeed)
    );
  }

  validateStep(deltaTime: number, substeps = 1): void {
    const endTime = this.elapsedTime + deltaTime * substeps;
    if (
      !Number.isFinite(deltaTime) ||
      deltaTime < 0 ||
      deltaTime > 1 / 30 ||
      !Number.isInteger(substeps) ||
      substeps < 1 ||
      substeps > 4096 ||
      !Number.isFinite(endTime) ||
      (this.timeRange && endTime > (this.timeRange[1] - this.timeRange[0]) * (1 + 1e-12))
    ) {
      throw new Error('ScientificFlowCompute requires a bounded timestep within its interval');
    }
  }

  /** Substeps execute in one dispatch. Submit a raw compute pass before recording again. */
  encode(pass: ComputePass, deltaTime: number, substeps = 1): void {
    const {bytes, publish} = this.prepareStep(deltaTime, substeps);
    this.uniforms.write(bytes);
    this.dispatchBound(pass, {
      parameters: this.uniforms,
      previous: this.output,
      next: this.previous,
      velocityField: this.field.texture,
      nextVelocityField: this.nextField.texture
    });
    publish();
  }

  /** @internal Apply an encoder-ordered step and publish it through the frame when supplied. */
  recordStep(
    target: CommandEncoder | GPUGraphFrame,
    deltaTime: number,
    substeps: number,
    encode: (encoder: CommandEncoder) => GPUCommandGraphEncoding
  ): FlowGraphStep | GPUCommandGraphEncoding {
    const {bytes, publish} = this.prepareStep(deltaTime, substeps);
    return this.publication.record(target, this.previous, this.output, publish, encoder => {
      this.device.writeBufferViaCommandEncoder(encoder, this.uniforms, bytes);
      return encode(encoder);
    });
  }

  /** @internal Dispatch with bindings resolved by the enclosing command graph. */
  dispatchBound(pass: ComputePass, bindings: FlowBindings): void {
    this.kernel.dispatch(pass, {x: Math.ceil(this.particleCount / 128), bindings});
  }

  /** @internal Ensure no recorded frame still borrows the simulation's resources. */
  assertFrameIdle(): void {
    this.publication.assertIdle();
  }

  private prepareStep(
    deltaTime: number,
    substeps: number
  ): {bytes: Uint8Array; publish: () => void} {
    this.publication.assertIdle();
    this.validateStep(deltaTime, substeps);
    const [west, south, east, north] = this.field.field.bounds;
    const bytes = new ArrayBuffer(64);
    const view = new DataView(bytes);
    [
      west,
      south,
      east - west,
      north - south,
      deltaTime,
      this.lifetime,
      this.integrator === 'rk4' ? 1 : 0,
      0
    ].forEach((value, index) => view.setFloat32(index * 4, value, true));
    [
      this.particleCount,
      (this.field.field.coordinates === 'lnglat' ? 1 : 0) |
        (this.field.periodicLongitude ? 2 : 0) |
        (this.field.layout === 'c-grid' ? 8 : 0),
      this.seed,
      this.frame
    ].forEach((value, index) => view.setUint32(32 + index * 4, value, true));
    const duration = this.timeRange ? this.timeRange[1] - this.timeRange[0] : 1;
    [
      this.timeRange ? this.elapsedTime / duration : 0,
      this.timeRange ? Math.min(1, (this.elapsedTime + deltaTime * substeps) / duration) : 0,
      substeps,
      0
    ].forEach((value, index) => view.setFloat32(48 + index * 4, value, true));
    return {
      bytes: new Uint8Array(bytes),
      publish: () => {
        this.current = 1 - this.current;
        this.frame = (this.frame + substeps) >>> 0;
        // Compensated, interval-relative accumulation avoids adding frame durations to an epoch.
        const increment = deltaTime * substeps - this.timeCompensation;
        const endTime = this.elapsedTime + increment;
        this.timeCompensation = endTime - this.elapsedTime - increment;
        this.elapsedTime = endTime;
        if (this.timeRange && Math.abs(this.elapsedTime - duration) <= 1e-12 * duration) {
          this.elapsedTime = duration;
          this.timeCompensation = 0;
        }
      }
    };
  }

  get output(): Buffer {
    return this.state[this.current];
  }
  get previous(): Buffer {
    return this.state[1 - this.current];
  }
  step(deltaTime: number): Buffer {
    this.validateStep(deltaTime);
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    this.encode(pass, deltaTime);
    pass.end();
    this.device.submit(encoder.finish());
    return this.output;
  }
  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  destroy(): void {
    this.assertFrameIdle();
    this.kernel.destroy();
    this.uniforms.destroy();
    for (const buffer of this.state) buffer.destroy();
  }
}
