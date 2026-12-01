// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  lowerCopyCommand,
  lowerDispatchCommand,
  type GPUGraphCopyRowsNode,
  type GPUGraphCopyTextureNode,
  type GPUGraphDispatchNode,
  type GPUGraphWriteBufferNode
} from './gpu-declarative-command';
import {lowerFullscreenDraw, type GPUGraphFullscreenDrawNode} from './gpu-fullscreen-command';
import type {GPUCommandGraph} from './gpu-command-graph';
import type {
  GPUCommandGraphComputeNode,
  GPUCommandGraphCopyNode,
  GPUCommandGraphNode,
  GPUCommandGraphRenderNode
} from './gpu-command-graph-types';

export type {
  GPUCommandGraphNode,
  GPUCommandGraphNodeType,
  GPUCommandGraphComputeNode,
  GPUCommandGraphRenderNode,
  GPUCommandGraphCopyNode
} from './gpu-command-graph-types';

/** Execution primitive that constructs concrete command nodes without mutating a graph. */
export interface GPUCommandGraphNodeProducer<Parameters = void> {
  getCommandNodes(graph: GPUCommandGraph<Parameters>): readonly GPUCommandGraphNode<Parameters>[];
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

/** An execution input that the command graph expands depth-first until it reaches concrete commands. */
export type GPUCommandGraphEntry<Parameters = void> =
  | GPUCommandGraphNode<Parameters>
  | GPUGraphCopyRowsNode<Parameters>
  | GPUGraphCopyTextureNode<Parameters>
  | GPUGraphDispatchNode<Parameters>
  | GPUGraphWriteBufferNode<Parameters>
  | GPUGraphFullscreenDrawNode<Parameters>
  | {
      getCommandNodes(
        graph: GPUCommandGraph<Parameters>
      ): readonly GPUCommandGraphEntry<Parameters>[];
    }
  | {getNodes(): readonly GPUCommandGraphEntry<Parameters>[]}
  | readonly GPUCommandGraphEntry<Parameters>[];

/** Adds one already-constructed execution node to a command graph. */
export function addGPUCommandNode<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  node:
    | GPUCommandGraphNode<Parameters>
    | GPUGraphCopyRowsNode<Parameters>
    | GPUGraphCopyTextureNode<Parameters>
    | GPUGraphDispatchNode<Parameters>
    | GPUGraphWriteBufferNode<Parameters>
    | GPUGraphFullscreenDrawNode<Parameters>
): void {
  if ('command' in node) {
    if (node.command === 'dispatch' || node.command === 'dispatchIndirect')
      graph.addComputePass(lowerDispatchCommand(node));
    else if (node.command === 'drawFullscreen') graph.addRenderPass(lowerFullscreenDraw(node));
    else graph.addCopyPass(lowerCopyCommand(node));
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

/**
 * Adds concrete nodes in order, using their declared accesses and dependencies to build the
 * execution graph.
 */
export function addGPUCommandNodes<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  nodes: readonly GPUCommandGraphNode<Parameters>[]
): void {
  for (const node of nodes) addGPUCommandNode(graph, node);
}

/** Marks a compiled callback pass as a compute node. */
export function createGPUComputeCommandNode<Parameters = void>(
  node: Omit<GPUCommandGraphComputeNode<Parameters>, 'type'>
): GPUCommandGraphComputeNode<Parameters> {
  return {...node, type: 'compute'};
}
/** Marks a compiled callback pass as a render node. */
export function createGPURenderCommandNode<Parameters = void>(
  node: Omit<GPUCommandGraphRenderNode<Parameters>, 'type'>
): GPUCommandGraphRenderNode<Parameters> {
  return {...node, type: 'render'};
}
/** Marks a compiled callback pass as a copy or encoder-level node. */
export function createGPUCopyCommandNode<Parameters = void>(
  node: Omit<GPUCommandGraphCopyNode<Parameters>, 'type'>
): GPUCommandGraphCopyNode<Parameters> {
  return {...node, type: 'copy'};
}
