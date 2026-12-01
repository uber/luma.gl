// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {
  addGPUCommandNode,
  addGPUCommandNodes,
  type GPUCommandGraphNodeProducer
} from '../../src/gpu-core/gpu-command-node';
import type {GPUGraphDispatchNode} from '../../src/gpu-core/gpu-declarative-command';

/** Exercise normal command lowering while recording the passes on a fixture's virtual device. */
export function recordRasterCommand(
  this: GPUCommandGraph,
  command: GPUGraphDispatchNode | GPUCommandGraphNodeProducer
): void {
  if ('getCommandNodes' in command) addGPUCommandNodes(this, command.getCommandNodes(this));
  else addGPUCommandNode(this, command);
}
