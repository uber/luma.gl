// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core';
import type {GPUCommandGraph} from './gpu-command-graph';
import type {
  GraphDataView,
  GPUCommandGraphComputeNode,
  GPUCommandGraphCopyNode,
  GPUCommandGraphNode,
  GPUCommandGraphNodeType,
  GPUCommandGraphRenderNode
} from './gpu-command-graph-types';

/** Execution-layer node scheduled by a GPUCommandGraph. Never a semantic GPUGraphOperationInstance. */
export type GPUCommandNode<Parameters = void> = GPUCommandGraphNode<Parameters>;
export type GPUComputeCommandNode<Parameters = void> = GPUCommandGraphComputeNode<Parameters>;
export type GPURenderCommandNode<Parameters = void> = GPUCommandGraphRenderNode<Parameters>;
export type GPUCopyCommandNode<Parameters = void> = GPUCommandGraphCopyNode<Parameters>;
export type GPUCommandNodeType = GPUCommandGraphNodeType;

/** Execution primitive that constructs concrete command nodes without mutating a graph. */
export interface GPUCommandNodeProducer<Parameters = void> {
  getCommandNodes(graph: GPUCommandGraph<Parameters>): readonly GPUCommandNode<Parameters>[];
}

/** Symbol implemented by a library to contribute configured work through command graph add(). */
export const gpuCommandGraphContribution = Symbol.for('@luma.gl/graph/command-graph-contribution');

/** A result and the resources whose ownership transfers to the command graph. */
export type GPUCommandGraphContribution<Result extends object = object> = {
  readonly result: Result;
  destroy?(): void;
};

/** Adds configured work and transfers its resources to the enclosing command graph. */
export interface GPUCommandGraphContributor<Parameters, Options extends {id: string}> {
  [gpuCommandGraphContribution](
    graph: GPUCommandGraph<Parameters>,
    options: Options
  ): GPUCommandGraphContribution;
}

/** Copy equally sized rows between two fixed-width graph views. */
export type GPUCopyRowsNode<Parameters = void> = Pick<
  GPUCopyCommandNode<Parameters>,
  'type' | 'id' | 'description' | 'condition' | 'dependsOn' | 'publication' | 'requiresFrame'
> & {
  readonly command: {
    readonly op: 'copyRows';
    readonly source: GraphDataView;
    readonly destination: GraphDataView;
  };
};

/** Normalize row copies before scheduling so resource hazards and execution use the same views. */
function lowerCopyRows<Parameters>({
  command: {source, destination},
  ...node
}: GPUCopyRowsNode<Parameters>): GPUCopyCommandNode<Parameters> {
  const {length, rowByteLength} = source;
  // Both views must describe the same number and format of fixed-width rows.
  assert(
    source.format === destination.format &&
      length === destination.length &&
      rowByteLength === destination.rowByteLength
  );
  const packed = source.byteStride === rowByteLength && destination.byteStride === rowByteLength;
  const byteLength = length * rowByteLength;
  const commandCount = byteLength === 0 ? 0 : packed ? 1 : length;
  const size = packed ? byteLength : rowByteLength;
  if (commandCount) {
    // WebGPU buffer copies require distinct buffers and four-byte-aligned sizes and offsets.
    assert(
      source.buffer !== destination.buffer &&
        size % 4 === 0 &&
        source.byteOffset % 4 === 0 &&
        destination.byteOffset % 4 === 0
    );
    assert(commandCount === 1 || (source.byteStride % 4 === 0 && destination.byteStride % 4 === 0));
  }
  return {
    ...node,
    resources: [
      {buffer: source, usage: 'copy-source'},
      {buffer: destination, usage: 'copy-destination'}
    ],
    workload: {
      operation: 'copyRows',
      commandCount,
      readByteLength: byteLength,
      writeByteLength: byteLength
    },
    compile: () => ({
      encode: ({commandEncoder, getBuffer}) => {
        if (!commandCount) return;
        const sourceBuffer = getBuffer(source);
        const destinationBuffer = getBuffer(destination);
        for (let index = 0; index < commandCount; index++) {
          commandEncoder.copyBufferToBuffer({
            sourceBuffer,
            sourceOffset: source.byteOffset + index * source.byteStride,
            destinationBuffer,
            destinationOffset: destination.byteOffset + index * destination.byteStride,
            size
          });
        }
      }
    })
  };
}

/** An execution input that the command graph expands depth-first until it reaches concrete commands. */
export type GPUGraphNode<Parameters = void> =
  | GPUCommandNode<Parameters>
  | GPUCopyRowsNode<Parameters>
  | {getCommandNodes(graph: GPUCommandGraph<Parameters>): readonly GPUGraphNode<Parameters>[]}
  | {getNodes(): readonly GPUGraphNode<Parameters>[]}
  | readonly GPUGraphNode<Parameters>[];

/** Adds one already-constructed execution node to a command graph. */
export function addGPUCommandNode<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  node: GPUCommandNode<Parameters> | GPUCopyRowsNode<Parameters>
): void {
  if (!('compile' in node)) {
    graph.addCopyPass(lowerCopyRows(node));
    return;
  }
  switch (node.type) {
    case 'compute': {
      const {type: _type, ...value} = node;
      graph.addComputePass(value);
      return;
    }
    case 'render': {
      const {type: _type, ...value} = node;
      graph.addRenderPass(value);
      return;
    }
    case 'copy': {
      const {type: _type, ...value} = node;
      graph.addCopyPass(value);
      return;
    }
  }
}

export function addGPUCommandNodes<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  nodes: readonly GPUCommandNode<Parameters>[]
): void {
  for (const node of nodes) addGPUCommandNode(graph, node);
}

export function createGPUComputeCommandNode<Parameters = void>(
  node: Omit<GPUComputeCommandNode<Parameters>, 'type'>
): GPUComputeCommandNode<Parameters> {
  return {...node, type: 'compute'};
}
export function createGPURenderCommandNode<Parameters = void>(
  node: Omit<GPURenderCommandNode<Parameters>, 'type'>
): GPURenderCommandNode<Parameters> {
  return {...node, type: 'render'};
}
export function createGPUCopyCommandNode<Parameters = void>(
  node: Omit<GPUCopyCommandNode<Parameters>, 'type'>
): GPUCopyCommandNode<Parameters> {
  return {...node, type: 'copy'};
}
