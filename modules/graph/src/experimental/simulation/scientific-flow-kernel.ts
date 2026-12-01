// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  createGPUComputeCommandNode,
  type GPUCommandGraphComputeNode
} from '../../gpu-core/gpu-command-node';
import {setGPUComputeDispatchWorkgroups} from '../../gpu-core/gpu-command-dispatch-metadata';
import type {
  GPUGraphBufferHandle,
  GPUGraphDataView,
  GPUGraphTextureHandle
} from '../../gpu-core/gpu-command-graph';
import type {Device} from '@luma.gl/core/api';
import {Kernel} from '../../execution/compute/kernel';
import {SCIENTIFIC_FLOW_SAMPLING} from './scientific-flow-sampling-shaders';

/** Build the same RK kernel for controller uniforms or named graph scalar inputs. @internal */
export function createScientificFlowKernel(
  device: Device,
  graph?: {
    initialize: string;
    previousOffset: number;
    nextOffset: number;
    firstParticle: number;
  }
) {
  const source = /* wgsl */ `
struct Parameters {
  domain: vec4<f32>,
  simulation: vec4<f32>,
  counters: vec4<u32>,
  temporal: vec4<f32>
};
${graph ? '@group(0) @binding(0) var<storage, read> values: array<u32>; var<private> parameters: Parameters;' : '@group(0) @binding(0) var<uniform> parameters: Parameters;'}
@group(0) @binding(1) var<storage, read> previous: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> next: array<vec4<f32>>;
@group(0) @binding(3) var velocityField: texture_2d<f32>;
@group(0) @binding(4) var nextVelocityField: texture_2d<f32>;

${SCIENTIFIC_FLOW_SAMPLING}
fn hash(x: u32) -> f32 {
  var value = x;
  value = (value ^ (value >> 16u)) * 2246822519u;
  value = (value ^ (value >> 13u)) * 3266489917u;
  return f32((value ^ (value >> 16u)) >> 8u) / 16777216.0;
}
fn advect(initial: vec4<f32>, particleIndex: u32, substep: u32) -> vec4<f32> {
  var particle = initial;
  // Interpolate between batch endpoints so the final stage lands exactly on its snapshot.
  let fraction = mix(parameters.temporal.x, parameters.temporal.y, f32(substep) / parameters.temporal.z);
  let middleFraction = mix(parameters.temporal.x, parameters.temporal.y, (f32(substep) + 0.5) / parameters.temporal.z);
  let endFraction = mix(parameters.temporal.x, parameters.temporal.y, f32(substep + 1u) / parameters.temporal.z);
  let deltaTime = parameters.simulation.x;
  let first = velocity(particle.xy, fraction);
  let midpoint = particle.xy + first.xy * (deltaTime * 0.5);
  let middle = velocity(midpoint, middleFraction);
  var destination = particle.xy + middle.xy * deltaTime;
  var stagesValid = middle.z;
  if (parameters.simulation.z > 0.5) {
    let third = velocity(particle.xy + middle.xy * (deltaTime * 0.5), middleFraction);
    let fourth = velocity(particle.xy + third.xy * deltaTime, endFraction);
    destination = particle.xy + (first.xy + 2.0 * middle.xy + 2.0 * third.xy + fourth.xy) * (deltaTime / 6.0);
    stagesValid = min(stagesValid, min(third.z, fourth.z));
  }
  let last = velocity(destination, endFraction);
  if (particle.z < 0.0 || particle.z + deltaTime >= parameters.simulation.y ||
      first.z < 0.5 || stagesValid < 0.5 || last.z < 0.5) {
    let seed = particleIndex * 747796405u + parameters.counters.z * 2891336453u + parameters.counters.w + substep;
    let location = vec2<f32>(hash(seed), hash(seed + 1013904223u));
    let valid = velocity(location, endFraction).z > 0.5;
    particle = vec4<f32>(location, select(-1.0, select(0.0, hash(seed + 1664525u) * parameters.simulation.y, particle.w == 0.0), valid), (particle.w + 1.0) % 65536.0);
  } else {
    particle = vec4<f32>(wrapPosition(destination), particle.z + deltaTime, particle.w);
  }
  return particle;
}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) invocation: vec3<u32>) {
  ${graph?.initialize ?? ''}
  let particleIndex = invocation.x;
  if (particleIndex >= parameters.counters.x) {return;}
  var particle = previous[particleIndex + ${graph?.previousOffset ?? 0}u];
  for (var substep = 0u; substep < u32(parameters.temporal.z); substep++) {
    particle = advect(particle, particleIndex + ${graph?.firstParticle ?? 0}u, substep);
  }
  next[particleIndex + ${graph?.nextOffset ?? 0}u] = particle;
}
`;

  return new Kernel(device, {
    id: 'scientific-flow-advection',
    source,
    shaderLayout: {
      bindings: [
        {
          name: graph ? 'values' : 'parameters',
          type: graph ? 'read-only-storage' : 'uniform',
          group: 0,
          location: 0
        },
        {name: 'previous', type: 'read-only-storage', group: 0, location: 1},
        {name: 'next', type: 'storage', group: 0, location: 2},
        {
          name: 'velocityField',
          type: 'texture',
          group: 0,
          location: 3,
          sampleType: 'unfilterable-float'
        },
        {
          name: 'nextVelocityField',
          type: 'texture',
          group: 0,
          location: 4,
          sampleType: 'unfilterable-float'
        }
      ]
    }
  });
}

/** One inspectable dispatch for either a graph operation or the playback controller. @internal */
export function createScientificFlowNode<Parameters>(props: {
  id: string;
  count: number;
  previous: GPUGraphBufferHandle | GPUGraphDataView;
  next: GPUGraphBufferHandle | GPUGraphDataView;
  parameters: GPUGraphBufferHandle;
  parameterUsage: 'uniform' | 'storage-read';
  field: GPUGraphTextureHandle;
  following: GPUGraphTextureHandle;
  compile: NonNullable<GPUCommandGraphComputeNode<Parameters>['compile']>;
}) {
  const workgroups = Math.ceil(props.count / 128);
  return setGPUComputeDispatchWorkgroups(
    createGPUComputeCommandNode<Parameters>({
      id: props.id,
      resources: [
        {buffer: props.parameters, usage: props.parameterUsage},
        {buffer: props.previous, usage: 'storage-read'},
        {buffer: props.next, usage: 'storage-write'},
        {texture: props.field, usage: 'sampled'},
        ...(props.field === props.following
          ? []
          : [{texture: props.following, usage: 'sampled' as const}])
      ],
      workload: {
        operation: 'RungeKuttaAdvection',
        commandCount: 1,
        maximumWorkgroupCount: workgroups,
        maximumInvocationCount: workgroups * 128,
        readByteLength: props.count * 16,
        writeByteLength: props.count * 16
      },
      compile: props.compile
    }),
    [workgroups, 1, 1]
  );
}
