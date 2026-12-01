// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {CompiledGPUGraph} from './compiled-gpu-graph';
import type {
  GPUGraphCompileOptions,
  SelectedOutputs,
  OutputSelection
} from './gpu-result-selection';
import type {Device} from '@luma.gl/core';
import type {GPUGraphOutputs} from './gpu-texture-plan';

import type {TextureFormat} from '@luma.gl/core';
import type {GPUGraphTextureViewProps} from './gpu-command-graph';

import {
  GPUCompositeOperation,
  getGPUOperationTree,
  type GPUGraphOperationLike,
  type GPUGraphOperationMetadata,
  type GPUGraphOperationTree,
  type GPUGraphStep
} from './gpu-operation';
import {
  type GPUGraphScalarDescriptor,
  type GPUGraphTextureDescriptor,
  type GPUGraphVectorDescriptor,
  type GPUGraphValueDescriptor,
  type GPUGraphValueRole,
  GPUGraphScalar,
  GPUGraphTexture,
  GPUGraphTextureViewRef,
  type GPUGraphTextureProps,
  GPUGraphVector,
  type GPUGraphScalarFormat,
  type GPUGraphVectorFormat
} from './gpu-graph-value';

import {
  bindOperation,
  type GPUGraphOperationDefinition,
  type GPUGraphOperation,
  type GPUGraphOperationBindings,
  type GPUGraphPortOperation,
  type GPUGraphConfiguredOperation
} from './gpu-operation-definition';

type ConfiguredArguments = [definition: GPUGraphConfiguredOperation, ...configuration: never[]];
type AddArguments =
  | [GPUGraphOperationLike]
  | [GPUGraphPortOperation, Readonly<Record<string, string>>]
  | ConfiguredArguments;

function isConfiguredOperation(args: AddArguments): args is ConfiguredArguments {
  const [definition] = args;
  return (
    typeof definition === 'object' &&
    definition !== null &&
    'type' in definition &&
    'bind' in definition &&
    typeof definition.bind === 'function' &&
    (args.length > 1 || (!('id' in definition) && !('getCommandNodes' in definition)))
  );
}

