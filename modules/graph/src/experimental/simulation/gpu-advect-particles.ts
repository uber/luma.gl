// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import {gpuCommand} from '../../gpu-core/gpu-command-operation';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../../gpu-core/gpu-operation-definition';
import {alignGraphVectorViews} from '../../gpu-core/graph-vector-view-utils';
import {validateChunkViews} from '../../gpu-core/gpu-chunk-utils';
import {
  validatePackedView,
  getViewBinding,
  getViewElementOffset
} from '../../gpu-core/graph-data-view-utils';
import {getGPUScalarWGSLLoad} from '../../gpu-core/gpu-scalar';
import {validateFlowParticleDomain, type FlowParticleField} from './flow-particle-field';
import {createScientificFlowKernel, createScientificFlowNode} from './scientific-flow-kernel';

/** Named particle and texture bindings for one Runge–Kutta integration step. */
export type GPUAdvectParticlesProps = {
  particles: string;
  velocityField: string;
  /** Named float32 timestep in seconds. Supply a bounded integration step. */
  deltaTime: string;
  output: string;
  /** A steady Cartesian field defaults to unit-square bounds. */
  bounds?: FlowParticleField['bounds'];
  coordinates?: FlowParticleField['coordinates'];
  periodicLongitude?: boolean;
  layout?: 'collocated' | 'c-grid';
  integrator?: 'rk2' | 'rk4';
  lifetime?: number;
  seed?: number;
  /** Optional uint32 frame input for reproducible respawns across steps. */
  frame?: string;
  /** Same-grid snapshots. elapsedTime is a float32 input in seconds since the first snapshot. */
  interval?: {nextVelocityField: string; elapsedTime: string; duration: number};
};

