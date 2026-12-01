// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import type {GPUGraphScope} from '../../src/gpu-core/gpu-graph-scope';
import {GPUGraphCompiler} from '../../src/gpu-core/gpu-graph-compiler';
import {
  GPUGraphScalarLiteral,
  gpuScalarLiteral
} from '../../src/gpu-core/gpu-semantic-state-operation';
import {GPUGraphVectorMADD} from '../../src/gpu-core/gpu-semantic-vector-operation';
import {NullDevice} from '@luma.gl/core/test-utils';
import {describe, expect, test} from 'vitest';

describe('GPUGraphCompiler command lowering', () => {
  test('lowers nested runtime predicates without conditioning compiler support nodes', () => {
    const device = createWebGPUDevice('nested-predicate-program-device');
    const program = new GPUGraph({id: 'nested-predicate-program'});
    const outerPredicate = program.compiler.scalar('outer-predicate', 'uint32');
    const innerPredicate = program.compiler.scalar('inner-predicate', 'uint32');
    const output = program.compiler.scalar('output', 'float32');

    program
      .add([
        new GPUGraphScalarLiteral({output: outerPredicate, value: 1}),
        new GPUGraphScalarLiteral({output: innerPredicate, value: 1})
      ])
      .if(
        {id: 'outer-active', source: 'gpu', value: outerPredicate},
        scope =>
          scope.if(
            {id: 'inner-active', source: 'gpu', value: innerPredicate},
            branch =>
              branch.add(new GPUGraphScalarLiteral({id: 'conditional-write', output, value: 2})),
            {id: 'inner-condition'}
          ),
        {id: 'outer-condition'}
      );

    try {
      const compilation = new GPUGraphCompiler(device).compile(program);
      expect(compilation.lowering.nodes.map(node => node.nodeId)).toContain('conditional-write');
    } finally {
      device.destroy();
    }
  });

  test('gives repeated unrolled command nodes unique identifiers', () => {
    const device = createWebGPUDevice('unrolled-program-device');
    const program = new GPUGraph({id: 'unrolled-program'});
    const output = program.compiler.scalar('output', 'float32');
    program.loop({id: 'bounded-loop', maximumIterations: 3}, scope =>
      scope.add(new GPUGraphScalarLiteral({id: 'loop-write', output, value: 1}))
    );

    try {
      const compilation = new GPUGraphCompiler(device).compile(program);
      expect(compilation.lowering.nodes.map(node => node.nodeId)).toEqual([
        'loop-write',
        'loop-write-iteration-1',
        'loop-write-iteration-2'
      ]);
    } finally {
      device.destroy();
    }
  });

  test('captures a body once, seals it, and chains on the enclosing graph', () => {
    const graph = new GPUGraph();
    const predicate = {
      id: 'active',
      source: 'gpu' as const,
      value: graph.compiler.scalar('active', 'uint32')
    };
    let capturedScope: GPUGraphScope | undefined;
    let authoringCalls = 0;
    expect(
      graph.if(
        predicate,
        scope => {
          capturedScope = scope;
          authoringCalls++;
          return scope.loop({id: 'child', maximumIterations: 2}, child =>
            child.add(gpuScalarLiteral, {id: 'clear', output: predicate.value, value: 0})
          );
        },
        {id: 'branch'}
      )
    ).toBe(graph);

    expect(authoringCalls).toBe(1);
    expect(capturedScope?.id).toBe('branch');
    expect(graph.operationTree[0]).toMatchObject({
      id: 'branch',
      children: [{id: 'child', children: [{id: 'clear'}]}]
    });
    expect(() => capturedScope?.add(gpuScalarLiteral, {output: predicate.value, value: 1})).toThrow(
      /scope is already captured/
    );
    expect(() => graph.loop({maximumIterations: 1}, () => graph)).toThrow(
      /body must return the scope it receives/
    );
    expect(graph.operations).toHaveLength(1);
  });

  test('emits no dispatch declaration for an empty vector operation', () => {
    const device = createWebGPUDevice('empty-vector-program-device');
    const program = new GPUGraph({id: 'empty-vector-program'});
    const input = program.compiler.vector('input', 'float32', 0);
    const addend = program.compiler.vector('addend', 'float32', 0);
    const output = program.compiler.vector('output', 'float32', 0);
    const scale = program.compiler.scalar('scale', 'float32');
    program.add(new GPUGraphVectorMADD({input, scale, addend, output}));

    try {
      const compilation = new GPUGraphCompiler(device).compile(program);
      expect(compilation.lowering.nodes).toHaveLength(0);
    } finally {
      device.destroy();
    }
  });
});

function createWebGPUDevice(id: string): NullDevice {
  const device = new NullDevice({id});
  Object.defineProperty(device, 'type', {value: 'webgpu'});
  return device;
}
