// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  GPUConditionalOperation,
  GPULoopOperation,
  type GPUGraphPredicate,
  type GPUIfProps,
  type GPULoopProps
} from './gpu-control-flow-operation';
import {
  GPUCompositeOperation,
  type GPUGraphOperationMetadata,
  type GPUGraphStep
} from './gpu-operation';
import {
  createPortOperation,
  gpuGraphOperationConfiguration,
  type GPUGraphOperationArguments,
  type GPUGraphOperationDefinition,
  type GPUGraphOperationBindings,
  type GPUGraphPortOperation,
  type GPUGraphConfiguredOperation
} from './gpu-operation-definition';

/** Options for a GPU conditional scope. */
export type GPUGraphIfOptions = Omit<GPUIfProps, 'predicate' | 'body'>;

/** Options for a bounded GPU loop scope. */
export type GPUGraphLoopOptions = Omit<GPULoopProps, 'body'>;

/** Options for a detached scope that can be added to its graph or used as a body. */
export type GPUGraphScopeOptions = {
  /** Diagnostic name for the captured group. Omit it to generate a scoped identifier. */
  id?: string;
  /** Descriptive information attached when the scope is added as a group. */
  metadata?: GPUGraphOperationMetadata;
};

type ScopeBody = GPUGraphScope | ((scope: GPUGraphScope) => GPUGraphScope);
type ScopeInput = GPUGraphStep | GPUGraphScope | readonly ScopeInput[];

type ConfiguredArguments = [definition: GPUGraphConfiguredOperation, ...configuration: never[]];
type AddArguments =
  | [ScopeInput]
  | [GPUGraphPortOperation, Readonly<Record<string, string>>]
  | ConfiguredArguments;

function isConfiguredOperation(args: AddArguments): args is ConfiguredArguments {
  const [definition] = args;
  return (
    typeof definition === 'object' &&
    definition !== null &&
    'type' in definition &&
    gpuGraphOperationConfiguration in definition &&
    typeof definition[gpuGraphOperationConfiguration] === 'function' &&
    (args.length > 1 || (!('id' in definition) && !('getCommandNodes' in definition)))
  );
}

/**
 * An ordered list of semantic GPU Graph steps. If and loop bodies capture a child scope
 * while continuing to use the named resources in the enclosing graph.
 */
export class GPUGraphScope {
  private readonly programOperations: GPUGraphStep[] = [];
  private nextScopeIndex = 0;
  private sealed = false;

  /** @internal Use `graph.createScope()` or the scope supplied to a control-flow body. */
  constructor(
    /** Scope identifier used for diagnostics and generated step IDs. */
    readonly id: string,
    private readonly prefix = '',
    private readonly root?: GPUGraphScope,
    private readonly metadata?: GPUGraphOperationMetadata
  ) {}

  /**
   * Creates a detached child scope in the same graph. Adding it or passing it to control flow
   * captures the current steps. The detached scope can continue to be authored after capture.
   */
  createScope({id, metadata}: GPUGraphScopeOptions = {}): GPUGraphScope {
    this.assertWritable();
    const scopeId = `${this.prefix}scope-${this.nextScopeIndex++}`;
    return new GPUGraphScope(id ?? scopeId, `${scopeId}-`, this.root ?? this, metadata);
  }

  /** Add a configured operation, port binding, or a snapshot of a detached scope. */
  add<Operation extends ScopeInput | GPUGraphOperationDefinition>(
    operation: Operation,
    ...configuration: Operation extends GPUGraphConfiguredOperation
      ? GPUGraphOperationArguments<NoInfer<Operation>>
      : Operation extends GPUGraphPortOperation
        ? [bindings: GPUGraphOperationBindings<Operation>]
        : []
  ): this;
  add(...args: AddArguments): this {
    this.assertWritable();
    if (isConfiguredOperation(args)) {
      const [definition, ...configuration] = args;
      this.programOperations.push(definition[gpuGraphOperationConfiguration](...configuration));
      return this;
    }
    if (args.length === 2) {
      const [definition, bindings] = args;
      this.programOperations.push(
        createPortOperation(definition, bindings, this.getStepId(definition.type))
      );
      return this;
    }
    const [operation] = args;
    this.assertOperationLike(operation);
    this.addOperationLike(operation);
    return this;
  }

  /** Add a GPU-conditional body and continue authoring the enclosing scope. */
  if(predicate: GPUGraphPredicate, body: ScopeBody, options: GPUGraphIfOptions = {}): this {
    this.assertWritable();
    const id = options.id ?? this.getStepId('if');
    const operations = this.captureBody(id, body);
    return this.add(new GPUConditionalOperation({...options, id, predicate, body: operations}));
  }

  /** Add a bounded loop and continue authoring the enclosing scope. */
  loop(options: GPUGraphLoopOptions, body: ScopeBody): this {
    this.assertWritable();
    const id = options.id ?? this.getStepId('loop');
    const operations = this.captureBody(id, body);
    return this.add(new GPULoopOperation({...options, id, body: operations}));
  }

  /** Read-only snapshot of the steps added to this scope, in declaration order. */
  get operations(): readonly GPUGraphStep[] {
    return Object.freeze([...this.programOperations]);
  }

  private captureBody(id: string, body: ScopeBody): readonly GPUGraphStep[] {
    if (body instanceof GPUGraphScope) {
      this.assertScope(body);
      return body.operations;
    }
    const scope = this.createScope({id});
    try {
      if (body(scope) !== scope) {
        throw new Error(`${id} body must return the scope it receives`);
      }
      return scope.operations;
    } finally {
      scope.sealed = true;
    }
  }

  private getStepId(type: string): string {
    return `${this.prefix}${type}-${this.programOperations.length}`;
  }

  private assertWritable(): void {
    if (this.sealed) throw new Error(`${this.id} scope is already captured`);
  }

  private assertScope(scope: GPUGraphScope): void {
    if (scope === this || scope.root !== (this.root ?? this))
      throw new Error(`${this.id} requires a detached scope from the same graph`);
  }

  private addOperationLike(operation: ScopeInput): void {
    if (Array.isArray(operation)) {
      for (const child of operation) this.addOperationLike(child);
      return;
    }
    if (operation instanceof GPUGraphScope) {
      this.programOperations.push(
        new GPUCompositeOperation({
          id: operation.id,
          operations: operation.operations,
          metadata: operation.metadata
        })
      );
      return;
    }
    this.programOperations.push(operation as GPUGraphStep);
  }
  private assertOperationLike(operation: ScopeInput): void {
    if (Array.isArray(operation)) {
      for (const child of operation) this.assertOperationLike(child);
      return;
    }
    if (operation instanceof GPUGraphScope) this.assertScope(operation);
    if (!operation || typeof operation !== 'object')
      throw new Error(`${this.id} accepts GPU operations only`);
  }
}