/** Backend-independent semantic GPU program. */
export class GPUGraph {
  readonly id: string;
  private readonly programOperations: GPUGraphStep[] = [];
  private readonly programScalars = new Map<string, GPUGraphScalar>();
  private readonly programVectors = new Map<string, GPUGraphVector>();
  private readonly programTextures = new Map<string, GPUGraphTexture>();
  /** Explicit named storage and subresource declarations for compiler authors. */
  readonly compiler = new GPUGraphCompilerDeclarations(
    this.programScalars,
    this.programVectors,
    this.programTextures,
    id => this.assertValueId(id)
  );
  constructor(props: {id?: string} = {}) {
    this.id = props.id ?? 'gpu-program';
  }
  /** @deprecated Use `graph.compiler.vector(...)`. Kept for Deck alpha.3 on the 10.0 patch line. */
  vector<T extends GPUGraphVectorFormat>(
    id: string,
    format: T,
    lengthOrProps?:
      | number
      | {length?: number; external?: boolean; chunkLengths?: readonly number[]},
    props?: {external?: boolean; chunkLengths?: readonly number[]}
  ): GPUGraphVector<T> {
    return this.compiler.vector(id, format, lengthOrProps, props);
  }
  /** Add a bound step, bind a port definition, or configure a reusable operation. */
  add<Operation extends GPUGraphOperationLike | GPUGraphOperationDefinition>(
    operation: Operation,
    ...configuration: Operation extends GPUGraphConfiguredOperation
      ? Parameters<NoInfer<Operation>['bind']>
      : Operation extends GPUGraphPortOperation
        ? [bindings: GPUGraphOperationBindings<Operation>]
        : []
  ): this;
  add(...args: AddArguments): this {
    if (isConfiguredOperation(args)) {
      const [definition, ...configuration] = args;
      this.programOperations.push(definition.bind(...configuration));
      return this;
    }
    if (args.length === 2) {
      const [definition, bindings] = args;
      this.programOperations.push(
        bindOperation(definition, bindings, `${definition.type}-${this.programOperations.length}`)
      );
      return this;
    }
    const [operation] = args;
    this.assertOperationLike(operation);
    this.addOperationLike(operation);
    return this;
  }
  /**
   * Declare a read-only input supplied by name at execution.
   * @group Application declarations
   */
  addInput<T extends GPUGraphScalarFormat>(
    id: string,
    descriptor: GPUGraphScalarDescriptor<T>
  ): GPUGraphScalar<T>;
  /**
   * Declare a read-only input supplied by name at execution.
   * @group Application declarations
   */
  addInput<T extends GPUGraphVectorFormat>(
    id: string,
    descriptor: GPUGraphVectorDescriptor<T>
  ): GPUGraphVector<T>;
  /**
   * Declare a read-only input supplied by name at execution.
   * @group Application declarations
   */
  addInput<Format extends TextureFormat>(
    id: string,
    descriptor: GPUGraphTextureDescriptor<Format>
  ): GPUGraphTexture<Format>;
  addInput(
    id: string,
    descriptor: GPUGraphValueDescriptor
  ): GPUGraphScalar | GPUGraphVector | GPUGraphTexture {
    return this.addDeclaration(id, descriptor, 'input');
  }
  /**
   * Declare mutable vector storage initialized by the caller and bound at execution.
   * @group Application declarations
   */
  addState<T extends GPUGraphVectorFormat>(
    id: string,
    descriptor: GPUGraphVectorDescriptor<T>
  ): GPUGraphVector<T> {
    if (descriptor.type !== 'vector') throw new Error('Graph state requires vector storage');
    return this.addDeclaration(id, descriptor, 'state') as GPUGraphVector<T>;
  }
  /** @internal */
  addDeclaration(
    id: string,
    descriptor: GPUGraphValueDescriptor,
    role?: GPUGraphValueRole
  ): GPUGraphScalar | GPUGraphVector | GPUGraphTexture {
    this.assertValueId(id);
    if (descriptor.type === 'texture') {
      const texture = new GPUGraphTexture({
        id,
        ...descriptor,
        usage: 0,
        role,
        descriptor,
        external: role === 'input',
        ...('width' in (descriptor.extent ?? {}) ? descriptor.extent : {})
      });
      this.programTextures.set(id, texture);
      return texture;
    }
    if (descriptor.type === 'scalar') {
      const scalar = new GPUGraphScalar(id, descriptor.format, role);
      this.programScalars.set(id, scalar);
      return scalar;
    }
    const vector = new GPUGraphVector({
      id,
      ...descriptor,
      role,
      external: role === 'input' || role === 'state'
    });
    this.programVectors.set(id, vector);
    return vector;
  }
  compile<
    Outputs extends GPUGraphOutputs = GPUGraphOutputs,
    const Selection extends OutputSelection = readonly string[] | undefined,
    const Locations extends Readonly<Record<string, 'cpu' | 'gpu'>> = {}
  >(
    device: Device,
    options?: GPUGraphCompileOptions<Selection, Locations>
  ): CompiledGPUGraph<SelectedOutputs<Outputs, Selection, Locations>>;
  compile(device: Device, options: GPUGraphCompileOptions = {}): CompiledGPUGraph<GPUGraphOutputs> {
    return new CompiledGPUGraph<GPUGraphOutputs>(device, this, options);
  }
  /** @internal */
  constrainResult(vector: GPUGraphVector, descriptor: GPUGraphVectorDescriptor): GPUGraphVector {
    if (
      vector.length !== undefined &&
      descriptor.length !== undefined &&
      vector.length !== descriptor.length
    )
      throw new Error(`Incompatible result length ${vector.id}`);
    if (
      vector.chunkLengths &&
      descriptor.chunkLengths &&
      (vector.chunkLengths.length !== descriptor.chunkLengths.length ||
        vector.chunkLengths.some((length, index) => length !== descriptor.chunkLengths![index]))
    )
      throw new Error(`Incompatible result chunks ${vector.id}`);
    const constrained = new GPUGraphVector({
      ...vector,
      length: vector.length ?? descriptor.length,
      chunkLengths: vector.chunkLengths ?? descriptor.chunkLengths
    });
    this.programVectors.set(vector.id, constrained);
    return constrained;
  }
  /** @internal */
  clone(): GPUGraph {
    const program = new GPUGraph({id: this.id});
    for (const [name, value] of this.programScalars) program.programScalars.set(name, value);
    for (const [name, value] of this.programVectors) program.programVectors.set(name, value);
    for (const [name, value] of this.programTextures) program.programTextures.set(name, value);
    program.programOperations.push(...this.programOperations);
    return program;
  }
  get textures(): readonly GPUGraphTexture[] {
    return Object.freeze([...this.programTextures.values()]);
  }
  get scalars(): readonly GPUGraphScalar[] {
    return Object.freeze([...this.programScalars.values()]);
  }
  get vectors(): readonly GPUGraphVector[] {
    return Object.freeze([...this.programVectors.values()]);
  }
  get operations(): readonly GPUGraphStep[] {
    return Object.freeze([...this.programOperations]);
  }
  get operationTree(): readonly GPUGraphOperationTree[] {
    return Object.freeze(this.programOperations.map(getGPUOperationTree));
  }
  private assertValueId(id: string): void {
    if (this.programScalars.has(id) || this.programVectors.has(id) || this.programTextures.has(id))
      throw new Error(`${this.id} value "${id}" already exists`);
  }
  private addOperationLike(operation: GPUGraphOperationLike): void {
    if (Array.isArray(operation)) {
      for (const child of operation) this.addOperationLike(child);
      return;
    }
    this.programOperations.push(operation as GPUGraphStep);
  }
  private assertOperationLike(operation: GPUGraphOperationLike): void {
    if (Array.isArray(operation)) {
      for (const child of operation) this.assertOperationLike(child);
      return;
    }
    if (!operation || typeof operation !== 'object')
      throw new Error(`${this.id} accepts GPU operations only`);
  }
}
/** Optional diagnostics for a named group of bound steps. */
export type GPUGraphCompositeProps = {id?: string; metadata?: GPUGraphOperationMetadata};

