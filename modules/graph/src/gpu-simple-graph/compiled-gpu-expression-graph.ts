// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../utils/graph-dispose';
import {compiledOperationContracts} from '../gpu-core/gpu-graph-declarations';
import type {GPUGraphCompileOptions} from '../gpu-core/gpu-result-selection';
import {Buffer, assert, type Device, type CommandEncoder} from '@luma.gl/core/api';
import {
  GPUDataEvaluator,
  GPUEvaluationScope,
  swizzle,
  interleave
} from '@luma.gl/graph/gpu-simple-graph';
import {
  ArithmeticOperation,
  type ArithmeticOp,
  type ArithmeticArgument
} from './operations/arithmetic-operation';
import {CPUVector, GPUVector} from '@luma.gl/graph/gpu-data';
import type {GPUGraph} from '../gpu-core/gpu-graph';
import {
  GPUExpressionOperation,
  getGPUExpressionRowInfo,
  getGPUExpressionFormat,
  makeGPUExpressionRowFormat,
  type GPUExpression
} from '../gpu-core/gpu-expression-operation';
import {
  GPUExpressionProgram,
  type GPUGraphRunBindings,
  type GPUGraphExecutionBindings,
  type GPUGraphRunOptions
} from '../gpu-core/gpu-expression-plan';

import {GPUUploadOperation, GPUCopyOperation} from '../gpu-core/gpu-transfer-operation';
import {executeGPUTransfer} from './gpu-transfer-execution';
import {encodeTextureCopy} from '../gpu-core/gpu-texture-copy';
import type {GPUGraphOutputs} from '../gpu-core/gpu-texture-plan';

import {GPUExpressionCastOperation} from './gpu-expression-cast-operation';
import {GPUExpressionRowOperation} from './gpu-expression-row-operation';
import {GPUFullscreenDrawOperation} from '../gpu-core/gpu-fullscreen-draw-operation';
import {GPUShaderPassKernel} from '../gpu-core/gpu-shader-pass-kernel';

import {GPUCPUOperation} from '../gpu-core/gpu-cpu-operation';
import {GPUCPUExecution} from '../gpu-core/gpu-cpu-execution';

/** Reusable expression program implemented through the unchanged evaluator API. */
export class CompiledGPUSimpleExpressionGraph<Outputs extends GPUGraphOutputs = GPUGraphOutputs> {
  private readonly program: GPUExpressionProgram;
  private readonly shaderPasses = new Map<GPUFullscreenDrawOperation, GPUShaderPassKernel>();
  private cpuExecution?: GPUCPUExecution;
  /** Whether this program accepts prepare() with GPU-resident bindings and a caller's encoder. */
  readonly supportsCallerOwnedEncoding: boolean;
  private running = false;
  private destroyed = false;

