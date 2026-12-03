// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../utils/graph-dispose';
import {compiledOperationContracts} from './gpu-graph-declarations';
import type {GPUGraphCompileOptions} from './gpu-result-selection';
import {assert, type CommandEncoder, type Device} from '@luma.gl/core/api';
import {CPUVector, GPUVector} from '@luma.gl/graph/gpu-data';
import {
  getTextureBindingInfo,
  type GPUGraphTextureBinding,
  type GPUGraphOutputs
} from './gpu-texture-plan';
import {GPUGraph} from './gpu-graph';
import type {CompiledGPUCommandGraph} from './gpu-command-graph';
import {
  GPUGraphCompiler,
  invocationTextureAllocations,
  validateWebGPUOperations
} from './gpu-graph-compiler';
import type {GPUGraphOperationLowering} from './gpu-graph-lowering';
import {
  GPUGraphState,
  type GPUGraphStateBindings,
  type GPUGraphStateOptions
} from './gpu-graph-state';
import {GPUExpressionOperation} from './gpu-expression-operation';
import {
  GPUExpressionProgram,
  type GPUExpressionInvocation,
  type GPUGraphRunBindings,
  type GPUGraphExecutionBindings,
  type GPUGraphRunOptions
} from './gpu-expression-plan';
import {GPUExpressionKernel} from './gpu-expression-kernel';
import {GPUFullscreenDrawOperation} from './gpu-fullscreen-draw-operation';
import {GPUShaderPassKernel} from './gpu-shader-pass-kernel';
import {GPUCPUExecution} from './gpu-cpu-execution';

/** Reusable WebGPU program. Returned output vectors belong to the caller. */
export class CompiledGPUGraph<Outputs extends GPUGraphOutputs = GPUGraphOutputs> {
  private readonly program: GPUExpressionProgram;
  private readonly stageLowerings: readonly GPUGraphOperationLowering[];
  private readonly compiler: GPUGraphCompiler;
  private readonly kernels = new Map<GPUExpressionOperation, GPUExpressionKernel>();
  private readonly shaderPasses = new Map<GPUFullscreenDrawOperation, GPUShaderPassKernel>();
  private destroyed = false;
  private runningCPU = false;
  private cpuExecution?: GPUCPUExecution;
  /** Whether this program accepts prepare() with GPU-resident bindings and a caller's encoder. */
  get supportsCallerOwnedEncoding(): boolean {
    return !this.program.requiresCPUExecution;
  }