export const composite = {
  type: 'composite',
  bind<Operation extends GPUGraphStep>(
    operations: readonly Operation[],
    props: GPUGraphCompositeProps = {}
  ): GPUCompositeOperation<Operation> {
    return new GPUCompositeOperation({...props, operations});
  }
} as const satisfies GPUGraphOperation;

/** Author explicit resource declarations for a graph compiler. */
class GPUGraphCompilerDeclarations {
  constructor(
    private readonly programScalars: Map<string, GPUGraphScalar>,
    private readonly programVectors: Map<string, GPUGraphVector>,
    private readonly programTextures: Map<string, GPUGraphTexture>,
    private readonly assertValueId: (id: string) => void
  ) {}
  /**
   * Declare a named scalar for an explicitly authored compiler program.
   * @group Compiler declarations
   */
  scalar<T extends GPUGraphScalarFormat>(id: string, format: T): GPUGraphScalar<T> {
    this.assertValueId(id);
    const scalar = new GPUGraphScalar(id, format);
    this.programScalars.set(id, scalar);
    return scalar;
  }
  /**
   * Declare a named vector with compiler storage and partition constraints.
   * @group Compiler declarations
   */
  vector<T extends GPUGraphVectorFormat>(
    id: string,
    format: T,
    lengthOrProps?:
      | number
      | {length?: number; external?: boolean; chunkLengths?: readonly number[]},
    props: {external?: boolean; chunkLengths?: readonly number[]} = {}
  ): GPUGraphVector<T> {
    this.assertValueId(id);
    const declaration =
      typeof lengthOrProps === 'number'
        ? {length: lengthOrProps, ...props}
        : (lengthOrProps ?? props);
    const vector = new GPUGraphVector({id, format, ...declaration});
    this.programVectors.set(id, vector);
    return vector;
  }
  /**
   * Declare a named texture with an explicit compiler resource description.
   * @group Compiler declarations
   */
  texture<Format extends TextureFormat>(
    id: string,
    props: GPUGraphTextureProps<Format>
  ): GPUGraphTexture<Format> {
    this.assertValueId(id);
    const texture = new GPUGraphTexture({...props, id});
    this.programTextures.set(id, texture);
    return texture;
  }
  /**
   * Select a subresource of a texture declared on this compiler program.
   * @group Compiler declarations
   */
  textureView<Format extends TextureFormat>(
    texture: GPUGraphTexture<Format>,
    props: GPUGraphTextureViewProps = {}
  ): GPUGraphTextureViewRef<Format> {
    if (this.programTextures.get(texture.id) !== texture) {
      throw new Error(`Undeclared program texture "${texture.id}"`);
    }
    return new GPUGraphTextureViewRef(texture, props);
  }
}
