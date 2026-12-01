// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../../utils/graph-dispose';
import {
  Buffer,
  Texture,
  type CommandEncoder,
  type ComputePass,
  type Device
} from '@luma.gl/core/api';
import {
  GPUCommandGraph,
  GPUGraphFrame,
  type CompiledGPUCommandGraph,
  type GPUCommandGraphEncoding
} from '../../gpu-core/index';
import type {FlowGraphStep} from './flow-frame';
import {createScientificFlowNode} from './scientific-flow-kernel';
import {ScientificFlowCompute} from './scientific-flow-compute';
import {ScientificFlowField, type ScientificFlowInput} from './scientific-flow-field';

export type ScientificFlowGraphProps = {
  input: ScientificFlowInput;
  /** Optional following snapshot; requires timeRange. Both snapshots share one grid. */
  nextInput?: ScientificFlowInput;
  timeRange?: readonly [number, number];
  particleCount?: number;
  lifetime?: number;
  seed?: number;
  bounds?: readonly [number, number, number, number];
  coordinates?: 'cartesian' | 'lnglat';
  /** Repeat longitude across matching first/last grid columns. */
  periodicLongitude?: boolean;
  integrator?: 'rk2' | 'rk4';
};

/** Scientific upload -> bilinear sampling -> Runge–Kutta integration -> GPU storage buffer. */
export class ScientificFlowGraph {
  private currentField: ScientificFlowField;
  private readonly fieldOptions: Pick<
    ScientificFlowGraphProps,
    'bounds' | 'coordinates' | 'periodicLongitude'
  >;
  private nextField: ScientificFlowField;
  readonly simulation: ScientificFlowCompute;
  readonly commandGraph: CompiledGPUCommandGraph;
  private readonly device: Device;

  constructor(device: Device, props: ScientificFlowGraphProps) {
    this.device = device;
    this.fieldOptions = {
      bounds: props.bounds,
      coordinates: props.coordinates,
      periodicLongitude: props.periodicLongitude
    };
    if (Boolean(props.nextInput) !== Boolean(props.timeRange)) {
      throw new Error('nextInput and timeRange must be supplied together');
    }
    this.currentField = new ScientificFlowField(device, props);
    this.nextField = this.field;
    let simulation: ScientificFlowCompute | undefined;
    try {
      if (props.nextInput)
        this.nextField = new ScientificFlowField(device, {...props, input: props.nextInput});
      simulation = this.simulation = new ScientificFlowCompute(device, this.field, {
        particleCount: props.particleCount ?? 65536,
        lifetime: props.lifetime ?? 20,
        seed: props.seed ?? 1,
        integrator: props.integrator
      });
      if (props.timeRange)
        this.simulation.setTimeInterval(this.field, this.nextField, props.timeRange);
      const graph = new GPUCommandGraph(device, {
        id: 'scientific-flow'
      });
      const byteLength = this.simulation.output.byteLength;
      const previous = graph.importBuffer({id: 'flow-previous', byteLength, usage: Buffer.STORAGE});
      const next = graph.importBuffer({id: 'flow-next', byteLength, usage: Buffer.STORAGE});
      const uniforms = graph.importBuffer(
        {id: 'flow-uniforms', byteLength: 64, usage: Buffer.UNIFORM},
        this.simulation.uniforms
      );
      const textureDescriptor = {
        width: this.field.texture.width,
        height: this.field.texture.height,
        format: 'rgba32float' as const,
        usage: Texture.SAMPLE
      };
      const velocity = graph.importTexture({id: 'flow-velocity', ...textureDescriptor});
      const nextVelocity = graph.importTexture({id: 'flow-next-velocity', ...textureDescriptor});
      graph.add(
        createScientificFlowNode({
          id: 'advect-particles',
          count: this.simulation.particleCount,
          previous,
          next,
          parameters: uniforms,
          parameterUsage: 'uniform',
          field: velocity,
          following: nextVelocity,
          compile: () => ({
            encode: ({computePass, getBuffer, getTexture}) =>
              this.simulation.dispatchBound(computePass, {
                previous: getBuffer(previous),
                next: getBuffer(next),
                parameters: getBuffer(uniforms),
                velocityField: getTexture(velocity),
                nextVelocityField: getTexture(nextVelocity)
              })
          })
        })
      );
      this.commandGraph = graph.compile();
    } catch (error) {
      simulation?.destroy();
      this.field.destroy();
      this.nextField.destroy();
      throw error;
    }
  }

