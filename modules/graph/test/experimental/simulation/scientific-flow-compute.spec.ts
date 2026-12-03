// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
import {expect, it, vi} from 'vitest';
import {Buffer, Texture} from '@luma.gl/core/api';
import {GPUGraph, gpuExpression} from '@luma.gl/graph/gpu-graph';
import {GPUGraphFrame} from '../../../src/gpu-core/gpu-graph-frame-history';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {ScientificFlowGraph, gpuAdvectParticles} from '@luma.gl/graph/gpu-simulation';
import {getTestDevice} from '@luma.gl/core/test-utils';

for (const integrator of ['rk2', 'rk4'] as const) {
  it(`ScientificFlowGraph ${integrator} integrates an analytic rotation on WebGPU`, async context => {
    const device = await getTestDevice('webgpu');
    if (!device) return context.skip();
    const width = 32;
    const eastward = new Float32Array(width * width);
    const northward = new Float32Array(width * width);
    for (let row = 0; row < width; row++) {
      for (let column = 0; column < width; column++) {
        eastward[row * width + column] = -(row / (width - 1) - 0.5);
        northward[row * width + column] = column / (width - 1) - 0.5;
      }
    }
    const graph = new ScientificFlowGraph(device, {
      input: {
        dimensions: ['y', 'x'],
        shape: [width, width],
        eastward,
        northward,
        valid: new Uint8Array(width * width).fill(1)
      },
      bounds: [0, 0, 1, 1],
      particleCount: 129,
      lifetime: 10,
      integrator
    });
    try {
      const initial = new Float32Array(129 * 4);
      for (let index = 0; index < 129; index++) initial.set([0.75, 0.5, 0, 3], index * 4);
      graph.output.write(initial);
      const first = graph.output;
      const candidate = graph.previous;
      using abandoned = new GPUGraphFrame(device.createCommandEncoder());
      expect(graph.record(abandoned, 1 / 30).output).toBe(candidate);
      expect(graph.output).toBe(first);
      expect(graph.time).toBe(0);
      expect(() => graph.record(abandoned, 1 / 30)).toThrow(/pending/);
      expect(() => graph.destroy()).toThrow(/pending/);
      abandoned.complete();
      expect(graph.output).toBe(first);
      expect(graph.time).toBe(0);

      using frame = new GPUGraphFrame(device.createCommandEncoder());
      const step = graph.record(frame, 1 / 30);
      expect(step.output).toBe(candidate);
      expect(step.previous).toBe(first);
      expect(step.encoding.stats.nodeCount).toBe(1);
      expect(step.encoding.stats.nodes[0].id).toBe('advect-particles');
      const copy = device.createBuffer({byteLength: 16, usage: Buffer.COPY_DST | Buffer.COPY_SRC});
      try {
        frame.commandEncoder.copyBufferToBuffer({
          sourceBuffer: step.output,
          destinationBuffer: copy,
          size: 16
        });
        frame.submit();
        expect(graph.output).toBe(first);
        expect(graph.time).toBe(0);
        frame.complete();
        expect(graph.output).toBe(candidate);
        expect(graph.time).toBe(1 / 30);
        const sample = await copy.readAsync();
        expect(new Float32Array(sample.buffer, sample.byteOffset, 4)[2]).toBeCloseTo(1 / 30);
      } finally {
        copy.destroy();
      }
      for (let index = 1; index < 30; index++) graph.step(1 / 30);
      const result = new Float32Array((await graph.output.readAsync()).buffer);
      for (const index of [0, 128]) {
        expect(result[index * 4]).toBeCloseTo(
          0.5 + 0.25 * Math.cos(1),
          integrator === 'rk4' ? 5 : 4
        );
        expect(result[index * 4 + 1]).toBeCloseTo(
          0.5 + 0.25 * Math.sin(1),
          integrator === 'rk4' ? 5 : 4
        );
        expect(result[index * 4 + 2]).toBeCloseTo(1, 5);
        expect(result[index * 4 + 3]).toBe(3);
      }
      expect(graph.output).toBe(first);
      expect(() => graph.step(Number.NaN)).toThrow();
      expect(() => graph.step(1)).toThrow();
    } finally {
      graph.destroy();
    }
  });
}

