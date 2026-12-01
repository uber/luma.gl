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
import type {GPUGraphOperationLike, GPUGraphStep} from './gpu-operation';
import {
  bindOperation,
  type GPUGraphOperationDefinition,
  type GPUGraphOperationBindings,
  type GPUGraphPortOperation,
  type GPUGraphConfiguredOperation
} from './gpu-operation-definition';

/** Options for a GPU conditional scope. */
export type GPUGraphIfOptions = Omit<GPUIfProps, 'predicate' | 'body'>;

/** Options for a bounded GPU loop scope. */
export type GPUGraphLoopOptions = Omit<GPULoopProps, 'body'>;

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

/**
 * An ordered list of semantic GPU Graph steps. If and loop bodies capture a child scope
 * while continuing to use the named resources in the enclosing graph.
 */
export class GPUGraphScope {
  private readonly programOperations: GPUGraphStep[] = [];
  private sealed = false;

  /** @internal Scopes are supplied by the graph when authoring a control-flow body. */
  constructor(
    /** Scope identifier used for diagnostics and generated step IDs. */
    readonly id: string,
    private readonly prefix = ''
  ) {}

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
    this.assertWritable();
    if (isConfiguredOperation(args)) {
      const [definition, ...configuration] = args;
      this.programOperations.push(definition.bind(...configuration));
      return this;
    }
    if (args.length === 2) {
      const [definition, bindings] = args;
      this.programOperations.push(
        bindOperation(definition, bindings, this.getStepId(definition.type))
      );
      return this;
    }
    const [operation] = args;
    this.assertOperationLike(operation);
    this.addOperationLike(operation);
    return this;
  }

  /** Add a GPU-conditional body and continue authoring the enclosing scope. */
  if(
    predicate: GPUGraphPredicate,
    body: (scope: GPUGraphScope) => GPUGraphScope,
    options: GPUGraphIfOptions = {}
  ): this {
    this.assertWritable();
    const id = options.id ?? this.getStepId('if');
    const operations = this.captureBody(id, body);
    return this.add(new GPUConditionalOperation({...options, id, predicate, body: operations}));
  }

  /** Add a bounded loop and continue authoring the enclosing scope. */
  loop(options: GPUGraphLoopOptions, body: (scope: GPUGraphScope) => GPUGraphScope): this {
    this.assertWritable();
    const id = options.id ?? this.getStepId('loop');
    const operations = this.captureBody(id, body);
    return this.add(new GPULoopOperation({...options, id, body: operations}));
  }

  /** Read-only snapshot of the steps added to this scope, in declaration order. */
  get operations(): readonly GPUGraphStep[] {
    return Object.freeze([...this.programOperations]);
  }

  private captureBody(
    id: string,
    body: (scope: GPUGraphScope) => GPUGraphScope
  ): readonly GPUGraphStep[] {
    const scope = new GPUGraphScope(id, this.getStepId('scope') + '-');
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
