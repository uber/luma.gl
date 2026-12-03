// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it, vi} from 'vitest';
import {Buffer, Texture} from '@luma.gl/core/api';
import {Model} from '@luma.gl/engine/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {waitForSubmittedPhysicsWork} from './physics-test-utils';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {GPUGraphFrame} from '../../src/gpu-core/gpu-graph-frame-history';
import {GPUGather} from '../../src/gpu-core/gpu-gather';
import {createTransientView, getViewBinding} from '../../src/gpu-core/graph-data-view-utils';
import {
  GPURigidBodyWorld,
  gpuStepRigidBodyWorld,
  type GPUStepRigidBodyWorldResult,
  type GPURigidBody,
  type GPURigidBodyWorldProps
} from '../../src/gpu-physics';

async function makeWorld(bodies: GPURigidBody[], options: Partial<GPURigidBodyWorldProps> = {}) {
  const device = await getWebGPUTestDevice();
  if (!device) return null;
  const world = new GPURigidBodyWorld({bodies, gravity: [0, 0, 0], sleepAfter: 0, ...options});
  const definition = new GPUCommandGraph(device);
  world.addToGraph(definition);
  const graph = await definition.compileAsync();
  return {
    world,
    graph,
    async step(count: number) {
      // Bound command buffers and yield to the queue between batches.
      for (let start = 0; start < count; start += 20) {
        const encoder = device.createCommandEncoder();
        for (let index = start; index < Math.min(count, start + 20); index++)
          graph.encode(encoder, {parameters: undefined});
        device.submit(encoder.finish());
        await waitForSubmittedPhysicsWork(device);
      }
      return world.readState();
    },
    destroy() {
      graph.destroy();
      world.destroy();
    }
  };
}
const floor: GPURigidBody = {
  shape: {type: 'box', halfExtents: [10, 10, 0.5]},
  position: [0, 0, -0.5],
  mass: 0,
  friction: 0.7,
  restitution: 0
};
const box = (position: [number, number, number]) => ({
  shape: {type: 'box' as const, halfExtents: [0.5, 0.5, 0.5] as const},
  position,
  friction: 0.7,
  restitution: 0
});