  /**
   * Prepares a semantic program for repeated execution with the selected results and custom
   * lowerings.
   */
  constructor(
    readonly device: Device,
    source: GPUGraph,
    options: GPUGraphCompileOptions = {},
    lowerings?: readonly GPUGraphOperationLowering[]
  ) {
    if (device.type !== 'webgpu') throw new Error('GPUGraph execution requires WebGPU');
    this.program = new GPUExpressionProgram(source, options);
    this.stageLowerings = lowerings ?? options.lowerings ?? [];
    this.compiler = new GPUGraphCompiler(device, [
      ...(lowerings ?? options.lowerings ?? []),
      {
        type: 'fullscreen-draw',
        lower: (operation: GPUFullscreenDrawOperation, context) =>
          this.shaderPasses.get(operation)!.lower(context)
      },
      {
        type: 'expression',
        lower: (operation: GPUExpressionOperation, context) =>
          this.kernels.get(operation)!.lower(context)
      }
    ]);
    if (this.program.requiresCPUExecution) {
      this.cpuExecution = new GPUCPUExecution(
        device,
        this.program,
        (source, outputs, contracts) =>
          new CompiledGPUGraph<Record<string, GPUVector>>(
            device,
            source,
            {outputs, [compiledOperationContracts]: contracts},
            lowerings ?? options.lowerings
          )
      );
      return;
    }
    validateWebGPUOperations(
      this.program.operations,
      this.compiler,
      this.program.operationContracts
    );
    try {
      for (const plan of this.program.expressions)
        this.kernels.set(plan.operation, new GPUExpressionKernel(device, this.program, plan));
      for (const operation of this.program.operations)
        if (operation instanceof GPUFullscreenDrawOperation)
          this.shaderPasses.set(
            operation,
            new GPUShaderPassKernel(device, operation, this.program)
          );
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  /** Bind borrowed state by default, or allocate independent copies explicitly. */
  createState(bindings: GPUGraphStateBindings, options: GPUGraphStateOptions = {}): GPUGraphState {
    // State creation requires a live compiled program; its lifetime is independent afterward.
    assert(!this.destroyed);
    return new GPUGraphState(
      this.device,
      this.program,
      this.program.vectors.filter(value => value.role === 'state'),
      bindings,
      options
    );
  }

  /**
   * Resolves one invocation's inputs and state, executes the program, and returns its selected
   * outputs.
   */
  async run(
    supplied: GPUGraphRunBindings | GPUGraphExecutionBindings<Outputs>,
    options: GPUGraphRunOptions<Outputs> = {}
  ): Promise<Outputs> {
    assert(!this.destroyed && !this.runningCPU);
    const resolved = this.program.resolveBindings(supplied, options);
    const {bindings} = resolved;
    const useCPU =
      this.program.requiresCPUExecution ||
      Object.values(bindings).some(value => value instanceof CPUVector);
    if (!this.cpuExecution && useCPU)
      this.cpuExecution = new GPUCPUExecution(
        this.device,
        this.program,
        (source, outputs, contracts) =>
          new CompiledGPUGraph<Record<string, GPUVector>>(
            this.device,
            source,
            {outputs, [compiledOperationContracts]: contracts},
            this.stageLowerings
          )
      );
    if (useCPU && this.cpuExecution) {
      // Dynamic CPU outputs are owned by the invocation, not caller-provided targets.
      assert(
        !resolved.options.outputTargets || Object.keys(resolved.options.outputTargets).length === 0
      );
      this.runningCPU = true;
      try {
        return (await this.cpuExecution.run(
          resolved.bindings,
          this.program.outputLocations
        )) as Outputs;
      } finally {
        this.runningCPU = false;
      }
    }
    const execution = this.prepareResolved(supplied, resolved);
    let encoder: CommandEncoder | undefined;
    try {
      encoder = this.device.createCommandEncoder();
      execution.encode(encoder);
      this.device.submit(encoder.finish());
      return execution.outputs;
    } catch (error) {
      execution.discard();
      throw error;
    } finally {
      execution.destroy();
      encoder?.destroy();
    }
  }

  /** Bind one invocation without encoding or submitting commands. */
  prepare(
    supplied: GPUGraphRunBindings | GPUGraphExecutionBindings<Outputs>,
    options: GPUGraphRunOptions<Outputs> = {}
  ): PreparedGPUGraphExecution<Outputs> {
    // A destroyed compiled program cannot encode further work.
    assert(!this.destroyed);
    if (!this.supportsCallerOwnedEncoding)
      throw new Error('CPU operations require asynchronous run(), not prepare()');
    return this.prepareResolved(supplied, this.program.resolveBindings(supplied, options));
  }

  private prepareResolved(
    supplied: GPUGraphRunBindings | GPUGraphExecutionBindings<Outputs>,
    resolved: ReturnType<GPUExpressionProgram['resolveBindings']>
  ): PreparedGPUGraphExecution<Outputs> {
    const state = (supplied as GPUGraphExecutionBindings).state;
    const releaseState = state instanceof GPUGraphState ? state.retain(this.program) : undefined;
    try {
      return this.prepareExecution(resolved.bindings, resolved.options, releaseState);
    } catch (error) {
      releaseState?.();
      throw error;
    }
  }

  private prepareExecution(
    bindings: GPUGraphRunBindings,
    options: GPUGraphRunOptions,
    releaseState?: () => void
  ): PreparedGPUGraphExecution<Outputs> {
    const invocation = this.program.prepare(this.device, bindings, options, true);
    let executable: CompiledGPUCommandGraph | undefined;
    try {
      for (const kernel of this.shaderPasses.values())
        kernel.validateTextures(invocation.textures!.values);
      const resolved = new GPUGraph();
      for (const scalar of this.program.scalars) resolved.compiler.scalar(scalar.id, scalar.format);
      const vectors: Record<string, GPUVector> = Object.create(null);
      const scalars: Record<string, number> = Object.create(null);
      for (const [name, value] of invocation.values) {
        if (typeof value === 'number') scalars[name] = value;
        else if (this.program.vectors.some(vector => vector.id === name)) vectors[name] = value;
      }
      for (const [name, value] of Object.entries(bindings)) {
        if (typeof value === 'number') scalars[name] = value;
      }
      for (const vector of this.program.vectors) {
        const binding = vectors[vector.id];
        const transient = invocation.transientVectors.get(vector.id);
        if (transient) {
          resolved.addDeclaration(
            vector.id,
            {
              type: 'vector',
              format: vector.format,
              length: transient.length,
              chunkLengths: transient.chunkLengths
            },
            'value'
          );
          continue;
        }
        if (!binding && vector.length === undefined)
          throw new Error(`Missing length or execution binding for ${vector.id}`);
        resolved.compiler.vector(vector.id, vector.format, binding?.length ?? vector.length, {
          external: Boolean(binding),
          chunkLengths: binding?.data.map(chunk => chunk.length) ?? vector.chunkLengths
        });
      }
      const textures: Record<string, GPUGraphTextureBinding> = Object.create(null);
      for (const texture of this.program.textures) {
        const binding = invocation.textures!.values.get(texture.id)!;
        const info = getTextureBindingInfo(binding);
        resolved.compiler.texture(texture.id, {
          format: info.format,
          dimension: info.dimension,
          width: info.width,
          height: info.height,
          depth: info.depth,
          mipLevels: info.mipLevels,
          samples: info.samples,
          usage: info.texture.props.usage,
          external: true
        });
        textures[texture.id] = binding;
      }
      resolved.add(this.program.operations);
      const compilation = this.compiler.compile(resolved, {
        vectors,
        scalars,
        textures,
        [invocationTextureAllocations]: invocation.textures!.allocationNames,
        [compiledOperationContracts]: this.program.operationContracts
      });
      for (const scalar of this.program.scalars) {
        const target = invocation.values.get(scalar.id);
        if (!(target instanceof GPUVector)) continue;
        const source = compilation.scalars.get(scalar.id)!.view;
        const destination = compilation.graph.importGPUVector(`${scalar.id}-result`, target)
          .data[0];
        compilation.graph.addCopyPass({
          id: `${scalar.id}-result-copy`,
          resources: [
            {buffer: source, usage: 'copy-source'},
            {buffer: destination, usage: 'copy-destination'}
          ],
          compile: () => ({
            encode: ({commandEncoder, getBuffer}) =>
              commandEncoder.copyBufferToBuffer({
                sourceBuffer: getBuffer(source),
                sourceOffset: source.byteOffset,
                destinationBuffer: getBuffer(destination),
                destinationOffset: destination.byteOffset,
                size: 4
              })
          })
        });
      }
      executable = compilation.graph.compile();
      return new PreparedGPUGraphExecution<Outputs>(
        this.device,
        invocation,
        executable,
        () => {
          // Keep the compiled program alive until encoding and submission have completed.
          assert(!this.destroyed);
        },
        releaseState
      );
    } catch (error) {
      executable?.destroy();
      invocation.destroy();
      throw error;
    }
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /**
   * Releases compilation and execution resources held by this program. Caller-provided inputs and
   * state retain their own lifetime.
   */
  destroy(): void {
    // CPU callbacks may still be awaiting input readback or producing output arrays.
    assert(!this.runningCPU);
    this.cpuExecution?.destroy();
    for (const kernel of this.shaderPasses.values()) kernel.destroy();
    this.shaderPasses.clear();
    for (const kernel of this.kernels.values()) kernel.destroy();
    this.kernels.clear();
    this.destroyed = true;
  }
}

/** One bound invocation. Outputs remain caller-owned after destruction. */
export class PreparedGPUGraphExecution<Outputs extends GPUGraphOutputs = GPUGraphOutputs> {
  readonly outputs: Outputs;
  private encoded = false;
  private destroyed = false;

  /** @internal Use CompiledGPUGraph.prepare(). */
  constructor(
    private readonly device: Device,
    private readonly invocation: GPUExpressionInvocation,
    private readonly executable: CompiledGPUCommandGraph,
    private readonly checkProgram: () => void,
    private readonly releaseState?: () => void
  ) {
    this.outputs = invocation.getOutputs<Outputs>();
  }

  /** Append commands once to a caller-owned encoder; never finish or submit it. */
  encode(commandEncoder: CommandEncoder): void {
    // An execution is single-use, and its encoder must belong to the same device.
    assert(!this.destroyed && !this.encoded && commandEncoder.device === this.device);
    this.checkProgram();
    // A partial encoding cannot be retried. Discard the caller's encoder on failure.
    this.encoded = true;
    this.executable.encode(commandEncoder, {parameters: undefined});
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Release scratch after submission, or after abandoning an unsubmitted encoder. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try {
      this.executable.destroy();
    } finally {
      try {
        this.invocation.finish();
      } finally {
        this.releaseState?.();
      }
    }
  }

  /** @internal run() has no caller to receive allocated outputs when it fails. */
  discard(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try {
      this.executable.destroy();
    } finally {
      try {
        this.invocation.destroy();
      } finally {
        this.releaseState?.();
      }
    }
  }
}
