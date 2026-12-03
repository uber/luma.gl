// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {type GPUGraphOperation, gpuGraphOperationConfiguration} from './gpu-operation-definition';
import {assert, type TextureFormat} from '@luma.gl/core/api';
import type {
  GPUCommandGraph,
  GPUGraphVectorView,
  GPUGraphTextureHandle,
  GPUGraphTextureView
} from './gpu-command-graph';
import type {GPUGraphVectorFormat} from './gpu-graph-value';
import type {GPUScalar} from './gpu-scalar';
import type {GPUGraphOperationInstance} from './gpu-operation';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationLoweringContext} from './gpu-graph-lowering';
import type {GPUCommandGraphEntry} from './gpu-command-node';

export type GPUCommandContext<Parameters = void> = {
  graph: GPUCommandGraph<Parameters>;
  resolveScalar<T extends 'float32' | 'uint32' | 'sint32'>(port: string): GPUScalar<T>;
  resolveVector<T extends GPUGraphVectorFormat>(port: string): GPUGraphVectorView<T>;
  resolveTexture<Format extends TextureFormat>(port: string): GPUGraphTextureHandle<Format>;
  resolveTextureView<Format extends TextureFormat>(port: string): GPUGraphTextureView<Format>;
};

export type GPUCommandProps<Parameters = void> = {
  id: string;
  /** Port names map to logical graph value names declared by the contract. */
  ports: Readonly<Record<string, string>>;
  contract: GPUGraphOperationContract;
  /** Called for each lowering with this execution's resolved resources. */
  createNodes(context: GPUCommandContext<Parameters>): GPUCommandGraphEntry<Parameters>;
};

/** Adapts command-node producers to the logical value contracts of GPUGraph. */
export class GPUCommandOperation<Parameters = void> implements GPUGraphOperationInstance {
  readonly type = 'command-operation';
  readonly id: string;
  readonly ports: Readonly<Record<string, string>>;
  readonly contract: GPUGraphOperationContract;
  readonly createNodes: GPUCommandProps<Parameters>['createNodes'];

  /** @deprecated Use `graph.add(gpuCommand, props)`. */
  constructor(props: GPUCommandProps<Parameters>) {
    this.id = props.id;
    this.ports = Object.freeze({...props.ports});
    this.contract = props.contract;
    this.createNodes = props.createNodes;
    const values = new Set(
      props.contract.values.map(use => (typeof use.value === 'string' ? use.value : use.value.id))
    );
    // Every named port must participate in planning and lifetime tracking.
    for (const value of Object.values(this.ports)) assert(values.has(value));
  }

  /** @internal Called by the compiler with logical names resolved through this operation's ports. */
  lower(context: GPUGraphOperationLoweringContext<Parameters>): void {
    const getValue = (port: string): string => {
      // Prototype names are valid only when explicitly declared as ports.
      assert(Object.hasOwn(this.ports, port));
      return this.ports[port];
    };
    context.graph.add(
      this.createNodes({
        graph: context.graph,
        resolveScalar: port => context.resolveScalar(getValue(port)),
        resolveVector: port => context.resolveVector(getValue(port)),
        resolveTexture: port => context.resolveTexture(getValue(port)),
        resolveTextureView: port => context.resolveTextureView(getValue(port))
      })
    );
  }
}

/** Describe work lowered to command nodes for each invocation. */
export const gpuCommand = {
  /** Semantic discriminator for this operation in planning and diagnostics. */
  type: 'command-operation',
  /**
   * Creates a reusable semantic step that invokes the supplied command lowering with resolved
   * graph resources.
   */
  [gpuGraphOperationConfiguration]<Parameters = void>(
    props: GPUCommandProps<Parameters>
  ): GPUCommandOperation<Parameters> {
    return new GPUCommandOperation<Parameters>(props);
  }
} as const satisfies GPUGraphOperation;
