// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {gpuIf, gpuLoop} from '../../src/gpu-core/gpu-control-flow-operation';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {GPUGraphCompiler} from '../../src/gpu-core/gpu-graph-compiler';
import {GPUGraphScalarLiteral} from '../../src/gpu-core/gpu-semantic-state-operation';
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

    program.add([
      new GPUGraphScalarLiteral({output: outerPredicate, value: 1}),
      new GPUGraphScalarLiteral({output: innerPredicate, value: 1}),
      gpuIf.bind({
        id: 'outer-condition',
        predicate: {id: 'outer-active', source: 'gpu', value: outerPredicate},
        body: gpuIf.bind({
          id: 'inner-condition',
          predicate: {id: 'inner-active', source: 'gpu', value: innerPredicate},
          body: new GPUGraphScalarLiteral({id: 'conditional-write', output, value: 2})
        })
      })
    ]);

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
    program.add(
      gpuLoop.bind({
        id: 'bounded-loop',
        maximumIterations: 3,
        body: new GPUGraphScalarLiteral({id: 'loop-write', output, value: 1})
      })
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