it('composes a graph-owned rigid-body step with a GPU pose gather', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const graph = new GPUCommandGraph(device);
  const bodyIndices = device.createBuffer({data: Uint32Array.of(1), usage: Buffer.STORAGE});
  const readback = device.createBuffer({byteLength: 112, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  const submit = vi.spyOn(device, 'submit');
  try {
    const bounds = [
      [-0.5, -0.5, -0.5],
      [0.5, 0.5, 0.5]
    ] as const;
    graph.add(gpuStepRigidBodyWorld, {
      id: 'step',
      bodies: [
        {...box([0, 0, 0]), mass: 0},
        {...box([3, 2, 1]), velocity: [2, 0, 0]}
      ],
      publicationBounds: [bounds, bounds],
      gravity: [0, 0, 0],
      timeStep: 1 / 60,
      sleepAfter: 0
    });
    const {positions, poseMatrices, poseBounds, world} =
      graph.getContribution<GPUStepRigidBodyWorldResult>('step');
    expect(poseMatrices?.length).toBe(2);
    expect(poseBounds?.length).toBe(2);
    if (!poseMatrices || !poseBounds) throw new Error('Missing graph pose publication');
    const indices = graph.createDataView(
      graph.importBuffer(
        {
          id: 'body-indices',
          byteLength: bodyIndices.byteLength,
          usage: bodyIndices.usage
        },
        bodyIndices
      ),
      {format: 'uint32', length: 1}
    );
    const selectedPose = createTransientView(
      graph,
      'selected-pose',
      'fixed-size-list<float32,16>',
      1,
      Buffer.STORAGE | Buffer.COPY_SRC
    );
    graph.add(
      new GPUGather({id: 'gather-pose', source: poseMatrices, indices, output: selectedPose})
    );
    const destination = graph.importBuffer(
      {
        id: 'readback',
        byteLength: readback.byteLength,
        usage: readback.usage
      },
      readback
    );
    graph.addCopyPass({
      id: 'read-solved-state',
      resources: [
        ...[selectedPose, poseBounds, positions].map(buffer => ({
          buffer,
          usage: 'copy-source' as const
        })),
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) => {
          let destinationOffset = 0;
          for (const [view, row] of [
            [selectedPose, 0],
            [poseBounds, 1],
            [positions, 1]
          ] as const) {
            const size = view.rowByteLength;
            commandEncoder.copyBufferToBuffer({
              sourceBuffer: getBuffer(view),
              sourceOffset: view.byteOffset + row * view.byteStride,
              destinationBuffer: readback,
              destinationOffset,
              size
            });
            destinationOffset += size;
          }
        }
      })
    });
    const compiled = await graph.compileAsync();
    const encoder = device.createCommandEncoder();
    try {
      expect(compiled.stats.nodeOrder.indexOf('step-publish-poses')).toBeLessThan(
        compiled.stats.nodeOrder.findIndex(id => id.startsWith('gather-pose'))
      );
      compiled.encode(encoder, {parameters: undefined});
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      const bytes = await readback.readAsync();
      const result = new Float32Array(bytes.buffer, bytes.byteOffset, 28);
      const expectedX = 3 + 2 / 60;
      expect(result[12]).toBeCloseTo(expectedX);
      expect(Array.from(result.slice(13, 16))).toEqual([2, 1, 1]);
      expect(result[16]).toBeCloseTo(expectedX - 0.5);
      expect(result[20]).toBeCloseTo(expectedX + 0.5);
      expect(result[24]).toBeCloseTo(expectedX);
      expect(Array.from(result.slice(25, 27))).toEqual([2, 1]);
    } finally {
      encoder.destroy();
      compiled.destroy();
    }
    expect(world.positions?.destroyed).toBe(true);
    expect(world.poseMatrices?.destroyed).toBe(true);
    expect(bodyIndices.destroyed).toBe(false);
  } finally {
    submit.mockRestore();
    graph.destroy();
    bodyIndices.destroy();
    readback.destroy();
  }
});

