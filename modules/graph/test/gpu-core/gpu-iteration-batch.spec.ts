// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, test} from 'vitest';
import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUIterationBatch} from '../../src/gpu-core/gpu-iteration-batch';
import {createGPUComputeCommandNode} from '../../src/gpu-core/gpu-command-node';
import {setGPUComputeDispatchWorkgroups} from '../../src/gpu-core/gpu-command-dispatch-metadata';
import {GPUData} from '@luma.gl/graph/gpu-data';
import {Kernel} from '../../src/execution/compute/kernel';
import {getViewBinding, getViewElementOffset} from '../../src/gpu-core/graph-data-view-utils';

test('iteration batches stop on the GPU, reuse bounded graphs, and exhaust exact budgets', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const active = device.createBuffer({
    data: new Uint32Array([1]),
    usage: Buffer.COPY_SRC | Buffer.COPY_DST
  });
  const state = device.createBuffer({
    data: new Uint32Array([0, 5]),
    usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
  });
  let builds = 0;
  const executor = new GPUIterationBatch(device, {
    active,
    iterationsPerBatch: 3,
    createIteration: ({graph, active, index}) => {
      builds++;
      const view = graph.importGPUData(
        'state-' + index,
        new GPUData({buffer: state, format: 'uint32', length: 2, ownsBuffer: false})
      );
      return [
        setGPUComputeDispatchWorkgroups(
          createGPUComputeCommandNode({
            id: 'update-' + index,
            resources: [{buffer: view, usage: 'storage-read-write'}],
            compile: () => {
              const kernel = new Kernel(device, {
                source:
                  '@group(0) @binding(0) var<storage, read_write> state: array<u32>; @compute @workgroup_size(1) fn main() { state[0] += 1u; }',
                shaderLayout: {bindings: [{name: 'state', group: 0, location: 0, type: 'storage'}]}
              });
              return {
                encode: ({computePass, getBuffer}) =>
                  kernel.dispatch(computePass, {
                    bindings: {state: getViewBinding(view, getBuffer)},
                    x: 1
                  }),
                destroy: () => kernel.destroy()
              };
            }
          }),
          [1, 1, 1]
        ),
        setGPUComputeDispatchWorkgroups(
          createGPUComputeCommandNode({
            id: 'converge-' + index,
            resources: [
              {buffer: active, usage: 'storage-write'},
              {buffer: view, usage: 'storage-read'}
            ],
            compile: () => {
              const kernel = new Kernel(device, {
                source: `@group(0) @binding(0) var<storage, read_write> continuationState: array<u32>;
@group(0) @binding(1) var<storage, read> state: array<u32>;
@compute @workgroup_size(1) fn main() { continuationState[${getViewElementOffset(active)}u] = select(1u, 0u, state[0] >= state[1]); }`,
                shaderLayout: {
                  bindings: [
                    {name: 'continuationState', group: 0, location: 0, type: 'storage'},
                    {name: 'state', group: 0, location: 1, type: 'read-only-storage'}
                  ]
                }
              });
              return {
                encode: ({computePass, getBuffer}) =>
                  kernel.dispatch(computePass, {
                    bindings: {
                      continuationState: getViewBinding(active, getBuffer),
                      state: getViewBinding(view, getBuffer)
                    },
                    x: 1
                  }),
                destroy: () => kernel.destroy()
              };
            }
          }),
          [1, 1, 1]
        )
      ];
    }
  });
  try {
    const first = await executor.run({maximumIterations: 10, parameters: undefined});
    expect(first).toMatchObject({
      converged: true,
      budgetExhausted: false,
      batchCount: 2,
      scheduledIterations: 6
    });
    let bytes = await state.readAsync();
    expect(new Uint32Array(bytes.buffer, bytes.byteOffset, 2)[0]).toBe(5);
    expect(builds).toBe(3);
    active.write(new Uint32Array([1]));
    state.write(new Uint32Array([0, 100]));
    const second = await executor.run({maximumIterations: 8, parameters: undefined});
    expect(second).toMatchObject({
      converged: false,
      budgetExhausted: true,
      batchCount: 3,
      scheduledIterations: 8
    });
    expect(second.compiledNodeCount).toBe(first.compiledNodeCount);
    bytes = await state.readAsync();
    expect(new Uint32Array(bytes.buffer, bytes.byteOffset, 2)[0]).toBe(8);
    expect(builds).toBe(5);
    active.write(new Uint32Array([1]));
    state.write(new Uint32Array([0, 5]));
    const largeBudget = await executor.run({maximumIterations: 1000000, parameters: undefined});
    expect(largeBudget.compiledNodeCount).toBe(first.compiledNodeCount);
    expect(largeBudget.batchCount).toBe(2);
    expect(builds).toBe(5);
    state.write(new Uint32Array([8, 100]));
    active.write(new Uint32Array([0]));
    await executor.run({maximumIterations: 3, parameters: undefined});
    bytes = await state.readAsync();
    expect(new Uint32Array(bytes.buffer, bytes.byteOffset, 2)[0]).toBe(8);
  } finally {
    executor.destroy();
    active.destroy();
    state.destroy();
  }
});
