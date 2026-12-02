// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  Buffer,
  ComputePass,
  type Bindings,
  type BindingsByGroup,
  type CommandEncoder,
  type ComputePassProps,
  type ComputePipeline,
  type QuerySet
} from '@luma.gl/core/api';
import {GPUCommandGraph, GPUCommandGraphEncoding} from '../../src/gpu-core/gpu-command-graph';
import {gpuCommandGraphContribution} from '../../src/gpu-core/gpu-command-node';
import {NullDevice} from '@luma.gl/core/test-utils';
import {describe, expect, test, vi} from 'vitest';

type ComputePassFixture = {
  device: NullDevice;
  graph: GPUCommandGraph;
  commandEncoder: CommandEncoder;
  computePasses: RecordingComputePass[];
  events: string[];
  timestampQuerySet?: QuerySet;
};

describe('GPUCommandGraphEncoding constructor compatibility', () => {
  test('keeps duration-only results without inventing GPU endpoints', async () => {
    const device = new NullDevice({});
    const querySet = device.createQuerySet({type: 'timestamp', count: 2});
    vi.spyOn(querySet, 'readTimestampDuration').mockResolvedValue(3);
    const encoding = new GPUCommandGraphEncoding(
      [
        {
          stats: {
            id: 'compute',
            type: 'compute',
            cpuEncodeTimeMilliseconds: 1,
            hasGPUTimestamps: true
          },
          timestamp: {querySet, beginIndex: 0, endIndex: 1}
        },
        {
          stats: {id: 'copy', type: 'copy', cpuEncodeTimeMilliseconds: 1, hasGPUTimestamps: false}
        }
      ],
      2
    );
    try {
      const report = await encoding.readTimings();
      expect(report.gpuTimeMilliseconds).toBe(3);
      expect(report.gpuStartTimeMilliseconds).toBeUndefined();
      expect(report.gpuEndTimeMilliseconds).toBeUndefined();
      expect(report.nodes[0].gpuTimeMilliseconds).toBe(3);
      expect(report.nodes[0].gpuStartTimeMilliseconds).toBeUndefined();
      expect(report.nodes[0].gpuEndTimeMilliseconds).toBeUndefined();
      expect(report.nodes[1].gpuTimeMilliseconds).toBeUndefined();
      expect(report.nodes[1].gpuStartTimeMilliseconds).toBeUndefined();
    } finally {
      querySet.destroy();
      device.destroy();
    }
  });

  test('preserves two-argument render-only synthetic encodings', () => {
    const encoding = new GPUCommandGraphEncoding(
      [
        {
          stats: {
            id: 'synthetic-clear',
            type: 'render',
            cpuEncodeTimeMilliseconds: 0,
            hasGPUTimestamps: false
          }
        }
      ],
      0
    );

    expect(encoding.stats.nodeCount).toBe(1);
    expect(encoding.stats.computePassCount).toBe(0);
    expect(encoding.stats.coalescedComputeNodeCount).toBe(0);
    expect(encoding.canReadGPUTimings).toBe(false);
  });

  test('assumes separate passes for legacy two-argument compute encodings', () => {
    const encoding = new GPUCommandGraphEncoding(
      [
        {
          stats: {
            id: 'first',
            type: 'compute',
            cpuEncodeTimeMilliseconds: 1,
            hasGPUTimestamps: false
          }
        },
        {
          stats: {
            id: 'copy',
            type: 'copy',
            cpuEncodeTimeMilliseconds: 1,
            hasGPUTimestamps: false
          }
        },
        {
          stats: {
            id: 'second',
            type: 'compute',
            cpuEncodeTimeMilliseconds: 1,
            hasGPUTimestamps: false
          }
        }
      ],
      3
    );

    expect(encoding.stats.nodeCount).toBe(3);
    expect(encoding.stats.computePassCount).toBe(2);
    expect(encoding.stats.coalescedComputeNodeCount).toBe(0);
  });

  test('preserves explicitly reported coalesced compute-pass counts', () => {
    const encoding = new GPUCommandGraphEncoding(
      [
        {
          stats: {
            id: 'first',
            type: 'compute',
            cpuEncodeTimeMilliseconds: 1,
            hasGPUTimestamps: false
          }
        },
        {
          stats: {
            id: 'second',
            type: 'compute',
            cpuEncodeTimeMilliseconds: 1,
            hasGPUTimestamps: false
          }
        }
      ],
      2,
      1
    );

    expect(encoding.stats.computePassCount).toBe(1);
    expect(encoding.stats.coalescedComputeNodeCount).toBe(1);
  });
});

