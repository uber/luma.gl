// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  lowerCopyCommand,
  lowerDispatchCommand,
  type GPUCopyRowsNode,
  type GPUCopyTextureNode,
  type GPUDispatchNode
} from './gpu-declarative-command';
import {lowerFullscreenDraw, type GPUFullscreenDrawNode} from './gpu-fullscreen-command';
import type {GPUCommandGraph} from './gpu-command-graph';
import type {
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

/** An execution input that the command graph expands depth-first until it reaches concrete commands. */
export type GPUGraphNode<Parameters = void> =
  | GPUCommandNode<Parameters>
  | GPUCopyRowsNode<Parameters>
  | GPUCopyTextureNode<Parameters>
  | GPUDispatchNode<Parameters>
  | GPUFullscreenDrawNode<Parameters>
  | {getCommandNodes(graph: GPUCommandGraph<Parameters>): readonly GPUGraphNode<Parameters>[]}
  | {getNodes(): readonly GPUGraphNode<Parameters>[]}
  | readonly GPUGraphNode<Parameters>[];

/** Adds one already-constructed execution node to a command graph. */
export function addGPUCommandNode<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  node:
    | GPUCommandNode<Parameters>
    | GPUCopyRowsNode<Parameters>
    | GPUCopyTextureNode<Parameters>
    | GPUDispatchNode<Parameters>
    | GPUFullscreenDrawNode<Parameters>
): void {
  if (!('compile' in node)) {
    if (node.type === 'compute') graph.addComputePass(lowerDispatchCommand(node));
    else if (node.type === 'render') graph.addRenderPass(lowerFullscreenDraw(node));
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