it('ScientificFlowGraph preserves missing-data masks and deterministic respawns', async context => {
  const device = await getTestDevice('webgpu');
  if (!device) return context.skip();
  const input = {
    dimensions: ['y', 'x'] as const,
    shape: [2, 2] as const,
    eastward: new Float32Array([NaN, NaN, NaN, NaN]),
    northward: new Float32Array(4),
    valid: new Uint8Array(4)
  };
  const first = new ScientificFlowGraph(device, {
    input,
    bounds: [0, 0, 1, 1],
    particleCount: 129,
    seed: 42
  });
  const second = new ScientificFlowGraph(device, {
    input,
    bounds: [0, 0, 1, 1],
    particleCount: 129,
    seed: 42
  });
  try {
    first.step(1 / 60);
    second.step(1 / 60);
    const bytes = await first.output.readAsync();
    const values = new Float32Array(bytes.buffer, bytes.byteOffset, 129 * 4);
    expect(await second.output.readAsync()).toEqual(bytes);
    for (let index = 0; index < 129; index++) {
      expect(values[index * 4]).toBeGreaterThanOrEqual(0);
      expect(values[index * 4]).toBeLessThan(1);
      expect(values[index * 4 + 2]).toBe(-1);
      expect(values[index * 4 + 3]).toBe(1);
    }
  } finally {
    first.destroy();
    second.destroy();
  }
});

it('ScientificFlowGraph converts geographic metres/second to angular displacement', async context => {
  const device = await getTestDevice('webgpu');
  if (!device) return context.skip();
  const graph = new ScientificFlowGraph(device, {
    input: {
      dimensions: ['latitude', 'longitude'],
      shape: [2, 2],
      eastward: new Float32Array(4).fill(111195.08),
      northward: new Float32Array(4),
      valid: new Uint8Array(4).fill(1),
      geographic: {longitudeStart: 0, latitudeStart: 59, longitudeStep: 10, latitudeStep: 2}
    },
    particleCount: 1
  });
  try {
    graph.output.write(new Float32Array([0.5, 0.5, 1, 2]));
    graph.step(1 / 30);
    const bytes = await graph.output.readAsync();
    const values = new Float32Array(bytes.buffer, bytes.byteOffset, 4);
    expect(values[0]).toBeCloseTo(0.5 + 2 / 300, 5);
    expect(values[1]).toBe(0.5);
    expect(values[3]).toBe(2);
  } finally {
    graph.destroy();
  }
});

for (const integrator of ['rk2', 'rk4'] as const) {
  it(`ScientificFlowGraph ${integrator} rejects mixed-mask cells and recovers failed spawns`, async context => {
    const device = await getTestDevice('webgpu');
    if (!device) return context.skip();
    const valid = new Uint8Array(25).fill(1);
    valid[12] = 0;
    const graph = new ScientificFlowGraph(device, {
      input: {
        dimensions: ['y', 'x'],
        shape: [5, 5],
        eastward: new Float32Array(25).fill(0.3),
        northward: new Float32Array(25),
        valid
      },
      bounds: [0, 0, 1, 1],
      particleCount: 4,
      seed: 5,
      integrator
    });
    const readState = async () => {
      const bytes = await graph.output.readAsync();
      return new Float32Array(bytes.buffer, bytes.byteOffset, 16);
    };
    try {
      graph.output.write(
        new Float32Array([
          0.4,
          0.4,
          1,
          7, // Three valid corners and one missing corner: reject this cell.
          0.1,
          0.1,
          1,
          7, // A fully valid cell must continue integrating normally.
          0,
          0,
          -1,
          0, // Seed 5 first spawns this particle beside the missing sample.
          0.245,
          0.4,
          1,
          7 // Starts valid; an integration stage enters the masked cell.
        ])
      );
      graph.step(1 / 30);
      let state = await readState();
      expect(state[3]).toBe(8);
      expect(state[15]).toBe(8);
      expect(state[4]).toBeCloseTo(0.11, 6);
      expect(state[5]).toBeCloseTo(0.1, 6);
      expect(state[7]).toBe(7);
      expect(state[8]).toBeGreaterThan(0.25);
      expect(state[8]).toBeLessThan(0.75);
      expect(state[9]).toBeGreaterThan(0.25);
      expect(state[9]).toBeLessThan(0.75);
      expect(state[10]).toBe(-1);
      expect(state[11]).toBe(1);

      graph.step(1 / 30);
      state = await readState();
      expect(state[9]).toBeLessThan(0.25);
      expect(state[10]).toBe(0);
      expect(state[11]).toBe(2);
      const recoveredPosition = state.slice(8, 10);

      graph.step(1 / 30);
      state = await readState();
      expect(state[4]).toBeCloseTo(0.13, 6);
      expect(state[7]).toBe(7);
      expect(state[8]).toBeCloseTo(recoveredPosition[0] + 0.01, 6);
      expect(state[9]).toBeCloseTo(recoveredPosition[1], 6);
      expect(state[10]).toBeCloseTo(1 / 30, 6);
      expect(state[11]).toBe(2);
    } finally {
      graph.destroy();
    }
  });
}