  /** Record one bounded step into the caller's compute pass. Submit before encoding another step. */
  encode(pass: ComputePass, deltaTime: number): void {
    this.simulation.encode(pass, deltaTime);
  }

  /** Advance by at most 1/30 second and submit. No particle readback is performed. */
  step(deltaTime: number): Buffer {
    return this.submitStep(deltaTime, 1);
  }

  /** Record a tentative step. The output can feed other GPU work in this frame. */
  record(frame: GPUGraphFrame, deltaTime: number, substeps?: number): FlowGraphStep;
  /** Record a step on a raw encoder and advance the CPU state immediately. Submit before reuse. */
  record(encoder: CommandEncoder, deltaTime: number, substeps?: number): GPUCommandGraphEncoding;
  record(
    target: CommandEncoder | GPUGraphFrame,
    deltaTime: number,
    substeps = 1
  ): FlowGraphStep | GPUCommandGraphEncoding {
    return this.simulation.recordStep(target, deltaTime, substeps, encoder =>
      this.commandGraph.encode(encoder, {
        parameters: undefined,
        textures: {
          'flow-velocity': this.field.texture,
          'flow-next-velocity': this.nextField.texture
        },
        buffers: {
          'flow-previous': this.output,
          'flow-next': this.previous
        }
      })
    );
  }

  get field(): ScientificFlowField {
    return this.currentField;
  }

  /** Elapsed simulation time in seconds, initialized from timeRange for temporal fields. */
  get time(): number {
    return this.simulation.time;
  }

  /** Maximum duration of an integration substep for the resident field. */
  get maximumTimeStep(): number {
    return this.simulation.maximumTimeStep;
  }

  /** Seconds remaining in the resident interval, or infinity for a steady field. */
  get remainingTime(): number {
    return this.simulation.remainingTime;
  }

  /** Advance an interval using half-cell/1/30-second bounded substeps in one GPU dispatch. */
  advance(deltaTime: number): Buffer {
    const substeps = Math.max(1, Math.ceil(deltaTime / this.simulation.maximumTimeStep));
    return this.submitStep(deltaTime / substeps, substeps);
  }

  private submitStep(deltaTime: number, substeps: number): Buffer {
    using frame = new GPUGraphFrame(this.device.createCommandEncoder());
    this.record(frame, deltaTime, substeps);
    frame.submit();
    frame.complete();
    return this.output;
  }

  /** At the interval endpoint, retain its last snapshot and upload the following one. */
  setNextSnapshot(input: ScientificFlowInput, endTime: number): void {
    this.simulation.assertFrameIdle();
    if (this.nextField === this.field) throw new Error('A temporal field pair is required');
    const nextField = new ScientificFlowField(this.device, {
      input,
      ...this.fieldOptions
    });
    try {
      this.simulation.setTimeInterval(this.nextField, nextField, [this.time, endTime]);
    } catch (error) {
      nextField.destroy();
      throw error;
    }
    this.field.destroy();
    this.currentField = this.nextField;
    this.nextField = nextField;
  }

  get output(): Buffer {
    return this.simulation.output;
  }

  get previous(): Buffer {
    return this.simulation.previous;
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  destroy(): void {
    this.simulation.assertFrameIdle();
    this.commandGraph.destroy();
    this.simulation.destroy();
    this.field.destroy();
    this.nextField.destroy();
  }
}
