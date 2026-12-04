// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import {DynamicBuffer} from '../api/dynamic-resources/index';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import type {GPUSphereWorld} from './gpu-sphere-world';

/** A caller-owned solver and the names of its two packed float32x4 state vectors. */
export type GPUStepSphereWorldProps = {
  world: GPUSphereWorld;
  positions: string;
  velocities: string;
};

/** Record the world's configured timestep and publish its solved positions and velocities in place. */
export const gpuStepSphereWorld = {
  type: 'step-sphere-world',
  [gpuGraphOperationConfiguration]({world, positions, velocities}: GPUStepSphereWorldProps) {
    assert(positions !== velocities);
    return gpuCommand[gpuGraphOperationConfiguration]({
      id: world.id + '-step',
      ports: {positions, velocities},
      contract: {
        values: [
          {value: positions, access: 'read-write'},
          {value: velocities, access: 'read-write'}
        ]
      },
      createNodes: ({resolveVector}) => {
        for (const port of ['positions', 'velocities'] as const) {
          const vector = resolveVector(port);
          const view = vector.data[0];
          const buffer = view?.buffer.defaultBuffer;
          // World controls and the graph must address the same packed state, starting at row zero.
          assert(
            vector.data.length === 1 &&
              view.format === 'float32x4' &&
              view.length === world.count &&
              view.byteOffset === 0 &&
              view.byteStride === 16 &&
              view.rowByteLength === 16 &&
              (buffer instanceof DynamicBuffer ? buffer.buffer : buffer) === world[port],
            port
          );
        }
        return world;
      }
    });
  }
} as const satisfies GPUGraphOperation;
