// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUCommandGraph} from '../gpu-core/gpu-command-graph';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import type {GPUArticulationWorldContact} from './articulation-world-contacts';
import {
  GPURigidBodyWorld,
  type GPURigidBodyWorldGraphViews,
  type GPURigidBodyWorldProps
} from './gpu-rigid-body-world';

/** Create a world for one graph or attach a caller-owned world to its first graph. */
export type GPUStepRigidBodyWorldProps = {
  id: string;
  /** Optional caller-owned articulation coupled to the rigid-body solve. */
  articulation?: GPUArticulationWorldContact;
} & ((GPURigidBodyWorldProps & {world?: never}) | {world: GPURigidBodyWorld});

/** Solved state views for downstream commands in the same graph. */
export type GPUStepRigidBodyWorldResult = GPURigidBodyWorldGraphViews & {
  /** Borrowed world for controls and diagnostics between encodings. */
  readonly world: GPURigidBodyWorld;
};

/** Add a fixed rigid-body step and publish its solved state for downstream commands. */
export const gpuStepRigidBodyWorld = {
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUStepRigidBodyWorldProps
  ): GPUCommandGraphContribution<GPUStepRigidBodyWorldResult> {
    if (props.world) {
      const {world, articulation} = props;
      return {result: {world, ...world.addToGraph(graph, articulation)}, destroy() {}};
    }
    const {articulation, ...configuration} = props;
    const world = new GPURigidBodyWorld(configuration);
    try {
      const views = world.addToGraph(graph, articulation);
      return {result: {world, ...views}, destroy: () => world.destroy()};
    } catch (error) {
      world.destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUStepRigidBodyWorldProps>;
