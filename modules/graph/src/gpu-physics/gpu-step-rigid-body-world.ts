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

/** World configuration for one reusable step owned by a command graph. */
export type GPUStepRigidBodyWorldProps = GPURigidBodyWorldProps & {
  id: string;
  /** Optional caller-owned articulation coupled to the rigid-body solve. */
  articulation?: GPUArticulationWorldContact;
};

/** Graph-owned step state, borrowed by later commands and application controls. */
export type GPUStepRigidBodyWorldResult = GPURigidBodyWorldGraphViews & {
  /** Borrowed world for controls and diagnostics between encodings. */
  readonly world: GPURigidBodyWorld;
};

/** Add a fixed rigid-body step and publish its solved state for downstream commands. */
export const gpuStepRigidBodyWorld = {
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {articulation, ...props}: GPUStepRigidBodyWorldProps
  ): GPUCommandGraphContribution<GPUStepRigidBodyWorldResult> {
    const world = new GPURigidBodyWorld(props);
    try {
      const views = world.addToGraph(graph, articulation);
      return {result: {world, ...views}, destroy: () => world.destroy()};
    } catch (error) {
      world.destroy();
      throw error;
    }
  }
} as const satisfies GPUCommandGraphContributor<void, GPUStepRigidBodyWorldProps>;
