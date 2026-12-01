// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {readdirSync, readFileSync} from 'node:fs';
import {expect, test, vi} from 'vitest';
import type {GPUGraphCommandProducer} from '@luma.gl/graph/gpu-graph';
import {NullDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {GPUGraphCompiler} from '../../src/gpu-core/gpu-graph-compiler';
import {
  type GPUCommandGraphEntry,
  type GPUCommandGraphNodeProducer,
  addGPUCommandNodes
} from '../../src/gpu-core/gpu-command-node';
import {GPUScan} from '../../src/gpu-core/gpu-scan';
import {createTransientView} from '../../src/gpu-core/graph-data-view-utils';

test('core primitives expose no graph-mutation compatibility hook', () => {
  const directory = new URL('../../src/gpu-core/', import.meta.url);
  for (const file of readdirSync(directory).filter(file => file.endsWith('.ts'))) {
    expect(readFileSync(new URL(file, directory), 'utf8'), file).not.toContain('addToGraph');
  }
});

test('constructing a multi-level scan leaves scheduling to its caller', () => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  Object.defineProperty(device, 'limits', {
    value: {...device.limits, maxComputeWorkgroupsPerDimension: 65535}
  });
  const graph = new GPUCommandGraph(device);
  const schedule = vi.spyOn(graph, 'addComputePass');
  const input = createTransientView(graph, 'input', 'uint32', 1024);
  const output = createTransientView(graph, 'output', 'uint32', 1024);
  const nodes = new GPUScan({input, output}).getCommandNodes(graph);
  expect(nodes.length).toBeGreaterThan(1);
  expect(schedule).not.toHaveBeenCalled();
  addGPUCommandNodes(graph, nodes);
  expect(schedule).toHaveBeenCalledTimes(nodes.length);
  device.destroy();
});

test('graph.add passes the graph to a typed producer and schedules mixed nodes in order', () => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  const graph = new GPUCommandGraph<{count: number}>(device);
  const scheduled: string[] = [];
  vi.spyOn(graph, 'addComputePass').mockImplementation(node => {
    scheduled.push(node.id);
  });
  vi.spyOn(graph, 'addRenderPass').mockImplementation(node => {
    scheduled.push(node.id);
  });
  vi.spyOn(graph, 'addCopyPass').mockImplementation(node => {
    scheduled.push(node.id);
  });
  const getCommandNodes = vi.fn<GPUCommandGraphNodeProducer<{count: number}>['getCommandNodes']>(
    receivedGraph => {
      expect(receivedGraph).toBe(graph);
      return [
        {type: 'copy', id: 'upload', compile: () => ({encode() {}})},
        {type: 'compute', id: 'compute', compile: () => ({encode() {}})},
        {type: 'render', id: 'render', compile: () => ({encode() {}})}
      ];
    }
  );
  graph.add({getCommandNodes});
  expect(getCommandNodes).toHaveBeenCalledTimes(1);
  expect(scheduled).toEqual(['upload', 'compute', 'render']);
  device.destroy();
});

test('graph.add rejects compiled graphs before invoking a producer, including empty producers', () => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  const graph = new GPUCommandGraph(device);
  const getCommandNodes = vi.fn(() => []);
  graph.add({getCommandNodes});
  expect(getCommandNodes).toHaveBeenCalledTimes(1);
  const compiled = graph.compile();
  getCommandNodes.mockClear();
  expect(() => graph.add({getCommandNodes})).toThrow();
  expect(getCommandNodes).not.toHaveBeenCalled();
  compiled.destroy();
  device.destroy();
});

test('graph.add recursively expands groups, arrays and primitives in depth-first order', () => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  const graph = new GPUCommandGraph<{count: number}>(device);
  const scheduled: string[] = [];
  const expanded: string[] = [];
  vi.spyOn(graph, 'addCopyPass').mockImplementation(node => {
    scheduled.push(node.id);
  });
  const copy = (id: string): GPUCommandGraphEntry<{count: number}> => ({
    type: 'copy',
    id,
    compile: () => ({encode() {}})
  });
  const group = {
    getNodes(): readonly GPUCommandGraphEntry<{count: number}>[] {
      expanded.push('outer');
      return [
        copy('first'),
        [
          {
            getNodes() {
              expanded.push('inner');
              return [
                {
                  getCommandNodes(received: GPUCommandGraph<{count: number}>) {
                    expect(received).toBe(graph);
                    return [{type: 'copy' as const, id: 'second', compile: () => ({encode() {}})}];
                  }
                }
              ];
            }
          }
        ],
        copy('third')
      ];
    }
  };
  graph.add(group);
  expect(expanded).toEqual(['outer', 'inner']);
  expect(scheduled).toEqual(['first', 'second', 'third']);
  const compiled = graph.compile();
  expect(() => graph.add(group)).toThrow();
  expect(expanded).toEqual(['outer', 'inner']);
  compiled.destroy();
  device.destroy();
});

test('GPUGraph lowers a producer returning nested producers through graph.add', () => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  // A graph-independent leaf lets this test inspect scheduling without allocating GPU resources.
  const group = {
    getCommandNodes<Parameters>(): readonly GPUCommandGraphEntry<Parameters>[] {
      return [
        {
          getCommandNodes() {
            return [
              {
                getCommandNodes() {
                  return [
                    {type: 'compute' as const, id: 'nested-compute', compile: () => ({encode() {}})}
                  ];
                }
              }
            ];
          }
        }
      ];
    }
  } satisfies GPUGraphCommandProducer;
  const program = new GPUGraph();
  program.add(group);
  const result = new GPUGraphCompiler(device).compile(program);
  expect(result.lowering.nodes.map(node => node.nodeType)).toEqual(['compute']);
  expect(
    result.lowering.decisions.some(decision => decision.lowering === 'explicit-command-nodes')
  ).toBe(true);
  device.destroy();
});
