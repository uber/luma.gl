// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {gpuGraphOperationConfiguration} from '../../src/gpu-core/gpu-operation-definition';
import {Buffer} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUVector} from '@luma.gl/graph/gpu-data';
import {GPUGraph, GPUGraphCompiler, gpuUpload} from '@luma.gl/graph/gpu-graph';
import {
  GPUGraphAlgorithmsData,
  gpuGraphTopology,
  gpuCoreNumber,
  gpuLocalClusteringCoefficient,
  gpuModularity,
  gpuOptimizeModularity
} from '@luma.gl/graph/gpu-graph-algorithms';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {expect, expectTypeOf, test, vi} from 'vitest';

async function read(vector: GPUVector<'uint32' | 'float32'>) {
  const chunk = vector.data[0];
  const bytes = await chunk.buffer.readAsync(chunk.byteOffset, chunk.length * 4);
  const ArrayType = vector.format === 'uint32' ? Uint32Array : Float32Array;
  return Array.from(new ArrayType(bytes.buffer, bytes.byteOffset, chunk.length));
}

test('one topology supplies cores, triangles and an optimized partition scored from original edges', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const unsigned = (values: number[]) =>
    new GPUVector({
      type: 'buffer',
      format: 'uint32',
      length: values.length,
      ownsBuffer: true,
      buffer: device.createBuffer({
        data: new Uint32Array(values),
        usage: Buffer.STORAGE | Buffer.COPY_SRC
      })
    });
  using sources = unsigned([0, 1, 2, 3]);
  using targets = unsigned([1, 2, 0, 4]);
  using triangles = unsigned([0, 0, 0, 0, 0, 0]);
  const graph = new GPUGraphAlgorithmsData({
    vertexCount: 6,
    directed: false,
    sourceVertices: sources,
    targetVertices: targets
  });
  using commands = new GPUCommandGraph(device);
  commands.add(gpuGraphTopology, {id: 'topology', graph});
  const topology = commands.getContribution('topology', gpuGraphTopology);
  commands.add(gpuCoreNumber, {id: 'cores', topology, degeneracy: true, iterations: 4});
  commands.add(gpuLocalClusteringCoefficient, {id: 'clustering', topology, triangles});
  commands.add(gpuOptimizeModularity, {id: 'partition', topology, valid: true, iterations: 6});
  const partition = commands.getContribution('partition', gpuOptimizeModularity);
  commands.add(gpuModularity, {
    id: 'score',
    graph,
    communities: partition.output,
    communityContributions: true,
    valid: true
  });
  const score = commands.getContribution('score', gpuModularity);
  const cores = commands.getContribution('cores', gpuCoreNumber);
  const clustering = commands.getContribution('clustering', gpuLocalClusteringCoefficient);
  expectTypeOf(cores.output).toEqualTypeOf<GPUVector<'uint32'>>();
  expectTypeOf(score.output).toEqualTypeOf<GPUVector<'float32'>>();
  expect(cores.converged).toBeUndefined();
  expect(clustering.triangles).toBe(triangles);
  const owned = vi.spyOn(cores.output, 'destroy');
  const borrowed = vi.spyOn(triangles, 'destroy');
  {
    using compiled = commands.compile();
    const encoder = device.createCommandEncoder();
    try {
      compiled.encode(encoder, {parameters: undefined});
      device.submit(encoder.finish());
    } finally {
      encoder.destroy();
    }
    expect(await read(cores.output)).toEqual([2, 2, 2, 1, 1, 0]);
    expect(await read(cores.degeneracy!)).toEqual([2]);
    expect(await read(clustering.output)).toEqual([1, 1, 1, 0, 0, 0]);
    expect(await read(triangles)).toEqual([1, 1, 1, 0, 0, 0]);
    expect(await read(partition.valid!)).toEqual([1]);
    expect(await read(score.valid!)).toEqual([1]);
    const [optimizedScore] = await read(partition.modularity);
    expect(optimizedScore).toBeCloseTo(0.375);
    expect((await read(score.output))[0]).toBeCloseTo(optimizedScore);
    expect(
      (await read(score.communityContributions!)).reduce((sum, term) => sum + term, 0)
    ).toBeCloseTo(optimizedScore);
  }
  expect(owned).toHaveBeenCalledOnce();
  expect(borrowed).not.toHaveBeenCalled();
});

test('named modularity scores weighted CSR slots with an optional mask and retained diagnostics', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const graph = new GPUGraph();
  for (const [output, values] of Object.entries({
    offsets: [0, 2, 2, 3, 3],
    neighbors: [1, 2, 3],
    communities: [0, 0, 2, 2],
    include: [1, 0, 1]
  }))
    graph.add(gpuUpload, {output, format: 'uint32', data: new Uint32Array(values)});
  graph.add(gpuUpload, {output: 'weights', format: 'float32', data: new Float32Array([1, 9, 3])});
  const scoring = gpuModularity[gpuGraphOperationConfiguration]({
    offsets: 'offsets',
    neighbors: 'neighbors',
    communities: 'communities',
    weights: 'weights',
    adjacencyMask: 'include',
    directed: false,
    output: 'quality',
    valid: 'valid',
    communityContributions: 'terms'
  });
  // The compiler unrolls this bounded loop. Both scores need their own scratch.
  const repeated = graph.clone();
  repeated.compiler.vector('quality', 'float32', 1);
  repeated.compiler.vector('valid', 'uint32', 1);
  repeated.compiler.vector('terms', 'float32', 4);
  repeated.loop({maximumIterations: 2}, scope => scope.add(scoring));
  const compilation = new GPUGraphCompiler(device).compile(repeated);
  try {
    const expansions = compilation.lowering.nodes.filter(node =>
      node.nodeId.includes('expand-csr')
    );
    expect(expansions).toHaveLength(2);
    expect(expansions[0].nodeId).not.toBe(expansions[1].nodeId);
  } finally {
    compilation.graph.destroy();
  }
  graph.add(scoring);
  using program = graph.compile<{
    quality: GPUVector<'float32'>;
    valid: GPUVector<'uint32'>;
    terms: GPUVector<'float32'>;
  }>(device, {outputs: ['quality', 'valid', 'terms']});
  const outputs = await program.run({});
  try {
    expect(await read(outputs.quality)).toEqual([0.375]);
    expect(await read(outputs.terms)).toEqual([0.1875, 0, 0.1875, 0]);
    expect(await read(outputs.valid)).toEqual([1]);
  } finally {
    for (const vector of Object.values(outputs)) vector.destroy();
  }
});