  constructor(
    readonly device: Device,
    source: GPUGraph,
    options: GPUGraphCompileOptions = {}
  ) {
    if (options.lowerings) throw new Error('Custom lowerings require GPUGraph');
    this.program = new GPUExpressionProgram(source, options);
    this.supportsCallerOwnedEncoding =
      device.type === 'webgpu' &&
      !this.program.requiresCPUExecution &&
      this.program.textures.length > 0 &&
      this.program.operations.every(
        operation =>
          operation instanceof GPUFullscreenDrawOperation ||
          (operation instanceof GPUCopyOperation &&
            this.program.textures.some(texture => texture.id === operation.input))
      );
    if (this.program.textures.length && device.type !== 'webgpu')
      throw new Error('SimpleGraph texture execution requires WebGPU');
    if (this.program.vectors.some(value => value.role === 'state'))
      throw new Error('SimpleGraph state execution is unsupported');
    if (
      this.program.operations.some(
        operation =>
          !(
            operation instanceof GPUCPUOperation ||
            operation instanceof GPUExpressionOperation ||
            operation instanceof GPUUploadOperation ||
            operation instanceof GPUFullscreenDrawOperation ||
            operation instanceof GPUCopyOperation
          )
      )
    )
      throw new Error(
        'SimpleGraph declarative execution supports expression, CPU, upload, copy and shader-pass operations only'
      );
    if (this.program.requiresCPUExecution)
      this.cpuExecution = new GPUCPUExecution(
        device,
        this.program,
        (source, outputs, contracts) =>
          new CompiledGPUSimpleExpressionGraph<Record<string, GPUVector>>(device, source, {
            outputs,
            [compiledOperationContracts]: contracts
          })
      );
    try {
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

  /** Prepare straight-line texture copies and shader passes without submitting work. */
  prepare(
    supplied: GPUGraphRunBindings | GPUGraphExecutionBindings<Outputs>,
    options: GPUGraphRunOptions<Outputs> = {}
  ) {
    assert(!this.destroyed && !this.running);
    if (!this.supportsCallerOwnedEncoding)
      throw new Error(
        'SimpleGraph prepare currently supports texture-copy and shader-pass programs only'
      );
    const resolved = this.program.resolveBindings(supplied, options);
    const invocation = this.program.prepare(this.device, resolved.bindings, resolved.options);
    let shaderPasses;
    try {
      shaderPasses = this.prepareShaderPasses(invocation);
    } catch (error) {
      invocation.destroy();
      throw error;
    }
    let encoded = false;
    let destroyed = false;
    return {
      outputs: invocation.getOutputs<Outputs>(),
      encode: (encoder: CommandEncoder): void => {
        assert(!this.destroyed && !destroyed && !encoded && encoder.device === this.device);
        encoded = true;
        for (const operation of this.program.operations) {
          if (operation instanceof GPUFullscreenDrawOperation) {
            shaderPasses.get(operation)!.encode(encoder);
            continue;
          }
          assert(operation instanceof GPUCopyOperation);
          encodeTextureCopy(
            encoder,
            invocation.textures!.values.get(operation.input)!,
            invocation.textures!.values.get(operation.output)!
          );
        }
      },
      destroy: (): void => {
        if (destroyed) return;
        destroyed = true;
        for (const pass of shaderPasses.values()) pass.destroy();
        invocation.finish();
      }
    };
  }

  async run(
    supplied: GPUGraphRunBindings | GPUGraphExecutionBindings<Outputs>,
    options: GPUGraphRunOptions<Outputs> = {}
  ): Promise<Outputs> {
    // Evaluators do not support concurrent evaluation on one execution scope.
    assert(!this.running && !this.destroyed);
    const resolvedBindings = this.program.resolveBindings(supplied, options);
    const bindings = resolvedBindings.bindings;
    const runOptions = resolvedBindings.options;
    const useCPU =
      this.program.requiresCPUExecution ||
      Object.values(bindings).some(value => value instanceof CPUVector);
    if (!this.cpuExecution && useCPU)
      this.cpuExecution = new GPUCPUExecution(
        this.device,
        this.program,
        (source, outputs, contracts) =>
          new CompiledGPUSimpleExpressionGraph<Record<string, GPUVector>>(this.device, source, {
            outputs,
            [compiledOperationContracts]: contracts
          })
      );
    this.running = true;
    if (useCPU && this.cpuExecution) {
      try {
        // Dynamic CPU results cannot be prepared into caller-owned storage yet.
        assert(!runOptions.outputTargets || Object.keys(runOptions.outputTargets).length === 0);
        return (await this.cpuExecution.run(bindings, this.program.outputLocations)) as Outputs;
      } finally {
        this.running = false;
      }
    }
    const evaluators = new Set<GPUDataEvaluator>();
    const scalarBuffers = new Set<Buffer>();
    let scope: GPUEvaluationScope | undefined;
    let invocation: ReturnType<GPUExpressionProgram['prepare']> | undefined;
    let shaderPasses:
      | ReturnType<CompiledGPUSimpleExpressionGraph['prepareShaderPasses']>
      | undefined;
    try {
      invocation = this.program.prepare(this.device, bindings, runOptions);
      shaderPasses = this.prepareShaderPasses(invocation);
      if (this.device.type === 'webgpu') scope = new GPUEvaluationScope(this.device);
      const retain = (evaluator: GPUDataEvaluator): GPUDataEvaluator => {
        evaluators.add(evaluator);
        return evaluator;
      };
      for (const operation of this.program.operations) {
        if (operation instanceof GPUFullscreenDrawOperation) {
          assert(scope);
          shaderPasses.get(operation)!.encode(scope.commandEncoder);
          continue;
        }
        if (operation instanceof GPUUploadOperation || operation instanceof GPUCopyOperation) {
          if (
            operation instanceof GPUCopyOperation &&
            invocation.textures?.values.has(operation.input)
          ) {
            assert(scope);
            encodeTextureCopy(
              scope.commandEncoder,
              invocation.textures.values.get(operation.input)!,
              invocation.textures.values.get(operation.output)!
            );
          } else executeGPUTransfer(this.device, operation, invocation.values, scope);
          continue;
        }
        const plan = this.program.expressions.find(plan => plan.operation === operation)!;
        const target = invocation.values.get(plan.operation.output) as GPUVector;
        for (const [chunkIndex, chunk] of target.data.entries()) {
          if (!chunk.length) continue;
          // Existing evaluator formatters append .0 to integer literals. Bind exponential
          // integers and float32 overflow as typed data instead of invalid shader literals.
          const lowerNumber = (inputValue: number): GPUDataEvaluator | number => {
            const value = Math.fround(inputValue);
            if (!Number.isFinite(value)) {
              // A host value would be inlined by the WebGPU evaluator. Keep overflow in storage.
              const buffer = this.device.createBuffer({
                data: new Float32Array([value]),
                usage: Buffer.STORAGE | Buffer.VERTEX | Buffer.COPY_SRC | Buffer.COPY_DST
              });
              scalarBuffers.add(buffer);
              return retain(
                new GPUDataEvaluator({
                  type: 'float32',
                  format: 'float32',
                  size: 1,
                  length: 1,
                  isConstant: true,
                  buffer
                })
              );
            }
            return Number.isInteger(value) && String(value).includes('e')
              ? retain(
                  new GPUDataEvaluator({
                    type: 'float32',
                    format: 'float32',
                    size: 1,
                    length: 1,
                    isConstant: true,
                    value: new Float32Array([value])
                  })
                )
              : value;
          };
          const arithmetic = (operation: ArithmeticOp, ...arguments_: ArithmeticArgument[]) =>
            retain(new GPUExpressionArithmeticOperation(operation, arguments_).output);
          const asEvaluator = (value: GPUDataEvaluator | number): GPUDataEvaluator =>
            typeof value === 'number'
              ? retain(
                  new GPUDataEvaluator({
                    type: 'float32',
                    format: 'float32',
                    size: 1,
                    length: 1,
                    isConstant: true,
                    value: new Float32Array([value])
                  })
                )
              : value;
          const lower = (expression: GPUExpression): GPUDataEvaluator | number => {
            switch (expression.kind) {
              case 'literal':
                return lowerNumber(expression.value);
              case 'reference': {
                const value = invocation!.values.get(expression.name)!;
                const format = plan.formats.get(expression.name)!;
                const {componentType, components} = getGPUExpressionRowInfo(format);
                if (typeof value === 'number') {
                  if (format === 'float32') return lowerNumber(value);
                  return retain(
                    new GPUDataEvaluator({
                      type: componentType,
                      format,
                      size: 1,
                      length: 1,
                      isConstant: true,
                      value:
                        format === 'uint32' ? new Uint32Array([value]) : new Int32Array([value])
                    })
                  );
                }
                const scalar = this.program.scalars.some(
                  declaration => declaration.id === expression.name
                );
                const input = value.data[scalar ? 0 : chunkIndex];
                return retain(
                  new GPUDataEvaluator({
                    type: componentType,
                    size: components,
                    length: input.length,
                    format,
                    buffer: input.buffer,
                    offset: input.byteOffset,
                    stride: input.byteStride,
                    isConstant: scalar
                  })
                );
              }
              case 'swizzle': {
                const input = asEvaluator(lower(expression.argument));
                // Constant views must select their values before legacy backend literal inlining.
                if (input.isConstant && input.value)
                  return retain(
                    new GPUDataEvaluator({
                      type: input.type,
                      size: expression.components.length,
                      isConstant: true,
                      value: new input.ValueType(
                        expression.components.map(
                          component =>
                            input.value![
                              input.offset / input.ValueType.BYTES_PER_ELEMENT + component
                            ]
                        )
                      )
                    })
                  );
                const selected = retain(swizzle(input, expression.components));
                // Legacy contiguous swizzles are borrowed views; preserve graph scalar broadcasting.
                return input.isConstant && !selected.isConstant
                  ? retain(
                      new GPUDataEvaluator({
                        type: selected.type,
                        size: selected.size,
                        source: selected,
                        isConstant: true
                      })
                    )
                  : selected;
              }
              case 'construct': {
                const argumentsList = expression.arguments.map(argument =>
                  asEvaluator(lower(argument))
                );
                const inputs =
                  argumentsList.length === 1 && argumentsList[0].size === 1
                    ? Array.from({length: expression.width}, () => argumentsList[0])
                    : argumentsList;
                return retain(interleave(...inputs));
              }
              case 'negate':
                return arithmetic('multiply', lower(expression.argument), -1);
              case 'cast': {
                const input = asEvaluator(lower(expression.argument));
                return retain(
                  new GPUExpressionCastOperation(
                    input,
                    expression.format,
                    plan.operation.integerRounding
                  ).output
                );
              }
              case 'call': {
                if (['dot', 'length', 'equalAll', 'select'].includes(expression.name)) {
                  const argumentsList = expression.arguments.map(argument =>
                    asEvaluator(lower(argument))
                  );
                  const format = getGPUExpressionFormat(expression, plan.formats);
                  if (expression.name === 'select') {
                    const condition = retain(
                      new GPUExpressionRowOperation(
                        'expression-mask',
                        {condition: argumentsList[0]},
                        makeGPUExpressionRowFormat('uint32', argumentsList[0].size)
                      ).output
                    );
                    return retain(
                      new GPUExpressionRowOperation(
                        'select',
                        {
                          condition,
                          whenTrue: argumentsList[1],
                          whenFalse: argumentsList[2]
                        },
                        format
                      ).output
                    );
                  }
                  const name = expression.name as 'dot' | 'length' | 'equalAll';
                  const inputs: Record<string, GPUDataEvaluator> =
                    name === 'length'
                      ? {x: argumentsList[0]}
                      : {x: argumentsList[0], y: argumentsList[1]};
                  return retain(new GPUExpressionRowOperation(name, inputs, format).output);
                }
                const first = lower(expression.arguments[0]);
                if (expression.name === 'pow')
                  return arithmetic('pow', first, lower(expression.arguments[1]));
                return arithmetic(expression.name as ArithmeticOp, first);
              }
              case 'binary': {
                if (expression.operator === '>') {
                  return retain(
                    new GPUExpressionRowOperation(
                      'greater-than',
                      {
                        left: asEvaluator(lower(expression.left)),
                        right: asEvaluator(lower(expression.right))
                      },
                      getGPUExpressionFormat(expression, plan.formats)
                    ).output
                  );
                }
                const operation = (
                  {'+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide'} as const
                )[expression.operator];
                return arithmetic(operation, lower(expression.left), lower(expression.right));
              }
            }
          };
          // Force a deferred output even for an identity or literal expression.
          const evaluator = arithmetic('multiply', lower(plan.expression), 1);
          if (evaluator.length !== chunk.length)
            throw new Error('Scalar-only expressions require a scalar output');
          const targetBuffer = chunk.buffer instanceof Buffer ? chunk.buffer : chunk.buffer.buffer;
          evaluator.setTargetBuffer({
            buffer: targetBuffer,
            byteOffset: chunk.byteOffset,
            byteStride: chunk.byteStride
          });
          if (scope) await scope.evaluate(evaluator);
          else await evaluator.evaluate(this.device);
        }
      }
      scope?.submit();
      return invocation.finish<Outputs>();
    } catch (error) {
      scope?.cancel();
      invocation?.destroy();
      throw error;
    } finally {
      for (const pass of shaderPasses?.values() ?? []) pass.destroy();
      for (const evaluator of evaluators) evaluator.destroy();
      for (const buffer of scalarBuffers) buffer.destroy();
      this.running = false;
    }
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  destroy(): void {
    // A running program owns evaluator resources until execution finishes.
    assert(!this.running);
    this.cpuExecution?.destroy();
    for (const kernel of this.shaderPasses.values()) kernel.destroy();
    this.shaderPasses.clear();
    this.destroyed = true;
  }

  private prepareShaderPasses(invocation: ReturnType<GPUExpressionProgram['prepare']>) {
    const passes = new Map<
      GPUFullscreenDrawOperation,
      ReturnType<GPUShaderPassKernel['prepare']>
    >();
    try {
      for (const [operation, kernel] of this.shaderPasses)
        passes.set(operation, kernel.prepare(invocation.textures!.values, invocation.values));
      return passes;
    } catch (error) {
      for (const pass of passes.values()) pass.destroy();
      throw error;
    }
  }
}

/** Keep graph scalar arithmetic on the GPU with the same float32 boundaries as vectors. */
class GPUExpressionArithmeticOperation extends ArithmeticOperation {
  protected override shouldExecuteOnCPU(): boolean {
    return false;
  }
}