it('renders one submitted rigid-body step after discarding a frame', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const world = new GPURigidBodyWorld({
    id: 'borrowed-world',
    bodies: [{...box([3, 0, 0]), velocity: [2, 0, 0]}],
    publishPoses: true,
    gravity: [0, 0, 0],
    timeStep: 1 / 60,
    sleepAfter: 0
  });
  using graph = new GPUCommandGraph(device);
  const color = device.createTexture({
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const readback = device.createBuffer({byteLength: 256, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  const submit = vi.spyOn(device, 'submit');
  try {
    graph.add(gpuStepRigidBodyWorld, {id: 'step', world});
    const step = graph.getContribution<GPUStepRigidBodyWorldResult>('step');
    expect(step.world).toBe(world);
    const poseMatrices = step.poseMatrices;
    if (!poseMatrices) throw new Error('Missing solved pose matrices');
    const target = graph.importTexture(
      {id: 'pose-color', width: 1, height: 1, format: 'rgba8unorm', usage: Texture.RENDER},
      color
    );
    graph.addRenderPass({
      id: 'draw-solved-pose',
      resources: [{buffer: poseMatrices, usage: 'storage-read'}],
      attachments: {colorAttachments: [graph.createTextureView(target)]},
      compile: ({device: drawDevice}) => {
        const model = new Model(drawDevice, {
          source: /* wgsl */ `
@group(0) @binding(0) var<storage, read> poses: array<mat4x4f>;
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(corners[index], 0.0, 1.0);
}
@fragment fn fragmentMain() -> @location(0) vec4f {
  let x = poses[0][3].x;
  return vec4f(select(0.0, 1.0, x > 3.02 && x < 3.05), 0.0, 0.0, 1.0);
}`,
          vertexCount: 3,
          colorAttachmentFormats: ['rgba8unorm'],
          shaderLayout: {
            attributes: [],
            bindings: [{name: 'poses', group: 0, location: 0, type: 'read-only-storage'}]
          }
        });
        return {
          encode: ({renderPass, getBuffer}) => {
            model.setBindings({poses: getViewBinding(poseMatrices, getBuffer)});
            model.draw(renderPass);
          },
          destroy: () => model.destroy()
        };
      }
    });
    using compiled = await graph.compileAsync();
    {
      using discarded = new GPUGraphFrame(device.createCommandEncoder());
      compiled.encode(discarded.commandEncoder, {parameters: undefined});
    }
    expect(submit).not.toHaveBeenCalled();

    {
      using frame = new GPUGraphFrame(device.createCommandEncoder());
      compiled.encode(frame.commandEncoder, {parameters: undefined});
      frame.commandEncoder.copyTextureToBuffer({
        sourceTexture: color,
        destinationBuffer: readback,
        width: 1,
        height: 1,
        bytesPerRow: 256
      });
      frame.submit();
    }
    expect(submit).toHaveBeenCalledTimes(1);
    expect(Array.from((await readback.readAsync()).subarray(0, 4))).toEqual([255, 0, 0, 255]);
    expect((await world.readState())[0].position[0]).toBeCloseTo(3 + 2 / 60, 5);
    compiled.destroy();
    expect(world.poseMatrices?.destroyed).toBe(false);
    expect(world.positions?.destroyed).toBe(false);
  } finally {
    submit.mockRestore();
    color.destroy();
    readback.destroy();
    world.destroy();
  }
  expect(world.poseMatrices?.destroyed).toBe(true);
});

it('GPURigidBodyWorld uses authored center of mass and rotated principal inertia', async context => {
  const fixture = await makeWorld([
    {
      ...box([0, 0, 0]),
      centerOfMass: [0.5, 0, 0],
      inertiaDiagonal: [1, 2, 3],
      inertiaOrientation: [0, 0, Math.SQRT1_2, Math.SQRT1_2]
    }
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    expect((await fixture.world.readState())[0].position).toEqual([0.5, 0, 0]);
    fixture.world.applyImpulse(0, [0, 0, 1], [1.5, 0, 0]);
    const state = (await fixture.world.readState())[0];
    expect(state.velocity[2]).toBeCloseTo(1);
    expect(state.angularVelocity[1]).toBeCloseTo(-1);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld transfers an offset compound contact into body rotation', async context => {
  const fixture = await makeWorld([
    {
      position: [0, 0, 0],
      mass: 2,
      colliders: [
        {shape: {type: 'sphere', radius: 0.25}, position: [0, -1, 0]},
        {shape: {type: 'sphere', radius: 0.25}, position: [0, 1, 0]}
      ]
    },
    {shape: {type: 'sphere', radius: 0.25}, position: [-1.5, 1, 0], velocity: [3, 0, 0]}
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const states = await fixture.step(70);
    expect(fixture.world.colliderCount).toBe(3);
    expect(states[0].velocity[0]).toBeGreaterThan(0.2);
    expect(Math.abs(states[0].angularVelocity[2])).toBeGreaterThan(0.2);
    expect(states[0].velocity[0] * 2 + states[1].velocity[0]).toBeCloseTo(3, 3);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld kinematic motion pushes dynamic bodies without receiving impulses', async context => {
  const fixture = await makeWorld([
    {
      shape: {type: 'sphere', radius: 0.5},
      position: [0, 0, 0],
      velocity: [1, 0, 0],
      mode: 'kinematic'
    },
    {shape: {type: 'sphere', radius: 0.5}, position: [1.05, 0, 0]}
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    fixture.world.applyImpulse(0, [-100, 0, 0], [0, 1, 0]);
    const states = await fixture.step(30);
    expect(states[0].position[0]).toBeCloseTo(0.25, 4);
    expect(states[0].velocity[0]).toBeCloseTo(1);
    expect(states[1].velocity[0]).toBeGreaterThan(0.8);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld holds exact kinematic node targets with center offsets', async context => {
  const fixture = await makeWorld([
    {...box([0, 0, 0]), mode: 'kinematic', centerOfMass: [0.5, 0, 0]}
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    fixture.world.setKinematicTarget(0, [1, 0, 0], [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
    const first = (await fixture.step(1))[0];
    expect(first.position[0]).toBeCloseTo(1);
    expect(first.position[1]).toBeCloseTo(0.5);
    expect(first.orientation[2]).toBeCloseTo(Math.SQRT1_2);
    expect(Math.hypot(...first.velocity)).toBeGreaterThan(1);
    const held = (await fixture.step(1))[0];
    expect(Math.hypot(...held.velocity)).toBeLessThan(0.0001);
    expect(Math.hypot(...held.angularVelocity)).toBeLessThan(0.0001);
    expect(held.sleeping).toBe(false);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld collider exclusions suppress response symmetrically', async context => {
  const fixture = await makeWorld([
    {
      position: [-1, 0, 0],
      velocity: [2, 0, 0],
      colliders: [{shape: {type: 'sphere', radius: 0.5}, excludedColliders: [1]}]
    },
    {shape: {type: 'sphere', radius: 0.5}, position: [1, 0, 0], velocity: [-2, 0, 0]}
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const states = await fixture.step(90);
    expect(states[0].position[0]).toBeGreaterThan(0.4);
    expect(states[1].position[0]).toBeLessThan(-0.4);
    expect(states[0].velocity[0]).toBeCloseTo(2);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld follows material combine precedence for restitution', async context => {
  const fixture = await makeWorld([
    {
      position: [-0.6, 0, 0],
      velocity: [1, 0, 0],
      colliders: [
        {
          shape: {type: 'sphere', radius: 0.5},
          material: {restitution: 1, restitutionCombine: 'average'}
        }
      ]
    },
    {
      position: [0.6, 0, 0],
      colliders: [
        {
          shape: {type: 'sphere', radius: 0.5},
          material: {restitution: 0, restitutionCombine: 'minimum'}
        }
      ]
    }
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const states = await fixture.step(60);
    expect(states[0].velocity[0]).toBeCloseTo(0.25, 2);
    expect(states[1].velocity[0]).toBeCloseTo(0.75, 2);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld distinguishes static friction from sliding friction', async context => {
  const material = {staticFriction: 1, dynamicFriction: 0, frictionCombine: 'average' as const};
  for (const speed of [1, 0.005]) {
    const fixture = await makeWorld(
      [
        {
          position: [0, 0, -0.5],
          mode: 'static',
          colliders: [{shape: {type: 'box', halfExtents: [10, 10, 0.5]}, material}]
        },
        {
          position: [0, 0, 0.5],
          velocity: [speed, 0, 0],
          colliders: [{shape: {type: 'box', halfExtents: [0.5, 0.5, 0.5]}, material}]
        }
      ],
      {gravity: [0, 0, -9.81]}
    );
    if (!fixture) return context.skip('WebGPU is unavailable');
    try {
      const state = (await fixture.step(60))[1];
      if (speed === 1) expect(state.velocity[0]).toBeGreaterThan(0.9);
      else expect(Math.abs(state.velocity[0])).toBeLessThan(0.001);
    } finally {
      fixture.destroy();
    }
  }
});

it('GPURigidBodyWorld preserves infinite mass and locked principal axes independently', async context => {
  const fixture = await makeWorld(
    [{...box([0, 0, 0]), mode: 'dynamic', mass: 0, inertiaDiagonal: [1, 2, 0], gravityFactor: 0}],
    {gravity: [0, 0, -9.81]}
  );
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    fixture.world.applyImpulse(0, [0, 1, 1], [1, 0, 0]);
    const state = (await fixture.step(1))[0];
    expect(Math.hypot(...state.velocity)).toBe(0);
    expect(state.angularVelocity[1]).toBeCloseTo(-0.5, 3);
    expect(Math.abs(state.angularVelocity[2])).toBeLessThan(0.0001);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld preserves authored spin on infinite-inertia axes', async context => {
  for (const body of [
    {
      ...box([0, 0, 0]),
      mode: 'dynamic' as const,
      inertiaDiagonal: [1, 2, 0] as const,
      angularVelocity: [0, 0, 2] as const
    },
    {...box([0, 0, 0]), mode: 'dynamic' as const, mass: 0, angularVelocity: [1, 2, 0.5] as const}
  ]) {
    const fixture = await makeWorld([body]);
    if (!fixture) return context.skip('WebGPU is unavailable');
    try {
      fixture.world.applyImpulse(0, [0, 10, 0], [1, 0, 0]);
      const state = (await fixture.step(120))[0];
      for (const [axis, angular] of body.angularVelocity.entries())
        expect(state.angularVelocity[axis]).toBeCloseTo(angular, 3);
      expect(state.orientation).not.toEqual([0, 0, 0, 1]);
    } finally {
      fixture.destroy();
    }
  }
});

it('GPURigidBodyWorld applies off-center impulses using rotated principal inertia', async context => {
  const fixture = await makeWorld([
    {
      ...box([0, 0, 0]),
      shape: {type: 'box', halfExtents: [1, 0.5, 0.25]},
      mass: 2,
      orientation: [0, 0, Math.SQRT1_2, Math.SQRT1_2]
    }
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    await fixture.step(1);
    fixture.world.applyImpulse(0, [2, 0, 0], [0, 0, 0.25]);
    const state = (await fixture.world.readState())[0];
    expect(state.velocity[0]).toBeCloseTo(1, 4);
    // World y is local x after a quarter-turn: Ixx = m*(hy²+hz²)/3.
    expect(state.angularVelocity[1]).toBeCloseTo(2.4, 3);
    expect(state.angularVelocity[0]).toBeCloseTo(0, 4);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld resolves sphere impact against an oriented box with angular response', async context => {
  const fixture = await makeWorld([
    {...box([0, 0, 0]), mass: 2, orientation: [0, 0, Math.sin(0.15), Math.cos(0.15)]},
    {
      shape: {type: 'sphere', radius: 0.25},
      position: [-1.5, 0.35, 0],
      velocity: [3, 0, 0],
      restitution: 0.4
    }
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const states = await fixture.step(70);
    expect(states[0].velocity[0]).toBeGreaterThan(0.3);
    expect(Math.abs(states[0].angularVelocity[2])).toBeGreaterThan(0.1);
    expect(states[0].velocity[0] * 2 + states[1].velocity[0]).toBeCloseTo(3, 3);
    for (const state of states)
      expect(state.orientation.reduce((sum, value) => sum + value * value, 0)).toBeCloseTo(1, 4);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld holds a rotated box stack and sleeps and wakes the connected stack', async context => {
  const fixture = await makeWorld(
    [
      floor,
      ...Array.from({length: 4}, (_, level) => ({
        ...box([0, 0, 0.5 + level]),
        orientation: [0, 0, Math.sin(0.1), Math.cos(0.1)] as const
      }))
    ],
    {gravity: [0, 0, -9.81], iterations: 24, sleepAfter: 0.4}
  );
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const states = await fixture.step(360);
    for (let index = 1; index < states.length; index++) {
      expect(Math.abs(states[index].position[2] - (index - 0.5))).toBeLessThan(0.08);
      expect(Math.hypot(...states[index].velocity)).toBeLessThan(0.1);
      expect(states[index].sleeping).toBe(true);
    }
    fixture.world.applyImpulse(4, [2, 0, 0], states[4].position);
    const awake = await fixture.step(1);
    expect(awake.slice(1).every(state => !state.sleeping)).toBe(true);
    expect(awake[0].position).toEqual([0, 0, -0.5]);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld friction slows a sliding box without changing static colliders', async context => {
  const fixture = await makeWorld([floor, {...box([0, 0, 0.5]), velocity: [1, 0, 0]}], {
    gravity: [0, 0, -9.81]
  });
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const states = await fixture.step(180);
    expect(Math.abs(states[1].velocity[0])).toBeLessThan(0.05);
    expect(states[1].position[0]).toBeGreaterThan(0.01);
    expect(states[1].position[0]).toBeLessThan(1);
    expect(states[0].orientation).toEqual([0, 0, 0, 1]);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld preserves separated rotated boxes and conserves unequal-mass impact momentum', async context => {
  const fixture = await makeWorld(
    [
      {...box([-1, 0, 0]), mass: 2, velocity: [1, 0, 0], restitution: 1},
      {...box([0.1, 0, 0]), restitution: 1}
    ],
    {restitutionThreshold: 0.01, iterations: 32}
  );
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const states = await fixture.step(80);
    expect(states[0].velocity[0] * 2 + states[1].velocity[0]).toBeCloseTo(2, 3);
    const energy =
      states[0].velocity.reduce((sum, value) => sum + value * value, 0) +
      states[1].velocity.reduce((sum, value) => sum + value * value, 0) * 0.5;
    expect(energy).toBeLessThan(1.05);
    expect(states[1].velocity[0]).toBeGreaterThan(0.8);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld keeps separated parallel rotated boxes apart without false contacts', async context => {
  const orientation = [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)] as const;
  const fixture = await makeWorld([
    {...box([0, 0, 0]), shape: {type: 'box', halfExtents: [2, 0.1, 0.1]}, orientation},
    {...box([-0.3, 0.3, 0]), shape: {type: 'box', halfExtents: [2, 0.1, 0.1]}, orientation}
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const states = await fixture.step(20);
    expect(states[0].position).toEqual([0, 0, 0]);
    expect(states[1].position[0]).toBeCloseTo(-0.3, 5);
    expect(states.every(state => Math.hypot(...state.velocity) < 1e-6)).toBe(true);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld settled stacks converge across timestep and iteration budgets', async context => {
  const results: number[][] = [];
  for (const [timeStep, iterations] of [
    [1 / 120, 12],
    [1 / 240, 24]
  ]) {
    const fixture = await makeWorld([floor, box([0, 0, 0.5]), box([0, 0, 1.5]), box([0, 0, 2.5])], {
      gravity: [0, 0, -9.81],
      timeStep,
      iterations
    });
    if (!fixture) return context.skip('WebGPU is unavailable');
    try {
      const states = await fixture.step(Math.round(1.5 / timeStep));
      results.push(states.map(state => state.position[2]));
      for (const state of states) expect(Math.hypot(...state.velocity)).toBeLessThan(0.1);
    } finally {
      fixture.destroy();
    }
  }
  for (let index = 1; index < 4; index++)
    expect(Math.abs(results[0][index] - results[1][index])).toBeLessThan(0.025);
});

it('GPURigidBodyWorld preserves free spin with large principal inertia', async context => {
  const fixture = await makeWorld([
    {
      shape: {type: 'sphere', radius: 10},
      position: [0, 0, 0],
      mass: 100000,
      angularVelocity: [1, 2, 0.5]
    }
  ]);
  if (!fixture) return context.skip('WebGPU is unavailable');
  try {
    const state = (await fixture.step(120))[0];
    for (const [index, value] of [1, 2, 0.5].entries())
      expect(state.angularVelocity[index]).toBeCloseTo(value, 3);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld preserves world angular momentum for a freely tumbling asymmetric box', async context => {
  const fixture = await makeWorld(
    [
      {
        ...box([0, 0, 0]),
        shape: {type: 'box', halfExtents: [1, 0.5, 0.25]},
        angularVelocity: [1, 2, 0.5]
      }
    ],
    {timeStep: 1 / 240}
  );
  if (!fixture) return context.skip('WebGPU is unavailable');
  const rotate = (rotation: readonly number[], vector: readonly number[]) => {
    const cross = (first: readonly number[], second: readonly number[]) => [
      first[1] * second[2] - first[2] * second[1],
      first[2] * second[0] - first[0] * second[2],
      first[0] * second[1] - first[1] * second[0]
    ];
    const firstCross = cross(rotation, vector);
    const secondCross = cross(
      rotation,
      firstCross.map((value, index) => value + rotation[3] * vector[index])
    );
    return vector.map((value, index) => value + 2 * secondCross[index]);
  };
  try {
    const state = (await fixture.step(240))[0];
    const principal = [(0.25 + 0.0625) / 3, (1 + 0.0625) / 3, (1 + 0.25) / 3];
    const initialMomentum = principal.map((value, index) => value * [1, 2, 0.5][index]);
    const localAngular = rotate(
      [-state.orientation[0], -state.orientation[1], -state.orientation[2], state.orientation[3]],
      state.angularVelocity
    );
    const finalMomentum = rotate(
      state.orientation,
      localAngular.map((value, index) => value * principal[index])
    );
    for (let index = 0; index < 3; index++)
      expect(finalMomentum[index]).toBeCloseTo(initialMomentum[index], 3);
    const initialEnergy = initialMomentum.reduce(
      (sum, value, index) => sum + value * [1, 2, 0.5][index],
      0
    );
    const finalEnergy = finalMomentum.reduce(
      (sum, value, index) => sum + value * state.angularVelocity[index],
      0
    );
    expect(Math.abs(finalEnergy / initialEnergy - 1)).toBeLessThan(0.03);
  } finally {
    fixture.destroy();
  }
});

it('GPURigidBodyWorld damping follows elapsed time and leaves kinematic motion unchanged', async context => {
  for (const timeStep of [1 / 60, 1 / 120]) {
    const simulation = await makeWorld(
      [
        {
          position: [0, 0, 0],
          shape: {type: 'sphere', radius: 0.2},
          velocity: [2, 0, 0],
          angularVelocity: [0, 0, 3]
        },
        {
          position: [0, 10, 0],
          mode: 'kinematic',
          shape: {type: 'sphere', radius: 0.2},
          velocity: [2, 0, 0]
        }
      ],
      {timeStep, linearDamping: 0.8, angularDamping: 1.2}
    );
    if (!simulation) {
      context.skip();
      return;
    }
    try {
      const state = await simulation.step(Math.round(1 / timeStep));
      expect(state[0].velocity[0]).toBeCloseTo(2 * Math.exp(-0.8), 3);
      expect(state[0].angularVelocity[2]).toBeCloseTo(3 * Math.exp(-1.2), 3);
      expect(state[1].velocity[0]).toBe(2);
    } finally {
      simulation.destroy();
    }
  }
});

it('GPURigidBodyWorld rebounds a sphere from the authored cradle post', async context => {
  const {makeCradleFrame, makeCradleFrameBodies} = await import(
    '../../../../examples/experimental/gpu-rigid-body-world/cradle-geometry'
  );
  const simulation = await makeWorld(
    [
      {
        position: [3.3, 0, 1.95],
        velocity: [2, 0, 0],
        shape: {type: 'sphere', radius: 0.4},
        restitution: 0.985
      },
      ...makeCradleFrameBodies(makeCradleFrame())
    ],
    {timeStep: 1 / 480, solver: 'ordered', iterations: 8}
  );
  if (!simulation) {
    context.skip();
    return;
  }
  try {
    const state = await simulation.step(120);
    expect(state[0].position[0]).toBeLessThan(3.51);
    expect(state[0].velocity[0]).toBeLessThan(0);
  } finally {
    simulation.destroy();
  }
});

it('the assembled cradle loses swing energy without incomplete steps', async context => {
  const {makeMechanism} = await import(
    '../../../../examples/experimental/gpu-rigid-body-world/mechanisms'
  );
  const mechanism = makeMechanism('cradle')!;
  const simulation = await makeWorld(mechanism.bodies, {
    joints: mechanism.joints,
    gravity: [0, 0, -9.81],
    timeStep: 1 / 480,
    solver: 'ordered',
    iterations: 8,
    restitutionThreshold: 0.05,
    linearDamping: 0.08,
    angularDamping: 0.12,
    failurePolicy: 'rollback'
  });
  if (!simulation) {
    context.skip();
    return;
  }
  try {
    const initialEnergy = 9.81 * (mechanism.bodies[2].position[2] - 1.5);
    const state = await simulation.step(3840);
    let energy = 0;
    for (let index = 2; index <= 10; index += 2) {
      const body = state[index];
      energy += 0.5 * body.velocity.reduce((sum, value) => sum + value * value, 0);
      energy += 0.032 * body.angularVelocity.reduce((sum, value) => sum + value * value, 0);
      energy += 9.81 * Math.max(0, body.position[2] - 1.5);
    }
    expect(energy).toBeLessThan(initialEnergy * 0.9);
    expect((await simulation.world.readSimulationDiagnostics()).incompleteSteps).toBe(0);
  } finally {
    simulation.destroy();
  }
}, 120000);