for (const temporal of [false, true]) {
  it(`advects a produced vector twice on one encoder (temporal: ${temporal})`, async context => {
    const device = await getTestDevice('webgpu');
    if (!device) return context.skip();
    const graph = new GPUGraph();
    graph.addInput('particles', {type: 'vector', format: 'float32x4'});
    graph.addInput('wind', {type: 'texture', format: 'rgba32float'});
    graph.addInput('seconds', {type: 'scalar', format: 'float32'});
    if (temporal) {
      graph.addInput('nextWind', {type: 'texture', format: 'rgba32float'});
      graph.addInput('elapsed', {type: 'scalar', format: 'float32'});
    }
    graph.add(gpuAdvectParticles, {
      ...(temporal
        ? {interval: {nextVelocityField: 'nextWind', elapsedTime: 'elapsed', duration: 1 / 16}}
        : {}),
      particles: 'particles',
      velocityField: 'wind',
      deltaTime: 'seconds',
      output: 'advected'
    });
    graph.add(gpuExpression, {output: 'positions', expression: 'advected.xy'});
    const program = graph.compile<{
      advected: GPUVector<'float32x4'>;
      positions: GPUVector<'float32x2'>;
    }>(device, {outputs: ['advected', 'positions']});
    const wind = device.createTexture({
      width: 2,
      height: 2,
      format: 'rgba32float',
      usage: Texture.SAMPLE | Texture.COPY_DST,
      data: new Float32Array([1, 2, 1, 0, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2, 1, 0])
    });
    const nextWind = temporal
      ? device.createTexture({
          width: 2,
          height: 2,
          format: 'rgba32float',
          usage: Texture.SAMPLE | Texture.COPY_DST,
          data: new Float32Array([3, 6, 1, 0, 3, 6, 1, 0, 3, 6, 1, 0, 3, 6, 1, 0])
        })
      : undefined;
    const particles = new GPUVector({
      type: 'data',
      name: 'test-particle-state',
      format: 'float32x4',
      ownsData: true,
      data: [
        [0.25, 0.25, 0, 0],
        [0.5, 0.5, 0, 1]
      ].map(
        row =>
          new GPUData({
            format: 'float32x4',
            length: 1,
            ownsBuffer: true,
            buffer: device.createBuffer({
              data: new Float32Array(row),
              usage: Buffer.STORAGE | Buffer.COPY_SRC
            })
          })
      )
    });
    const encoder = device.createCommandEncoder();
    const executions = [];
    const submit = vi.spyOn(device, 'submit');
    try {
      let source = particles;
      for (const seconds of [1 / 64, 1 / 128]) {
        const execution = program.prepare({
          inputs: {
            particles: source,
            wind,
            seconds,
            ...(nextWind ? {nextWind, elapsed: executions.length ? 1 / 64 : 0} : {})
          }
        });
        executions.push(execution);
        execution.encode(encoder);
        source = execution.outputs.advected;
      }
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      expect(submit).toHaveBeenCalledTimes(1);
      for (const [index, execution] of executions.entries()) {
        const elapsed = index === 0 ? 1 / 64 : 3 / 128;
        const {positions} = execution.outputs;
        expect(positions.data.map(chunk => chunk.length)).toEqual([1, 1]);
        for (const [row, chunk] of positions.data.entries()) {
          const bytes = await chunk.buffer.readAsync(chunk.byteOffset, 8);
          const initial = (row + 1) / 4;
          const displacement = temporal ? elapsed + 16 * elapsed ** 2 : elapsed;
          expect(Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, 2))).toEqual([
            initial + displacement,
            initial + 2 * displacement
          ]);
        }
      }
    } finally {
      submit.mockRestore();
      for (const execution of executions.reverse()) {
        execution.destroy();
        execution.outputs.advected.destroy();
        execution.outputs.positions.destroy();
      }
      encoder.destroy();
      program.destroy();
      particles.destroy();
      wind.destroy();
      nextWind?.destroy();
    }
  });
}