/** Advance packed particle rows through a steady or time-interpolated scientific velocity field. */
export const gpuAdvectParticles = {
  type: 'advect-particles',
  [gpuGraphOperationConfiguration]({
    particles,
    velocityField,
    deltaTime,
    output,
    bounds = [0, 0, 1, 1],
    coordinates = 'cartesian',
    periodicLongitude = false,
    layout = 'collocated',
    integrator = 'rk4',
    lifetime = 20,
    seed = 1,
    frame,
    interval
  }: GPUAdvectParticlesProps) {
    validateFlowParticleDomain({bounds, coordinates});
    assert(layout !== 'c-grid' || coordinates === 'cartesian');
    const [west, south, east, north] = bounds;
    const domain = [west, south, east - west, north - south].map(Math.fround);
    assert(domain.every(Number.isFinite) && domain[2] > 0 && domain[3] > 0);
    assert(
      Number.isFinite(Math.fround(lifetime)) &&
        Math.fround(lifetime) > 0 &&
        Number.isInteger(seed) &&
        seed >= 0 &&
        seed <= 0xffffffff
    );
    const duration = interval?.duration;
    if (interval)
      assert(Number.isFinite(Math.fround(interval.duration)) && Math.fround(interval.duration) > 0);
    const scalars = {
      deltaTime,
      ...(frame === undefined ? {} : {frame}),
      ...(interval ? {elapsedTime: interval.elapsedTime} : {})
    };
    const textures = {
      velocityField,
      ...(interval ? {nextVelocityField: interval.nextVelocityField} : {})
    };
    const flags =
      (coordinates === 'lnglat' ? 1 : 0) |
      (periodicLongitude ? 2 : 0) |
      (layout === 'c-grid' ? 8 : 0);
    return gpuCommand[gpuGraphOperationConfiguration]({
      id: output + '-advect-particles',
      ports: {particles, output, ...scalars, ...textures},
      contract: {
        values: [
          {value: particles, access: 'read'},
          ...Object.values(scalars).map(value => ({value, access: 'read' as const})),
          ...Object.values(textures).map(value => ({
            value,
            access: 'read' as const,
            textureUsage: 'sampled' as const
          })),
          {value: output, access: 'write', shape: {like: particles}}
        ],
        outputs: ({getValue}) => {
          const source = getValue(particles);
          assert(source.type === 'vector' && source.format === 'float32x4');
          for (const [port, name] of Object.entries(scalars)) {
            const descriptor = getValue(name);
            assert(
              descriptor.type === 'scalar' &&
                descriptor.format === (port === 'frame' ? 'uint32' : 'float32')
            );
          }
          for (const name of Object.values(textures)) {
            const descriptor = getValue(name);
            assert(descriptor.type === 'texture' && descriptor.format === 'rgba32float');
          }
          return {[output]: {type: 'vector', format: 'float32x4'}};
        }
      },
      createNodes: ({graph, resolveVector, resolveScalar, resolveTexture}) => {
        const previous = resolveVector<'float32x4'>('particles');
        const next = resolveVector<'float32x4'>('output');
        validateChunkViews(graph, [previous], [next]);
        const field = resolveTexture('velocityField');
        const following = duration === undefined ? field : resolveTexture('nextVelocityField');
        assert(
          [field, following].every(
            texture =>
              texture.dimension === '2d' &&
              texture.samples === 1 &&
              texture.width >= 2 &&
              texture.height >= 2
          )
        );
        assert(field.width === following.width && field.height === following.height);
        const timeStep = resolveScalar('deltaTime');
        const time = getGPUScalarWGSLLoad(timeStep, 'values');
        const elapsed =
          duration === undefined
            ? '0.0'
            : getGPUScalarWGSLLoad(resolveScalar('elapsedTime'), 'values');
        const frameIndex =
          frame === undefined ? '0u' : getGPUScalarWGSLLoad(resolveScalar('frame'), 'values');
        const fractions =
          duration === undefined
            ? '0.0, 0.0'
            : `${elapsed} / f32(${duration}), (${elapsed} + ${time}) / f32(${duration})`;
        let rowOffset = 0;
        return alignGraphVectorViews(graph, [previous, next]).map(([input, target], index) => {
          validatePackedView(input, ['float32x4'], 'particles');
          validatePackedView(target, ['float32x4'], 'output');
          assert(input.byteOffset % 16 === 0 && target.byteOffset % 16 === 0);
          const workgroups = Math.ceil(input.length / 128);
          assert(workgroups <= graph.device.limits.maxComputeWorkgroupsPerDimension);
          const firstParticle = rowOffset;
          rowOffset += input.length;
          return createScientificFlowNode<void>({
            id: output + '-advect-' + index,
            count: input.length,
            previous: input,
            next: target,
            parameters: timeStep.arena.buffer,
            parameterUsage: 'storage-read',
            field,
            following,
            compile: ({device}) => {
              const kernel = createScientificFlowKernel(device, {
                firstParticle,
                previousOffset: getViewElementOffset(input) / 4,
                nextOffset: getViewElementOffset(target) / 4,
                initialize: `parameters = Parameters(vec4<f32>(${domain.join(', ')}),
                  vec4<f32>(${time}, ${lifetime}, ${integrator === 'rk4' ? 1 : 0}, 0),
                  vec4<u32>(${input.length}u, ${flags}u, ${seed}u, ${frameIndex}),
                  vec4<f32>(${fractions}, 1, 0));`
              });
              return {
                encode: ({computePass, getBuffer, getTexture}) =>
                  kernel.dispatch(computePass, {
                    x: workgroups,
                    bindings: {
                      values: getBuffer(timeStep.arena.buffer),
                      previous: getViewBinding(input, getBuffer),
                      next: getViewBinding(target, getBuffer),
                      velocityField: getTexture(field),
                      nextVelocityField: getTexture(following)
                    }
                  }),
                destroy: () => kernel.destroy()
              };
            }
          });
        });
      }
    });
  }
} as const satisfies GPUGraphOperation;