describe('GPUCommandGraph asynchronous compilation', () => {
  test('starts independent node compilation concurrently and preserves scheduled order', async () => {
    const device = new NullDevice({id: 'async-compilation-device'});
    Object.defineProperty(device, 'type', {value: 'webgpu'});
    const graph = new GPUCommandGraph(device, {id: 'parallel-async-compilation'});
    const startedNodes: string[] = [];
    let releaseCompilation!: () => void;
    const compilationGate = new Promise<void>(resolve => {
      releaseCompilation = resolve;
    });

    for (const id of ['first', 'second', 'third']) {
      graph.addComputePass({
        id,
        compile: () => ({encode: () => {}}),
        compileAsync: async () => {
          startedNodes.push(id);
          await compilationGate;
          return {encode: () => {}};
        }
      });
    }

    const compilationPromise = graph.compileAsync();
    await Promise.resolve();
    expect(startedNodes).toEqual(['first', 'second', 'third']);

    releaseCompilation();
    const compiled = await compilationPromise;
    expect(compiled.stats.nodeOrder).toEqual(['first', 'second', 'third']);
    compiled.destroy();
    device.destroy();
  });
});

describe('GPUCommandGraph compute-pass coalescing', () => {
  test('coalesces consecutive compute nodes while preserving node order and debug groups', () => {
    const fixture = createComputePassFixture('consecutive-compute-nodes');
    addComputeNode(fixture, 'first');
    addComputeNode(fixture, 'second');
    addComputeNode(fixture, 'third');
    const compiled = fixture.graph.compile();

    try {
      const encoding = compiled.encode(fixture.commandEncoder, {parameters: undefined});

      expect(fixture.computePasses).toHaveLength(1);
      expect(fixture.events).toEqual([
        'begin:first',
        'push:first',
        'encode:first',
        'pop:first',
        'push:second',
        'encode:second',
        'pop:second',
        'push:third',
        'encode:third',
        'pop:third',
        'end:first'
      ]);
      expect(encoding.stats.nodeCount).toBe(3);
      expect(encoding.stats.computePassCount).toBe(1);
      expect(encoding.stats.coalescedComputeNodeCount).toBe(2);
      expect(encoding.stats.nodes.map(node => node.id)).toEqual(['first', 'second', 'third']);
      expect(encoding.stats.timestampedNodeCount).toBe(0);
      expect(encoding.canReadGPUTimings).toBe(false);
    } finally {
      compiled.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('closes shared compute passes before copy and render nodes', () => {
    const fixture = createComputePassFixture('non-compute-boundaries');
    addComputeNode(fixture, 'first');
    addComputeNode(fixture, 'second');
    fixture.graph.addCopyPass({
      id: 'copy',
      compile: () => ({encode: () => fixture.events.push('encode:copy')})
    });
    addComputeNode(fixture, 'third');
    fixture.graph.addRenderPass({
      id: 'render',
      compile: () => ({encode: () => fixture.events.push('encode:render')})
    });
    addComputeNode(fixture, 'fourth');
    const compiled = fixture.graph.compile();

    try {
      const encoding = compiled.encode(fixture.commandEncoder, {parameters: undefined});

      expect(fixture.computePasses.map(computePass => computePass.id)).toEqual([
        'first',
        'third',
        'fourth'
      ]);
      expect(fixture.events.indexOf('end:first')).toBeLessThan(
        fixture.events.indexOf('encode:copy')
      );
      expect(fixture.events.indexOf('end:third')).toBeLessThan(
        fixture.events.indexOf('encode:render')
      );
      expect(fixture.events.at(-1)).toBe('end:fourth');
      expect(encoding.stats.nodeCount).toBe(6);
      expect(encoding.stats.computePassCount).toBe(3);
      expect(encoding.stats.coalescedComputeNodeCount).toBe(1);
    } finally {
      compiled.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('allows callers to retain one compute pass for each node', () => {
    const fixture = createComputePassFixture('explicit-separate-compute-passes');
    addComputeNode(fixture, 'first');
    addComputeNode(fixture, 'second');
    addComputeNode(fixture, 'third');
    const compiled = fixture.graph.compile();

    try {
      const encoding = compiled.encode(fixture.commandEncoder, {
        parameters: undefined,
        coalesceComputePasses: false
      });

      expect(fixture.computePasses.map(computePass => computePass.id)).toEqual([
        'first',
        'second',
        'third'
      ]);
      expect(encoding.stats.computePassCount).toBe(3);
      expect(encoding.stats.coalescedComputeNodeCount).toBe(0);
    } finally {
      compiled.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('preserves per-node GPU timestamps when the command encoder profiles passes', async () => {
    const fixture = createComputePassFixture('profiled-compute-passes');
    fixture.timestampQuerySet = fixture.device.createQuerySet({
      id: 'profiled-compute-timestamps',
      type: 'timestamp',
      count: 6
    });
    const timestamps = [10000000n, 12000000n, 15000000n, 18000000n, 20000000n, 24000000n];
    const clockCorrelation = {
      offsetMilliseconds: -5,
      uncertaintyMilliseconds: 1,
      sampledAtCpuTimeMilliseconds: 30,
      method: 'submission' as const
    };
    vi.spyOn(fixture.timestampQuerySet, 'readResults').mockRejectedValue(
      new Error('Mutable results must not be read')
    );
    fixture.commandEncoder.captureTimestampQuerySet = () => ({
      clockCorrelation,
      readResults: async options => {
        const firstQuery = options?.firstQuery ?? 0;
        return timestamps.slice(
          firstQuery,
          firstQuery + (options?.queryCount ?? timestamps.length)
        );
      }
    });
    vi.spyOn(fixture.commandEncoder, 'getTimeProfilingQuerySet').mockReturnValue(
      fixture.timestampQuerySet
    );
    addComputeNode(fixture, 'first');
    addComputeNode(fixture, 'second');
    addComputeNode(fixture, 'third');
    const compiled = fixture.graph.compile();

    try {
      const encoding = compiled.encode(fixture.commandEncoder, {parameters: undefined});

      expect(fixture.computePasses).toHaveLength(3);
      expect(encoding.stats.computePassCount).toBe(3);
      expect(encoding.stats.coalescedComputeNodeCount).toBe(0);
      expect(encoding.stats.timestampedNodeCount).toBe(3);
      expect(encoding.stats.nodes.every(node => node.hasGPUTimestamps)).toBe(true);
      expect(encoding.canReadGPUTimings).toBe(true);
      const report = await encoding.readTimings();
      expect(report.clockCorrelation).toBe(clockCorrelation);
      expect(report.nodes.every(node => node.operation === 'Test operation')).toBe(true);
      expect(report.nodes.map(node => node.gpuTimeMilliseconds)).toEqual([2, 3, 4]);
      expect(
        report.nodes.map(node => [node.gpuStartTimeMilliseconds, node.gpuEndTimeMilliseconds])
      ).toEqual([
        [10, 12],
        [15, 18],
        [20, 24]
      ]);
      expect(report.gpuStartTimeMilliseconds).toBe(10);
      expect(report.gpuEndTimeMilliseconds).toBe(24);
      expect(report.gpuTimeMilliseconds).toBe(9);
      expect(report.cpuEncodeEndTimeMilliseconds! - report.cpuEncodeStartTimeMilliseconds!).toBe(
        report.cpuEncodeTimeMilliseconds
      );
      for (const node of report.nodes) {
        expect(node.cpuEncodeStartTimeMilliseconds).toBeGreaterThanOrEqual(
          report.cpuEncodeStartTimeMilliseconds!
        );
        expect(node.cpuEncodeEndTimeMilliseconds).toBeLessThanOrEqual(
          report.cpuEncodeEndTimeMilliseconds!
        );
        expect(node.cpuEncodeEndTimeMilliseconds! - node.cpuEncodeStartTimeMilliseconds!).toBe(
          node.cpuEncodeTimeMilliseconds
        );
      }
    } finally {
      compiled.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('disables coalescing when a compute pass unexpectedly provides its own timestamps', () => {
    const fixture = createComputePassFixture('explicit-compute-pass-timestamps');
    fixture.timestampQuerySet = fixture.device.createQuerySet({
      id: 'explicit-compute-timestamps',
      type: 'timestamp',
      count: 4
    });
    addComputeNode(fixture, 'first');
    addComputeNode(fixture, 'second');
    const compiled = fixture.graph.compile();

    try {
      const encoding = compiled.encode(fixture.commandEncoder, {parameters: undefined});

      expect(fixture.computePasses).toHaveLength(2);
      expect(encoding.stats.computePassCount).toBe(2);
      expect(encoding.stats.coalescedComputeNodeCount).toBe(0);
      expect(encoding.stats.timestampedNodeCount).toBe(2);
    } finally {
      compiled.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('closes an active pass and debug group when a compute node throws', () => {
    const fixture = createComputePassFixture('failed-compute-node');
    addComputeNode(fixture, 'first');
    addComputeNode(fixture, 'second', () => {
      throw new Error('intentional compute-node failure');
    });
    addComputeNode(fixture, 'third');
    const compiled = fixture.graph.compile();

    try {
      expect(() => compiled.encode(fixture.commandEncoder, {parameters: undefined})).toThrow(
        'intentional compute-node failure'
      );
      expect(fixture.computePasses).toHaveLength(1);
      expect(fixture.events.at(-2)).toBe('pop:second');
      expect(fixture.events.at(-1)).toBe('end:first');
      expect(fixture.events).not.toContain('encode:third');
    } finally {
      compiled.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('does not create a physical compute pass for a graph without compute nodes', () => {
    const fixture = createComputePassFixture('copy-only-graph');
    fixture.graph.addCopyPass({
      id: 'copy',
      compile: () => ({encode: () => fixture.events.push('encode:copy')})
    });
    const compiled = fixture.graph.compile();

    try {
      const encoding = compiled.encode(fixture.commandEncoder, {parameters: undefined});

      expect(fixture.computePasses).toHaveLength(0);
      expect(encoding.stats.computePassCount).toBe(0);
      expect(encoding.stats.coalescedComputeNodeCount).toBe(0);
    } finally {
      compiled.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('skips CPU-conditional nodes before opening a pass and reports the decision', () => {
    const fixture = createComputePassFixture('cpu-conditional-node');
    let enabled = false;
    fixture.graph.addComputePass({
      id: 'optional-compute',
      condition: {id: 'feature-enabled', source: 'cpu', evaluate: () => enabled},
      compile: () => ({encode: () => fixture.events.push('encode:optional-compute')})
    });
    const compiled = fixture.graph.compile();

    try {
      const encoding = compiled.encode(fixture.commandEncoder, {parameters: undefined});

      expect(fixture.computePasses).toHaveLength(0);
      expect(encoding.stats.nodeCount).toBe(0);
      expect(encoding.stats.skippedNodeCount).toBe(1);
      expect(encoding.stats.nodes[0].condition).toEqual({
        id: 'feature-enabled',
        source: 'cpu',
        outcome: 'skipped'
      });
      expect(compiled.preflight.conditionalNodeCount).toBe(1);

      enabled = true;
      const enabledEncoding = compiled.encode(fixture.commandEncoder, {parameters: undefined});
      expect(fixture.computePasses).toHaveLength(1);
      expect(enabledEncoding.stats.nodeCount).toBe(1);
      expect(enabledEncoding.stats.skippedNodeCount).toBe(0);
      expect(enabledEncoding.stats.nodes[0].condition?.outcome).toBe('executed');
    } finally {
      compiled.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('redirects one GPU-conditional compute dispatch to its indirect command', () => {
    const fixture = createComputePassFixture('gpu-conditional-node');
    const indirectBuffer = fixture.device.createBuffer({
      id: 'conditional-dispatch',
      byteLength: 12,
      usage: Buffer.INDIRECT
    });
    const indirectHandle = fixture.graph.importBuffer(
      {id: 'conditional-dispatch', byteLength: 12, usage: Buffer.INDIRECT},
      indirectBuffer
    );
    fixture.graph.addComputePass({
      id: 'conditional-compute',
      condition: {
        id: 'gpu-has-work',
        source: 'gpu',
        mode: 'indirect',
        buffer: indirectHandle
      },
      compile: () => ({
        encode: ({computePass}) => {
          fixture.events.push('encode:conditional-compute');
          computePass.dispatch(128, 1, 1);
        }
      })
    });
    const compiled = fixture.graph.compile();

    try {
      const encoding = compiled.encode(fixture.commandEncoder, {parameters: undefined});

      expect(fixture.events).toContain('dispatch-indirect:conditional-dispatch:0');
      expect(fixture.events).not.toContain('dispatch:128:1:1');
      expect(encoding.stats.nodes[0].condition?.outcome).toBe('gpu-resolved');
      expect(compiled.preflight.nodes[0].condition).toEqual({
        id: 'gpu-has-work',
        source: 'gpu',
        mode: 'indirect',
        bufferId: 'conditional-dispatch',
        byteOffset: 0
      });
    } finally {
      compiled.destroy();
      indirectBuffer.destroy();
      destroyComputePassFixture(fixture);
    }
  });

  test('rejects ambiguous conditional contracts before compilation', () => {
    const fixture = createComputePassFixture('invalid-conditional-node');
    const indirectBuffer = fixture.device.createBuffer({
      id: 'short-dispatch',
      byteLength: 12,
      usage: Buffer.INDIRECT
    });
    const indirectHandle = fixture.graph.importBuffer(
      {id: 'short-dispatch', byteLength: 12, usage: Buffer.INDIRECT},
      indirectBuffer
    );

    expect(() =>
      fixture.graph.addComputePass({
        id: 'out-of-range-condition',
        condition: {
          id: 'bad-offset',
          source: 'gpu',
          mode: 'indirect',
          buffer: indirectHandle,
          byteOffset: 4
        },
        compile: () => ({encode: () => {}})
      })
    ).toThrow('indirect command exceeds buffer');
    expect(() =>
      fixture.graph.addCopyPass({
        id: 'conditional-publication',
        condition: {id: 'optional-result', source: 'cpu', evaluate: () => true},
        publication: {id: 'result-ready', completeness: 'complete'},
        compile: () => ({encode: () => {}})
      })
    ).toThrow('cannot combine conditional execution with a publication boundary');

    indirectBuffer.destroy();
    destroyComputePassFixture(fixture);
  });
});

class RecordingComputePass extends ComputePass {
  private readonly events: string[];
  private readonly debugGroups: string[] = [];

  constructor(device: NullDevice, props: ComputePassProps, events: string[]) {
    super(device, props);
    this.events = events;
  }

  override end(): void {
    this.events.push(`end:${this.id}`);
    this.destroy();
  }

  override setPipeline(_pipeline: ComputePipeline): void {}

  override setBindings(_bindings: Bindings | BindingsByGroup): void {}

  override dispatch(x: number, y = 1, z = 1): void {
    this.events.push(`dispatch:${x}:${y}:${z}`);
  }

  override dispatchIndirect(indirectBuffer: Buffer, indirectOffset = 0): void {
    this.events.push(`dispatch-indirect:${indirectBuffer.id}:${indirectOffset}`);
  }

  override pushDebugGroup(groupLabel: string): void {
    this.debugGroups.push(groupLabel);
    this.events.push(`push:${groupLabel}`);
  }

  override popDebugGroup(): void {
    this.events.push(`pop:${this.debugGroups.pop()}`);
  }

  override insertDebugMarker(_markerLabel: string): void {}
}

function createComputePassFixture(identifier: string): ComputePassFixture {
  const device = new NullDevice({id: `${identifier}-device`});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  const fixture: ComputePassFixture = {
    device,
    graph: new GPUCommandGraph(device, {id: identifier}),
    commandEncoder: device.createCommandEncoder({id: `${identifier}-encoder`}),
    computePasses: [],
    events: []
  };

  vi.spyOn(fixture.commandEncoder, 'beginComputePass').mockImplementation((props = {}) => {
    const beginTimestampIndex = fixture.computePasses.length * 2;
    const computePass = new RecordingComputePass(
      fixture.device,
      {
        ...props,
        ...(fixture.timestampQuerySet
          ? {
              timestampQuerySet: fixture.timestampQuerySet,
              beginTimestampIndex,
              endTimestampIndex: beginTimestampIndex + 1
            }
          : {})
      },
      fixture.events
    );
    fixture.computePasses.push(computePass);
    fixture.events.push(`begin:${computePass.id}`);
    return computePass;
  });

  return fixture;
}

function addComputeNode(
  fixture: ComputePassFixture,
  identifier: string,
  encode?: () => void
): void {
  fixture.graph.addComputePass({
    id: identifier,
    workload: {operation: 'Test operation'},
    compile: () => ({
      encode: () => {
        fixture.events.push(`encode:${identifier}`);
        encode?.();
      }
    })
  });
}

function destroyComputePassFixture(fixture: ComputePassFixture): void {
  fixture.timestampQuerySet?.destroy();
  fixture.commandEncoder.destroy();
  fixture.device.destroy();
}

test('command graph owns contributions through abandonment, compilation and compilation failure', async () => {
  const device = new NullDevice({});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  const result = {name: 'contributed-results'};
  const abandon = vi.fn();
  const release = vi.fn();
  const fail = vi.fn();
  const contribute = (destroy: () => void) => ({
    [gpuCommandGraphContribution]: () => ({result, destroy})
  });
  try {
    {
      using graph = new GPUCommandGraph(device);
      const definition = contribute(abandon);
      expect(graph.add(definition, {id: 'result'})).toBe(graph);
      expect(graph.getContribution<typeof result>('result')).toBe(result);
      expect(graph.getContribution('result', definition).name).toBe(result.name);
      expect(() => graph.getContribution('result', contribute(abandon))).toThrow(
        /different contributor/
      );
      expect(abandon).not.toHaveBeenCalled();
    }
    expect(abandon).toHaveBeenCalledOnce();

    const graph = new GPUCommandGraph(device);
    graph.add(contribute(release), {id: 'result'});
    const compilation = graph.compileAsync();
    graph.destroy();
    expect(release).not.toHaveBeenCalled();
    const compiled = await compilation;
    expect(release).not.toHaveBeenCalled();
    compiled.destroy();
    compiled.destroy();
    expect(release).toHaveBeenCalledOnce();

    using failing = new GPUCommandGraph(device);
    failing.add(contribute(fail), {id: 'result'});
    expect(
      failing.add({
        id: 'fail-to-compile',
        type: 'copy',
        compile: () => {
          throw new Error('compile failed');
        }
      })
    ).toBe(failing);
    expect(() => failing.compile()).toThrow('compile failed');
    expect(fail).toHaveBeenCalledOnce();
  } finally {
    device.destroy();
  }
});
