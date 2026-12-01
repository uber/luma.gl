// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUCommandGraph} from '../../src/gpu-core/gpu-command-graph';
import {GPUCompaction} from '../../src/gpu-core/gpu-compaction';
import {
  GPUGraphAlgorithmsData,
  gpuGraphTopology,
  gpuBreadthFirstSearch,
  gpuPageRank,
  gpuVertexDegree,
  gpuConnectedComponents,
  gpuLabelPropagation,
  type GPUVertexDegreeResult,
  type GPUConnectedComponentsResult,
  type GPULabelPropagationResult,
  type GPUPageRankResult,
  type GPUBreadthFirstSearchResult,
  GPUGraphAlgorithmsBreadthFirstSearch,
  GPUGraphAlgorithmsTopology,
  type GPUGraphAlgorithmsAdjacency,
  type GPUGraphAlgorithmsBreadthFirstSearchDirection
} from '@luma.gl/graph/gpu-graph-algorithms';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {expect, it, vi} from 'vitest';
import {
  addGPUGraphAlgorithmsBreadthFirstSearchToGraphWithDispatchLimit,
  getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout
} from '../../src/gpu-graph-algorithms/gpu-graph-breadth-first-search-internals';

const UNREACHABLE_VERTEX = 0xffffffff;

type ScalarFormat = 'uint32' | 'float32';

type SearchScenario = {
  name: string;
  vertexCount: number;
  sourceChunks: number[][];
  targetChunks: number[][];
  seedChunks: number[][];
  weightChunks?: number[][];
  directed?: boolean;
  reverse?: boolean;
  direction?: GPUGraphAlgorithmsBreadthFirstSearchDirection;
  maxDepth?: number;
  activeSeedCount?: number;
  activeDepth?: number;
  mask?: boolean;
  capacity?: number;
  reverseCapacity?: number;
  maximumWorkgroups?: number;
  byteOffset?: number;
  assertNoScratch?: boolean;
};

type ExpectedSearch = {
  distances: number[];
  predecessors: number[];
  mask: number[];
  invalidEdgeCount: number;
  forwardCount: number;
  reverseCount: number;
  forwardOverflow: boolean;
  reverseOverflow: boolean;
  requiredOverflow: boolean;
};

type SearchExecutionFixture = {
  device: Device;
  buffers: Buffer[];
  vectors: GPUVector[];
  graph: GPUGraphAlgorithmsData;
  topology: GPUGraphAlgorithmsTopology;
  search: GPUGraphAlgorithmsBreadthFirstSearch;
  commandGraph: GPUCommandGraph;
  compiled?: ReturnType<GPUCommandGraph['compile']>;
};

const searchScenarios: SearchScenario[] = [
  {
    name: 'empty graphs preserve zero-length caller-owned shortest-path outputs',
    vertexCount: 0,
    sourceChunks: [],
    targetChunks: [],
    seedChunks: [],
    capacity: 0
  },
  {
    name: 'isolated vertices retain unreachable sentinels around a valid root',
    vertexCount: 6,
    sourceChunks: [[], []],
    targetChunks: [[], []],
    seedChunks: [[2], []],
    capacity: 0,
    maxDepth: 3
  },
  {
    name: 'directed chains publish exact hop distances, predecessors, and source-aligned masks',
    vertexCount: 6,
    sourceChunks: [[0, 1], [], [2, 3]],
    targetChunks: [[1, 2], [], [3, 4]],
    seedChunks: [[0]],
    maxDepth: 4,
    assertNoScratch: true
  },
  {
    name: 'diamond ties select the lowest predecessor despite shuffled duplicate CSR edges',
    vertexCount: 5,
    sourceChunks: [[0, 0], [], [2, 1, 1]],
    targetChunks: [[2, 1], [], [3, 3, 3]],
    seedChunks: [[0]],
    maxDepth: 3
  },
  {
    name: 'multiple chunked seeds retain roots and deterministic shared-descendant ties',
    vertexCount: 6,
    sourceChunks: [[4, 1], [], [3, 0]],
    targetChunks: [[3, 3], [], [2, 2]],
    seedChunks: [[4, 1], [], [99, 4]],
    maxDepth: 3
  },
  {
    name: 'cycles, duplicate edges, self-loops, and disconnected vertices remain stable',
    vertexCount: 7,
    sourceChunks: [[0, 1, 1], [], [2, 2, 3]],
    targetChunks: [[1, 2, 2], [], [0, 2, 4]],
    seedChunks: [[0]],
    maxDepth: 6,
    mask: false
  },
  {
    name: 'incoming traversal follows reversed directed CSR and stable predecessor IDs',
    vertexCount: 6,
    sourceChunks: [[0, 1], [], [1, 4]],
    targetChunks: [[2, 2], [], [3, 3]],
    seedChunks: [[3]],
    reverse: true,
    direction: 'incoming',
    maxDepth: 3
  },
  {
    name: 'bidirectional traversal merges incoming and outgoing deterministic predecessor ties',
    vertexCount: 6,
    sourceChunks: [[0, 3], [], [2, 4]],
    targetChunks: [[2, 0], [], [4, 1]],
    seedChunks: [[0]],
    reverse: true,
    direction: 'both',
    maxDepth: 3,
    activeDepth: 3
  },
  {
    name: 'weighted undirected incoming traversal reuses symmetrized forward adjacency',
    vertexCount: 5,
    sourceChunks: [[0, 2], [], [2, 3]],
    targetChunks: [[1, 1], [], [3, 3]],
    weightChunks: [[0.5, 2], [], [4, 8]],
    seedChunks: [[3]],
    directed: false,
    direction: 'incoming',
    maxDepth: 4
  },
  {
    name: 'undirected bidirectional traversal evaluates forward adjacency only once',
    vertexCount: 5,
    sourceChunks: [[0, 1, 2]],
    targetChunks: [[1, 2, 3]],
    seedChunks: [[2]],
    directed: false,
    direction: 'both',
    maxDepth: 2
  },
  {
    name: 'zero maximum depth publishes roots without following graph edges',
    vertexCount: 4,
    sourceChunks: [[0, 1]],
    targetChunks: [[1, 2]],
    seedChunks: [[0, 3]],
    maxDepth: 0
  },
  {
    name: 'bounded traversal leaves vertices beyond the maximum hop unreachable',
    vertexCount: 5,
    sourceChunks: [[0, 1, 2]],
    targetChunks: [[1, 2, 3]],
    seedChunks: [[0]],
    maxDepth: 1
  },
  {
    name: 'dynamic seed count selects only the leading global rows across seed chunks',
    vertexCount: 6,
    sourceChunks: [[0, 4, 5]],
    targetChunks: [[1, 3, 2]],
    seedChunks: [[0, 4], [], [5]],
    activeSeedCount: 1,
    maxDepth: 2,
    activeDepth: 1
  },
  {
    name: 'zero dynamic seed count resets every distance, predecessor, and mask',
    vertexCount: 4,
    sourceChunks: [[0, 1]],
    targetChunks: [[1, 2]],
    seedChunks: [[0, 2]],
    activeSeedCount: 0,
    maxDepth: 3,
    activeDepth: 2
  },
  {
    name: 'dynamic hop counts larger than compiled maximum are safely clamped',
    vertexCount: 5,
    sourceChunks: [[0, 1, 2, 3]],
    targetChunks: [[1, 2, 3, 4]],
    seedChunks: [[0]],
    maxDepth: 2,
    activeDepth: 99
  },
  {
    name: 'invalid graph endpoints and invalid seed IDs are ignored without losing valid paths',
    vertexCount: 5,
    sourceChunks: [[0, 9], [], [2, 3, 4]],
    targetChunks: [[1, 2], [], [7, 4, 4]],
    seedChunks: [[99, 0], [], [UNREACHABLE_VERTEX, 3]],
    maxDepth: 2
  },
  {
    name: 'outgoing adjacency overflow fails closed, including otherwise valid roots',
    vertexCount: 4,
    sourceChunks: [[0, 1, 2]],
    targetChunks: [[1, 2, 3]],
    seedChunks: [[0]],
    capacity: 1,
    maxDepth: 3
  },
  {
    name: 'incoming adjacency overflow fails closed without publishing partial paths',
    vertexCount: 4,
    sourceChunks: [[0, 1, 2]],
    targetChunks: [[1, 2, 3]],
    seedChunks: [[3]],
    reverse: true,
    reverseCapacity: 0,
    direction: 'incoming',
    maxDepth: 3
  },
  {
    name: 'outgoing traversal ignores overflow from unused reverse adjacency',
    vertexCount: 4,
    sourceChunks: [[0, 1, 2]],
    targetChunks: [[1, 2, 3]],
    seedChunks: [[0]],
    reverse: true,
    reverseCapacity: 0,
    direction: 'outgoing',
    maxDepth: 3
  },
  {
    name: 'incoming traversal ignores overflow from unused forward adjacency',
    vertexCount: 4,
    sourceChunks: [[0, 1, 2]],
    targetChunks: [[1, 2, 3]],
    seedChunks: [[3]],
    reverse: true,
    capacity: 0,
    direction: 'incoming',
    maxDepth: 3
  },
  {
    name: 'bidirectional traversal fails closed when either required adjacency overflows',
    vertexCount: 4,
    sourceChunks: [[0, 1, 2]],
    targetChunks: [[1, 2, 3]],
    seedChunks: [[1]],
    reverse: true,
    reverseCapacity: 2,
    direction: 'both',
    maxDepth: 2,
    activeDepth: 2
  },
  {
    name: 'non-256-aligned seed, CSR, output, and dynamic control ranges remain correct',
    vertexCount: 5,
    sourceChunks: [[0, 1, 2]],
    targetChunks: [[1, 2, 3]],
    seedChunks: [[0]],
    activeSeedCount: 1,
    activeDepth: 2,
    maxDepth: 3,
    byteOffset: 4
  },
  {
    name: 'bounded 3D dispatch reaches the final seed and final source vertex of 1025 rows',
    vertexCount: 1025,
    sourceChunks: [[1024]],
    targetChunks: [[512]],
    seedChunks: [Array.from({length: 1025}, (_, seedIndex) => (seedIndex === 1024 ? 1024 : 2000))],
    maxDepth: 1,
    maximumWorkgroups: 2
  }
];

it('shares one CSR build across analytics, traversal, and a separately compiled ranking stage', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const buffers: Buffer[] = [];
  const vectors: GPUVector[] = [];
  const commandGraph = new GPUCommandGraph(device);
  const createInput = (name: string, chunks: number[][]) =>
    createInputVector(device, buffers, vectors, name, 'uint32', chunks);
  const createOutput = (name: string, length: number) =>
    createOutputVector(device, buffers, vectors, name, 'uint32', length);
  try {
    const graph = new GPUGraphAlgorithmsData({
      vertexCount: 5,
      sourceVertices: createInput('sources', [[0], [1, 2]]),
      targetVertices: createInput('targets', [[1], [2, 3]])
    });
    commandGraph.add(gpuGraphTopology, {id: 'csr', graph, reverse: true});
    const topology = commandGraph.getContribution<GPUGraphAlgorithmsTopology>('csr');
    commandGraph.add(gpuVertexDegree, {id: 'degree', topology});
    const {output: degrees} = commandGraph.getContribution<GPUVertexDegreeResult>('degree');
    commandGraph.add(gpuConnectedComponents, {id: 'components', topology, iterations: 8});
    const {output: labels} =
      commandGraph.getContribution<GPUConnectedComponentsResult>('components');
    commandGraph.add(gpuLabelPropagation, {
      id: 'communities',
      topology,
      iterations: 8,
      converged: true
    });
    const {output: communities, converged} =
      commandGraph.getContribution<GPULabelPropagationResult>('communities');
    const borrowedPredecessors = createOutput('predecessors', graph.vertexCount);
    commandGraph.add(gpuBreadthFirstSearch, {
      id: 'neighborhood',
      topology,
      seeds: createInput('seeds', [[0]]),
      predecessors: borrowedPredecessors,
      maxDepth: 2
    });
    const {distances, predecessors, mask} =
      commandGraph.getContribution<GPUBreadthFirstSearchResult>('neighborhood');
    expect(predecessors).toBe(borrowedPredecessors);
    using rankingGraph = new GPUCommandGraph(device, {id: 'rank-stage'});
    rankingGraph.add(gpuPageRank, {
      id: 'importance',
      topology,
      damping: 0.5,
      iterations: 1,
      includeResidual: true
    });
    const {output: scores, residual} =
      rankingGraph.getContribution<GPUPageRankResult>('importance');
    const vertexIds = createInput('stable-ids', [[10, 20, 30, 40, 50]]);
    const selected = createOutput('selected', graph.vertexCount);
    const count = createOutput('count', 1);
    commandGraph.add(
      new GPUCompaction({
        input: commandGraph.importGPUVector('stable-ids', vertexIds),
        flags: commandGraph.importGPUVector('reachable', mask),
        output: commandGraph.importGPUVector('selected', selected),
        count: commandGraph.importGPUData('selected-count', count.data[0])
      })
    );
    const compiled = commandGraph.compile();
    using ranking = rankingGraph.compile();
    const encoder = device.createCommandEncoder();
    const readback = device.createBuffer({
      byteLength: 152,
      usage: Buffer.COPY_DST | Buffer.MAP_READ
    });
    const submit = vi.spyOn(device, 'submit');
    try {
      expect(
        compiled.stats.nodeOrder.filter(id => /^csr-(forward|reverse)-initialize$/.test(id))
      ).toEqual(['csr-forward-initialize', 'csr-reverse-initialize']);
      compiled.encode(encoder, {parameters: undefined});
      ranking.encode(encoder, {parameters: undefined});
      let destinationOffset = 0;
      for (const vector of [
        distances,
        predecessors,
        count,
        selected,
        scores,
        residual!,
        degrees,
        labels,
        communities,
        converged!
      ]) {
        const chunk = vector.data[0];
        const size = chunk.length * 4;
        encoder.copyBufferToBuffer({
          sourceBuffer: chunk.buffer instanceof Buffer ? chunk.buffer : chunk.buffer.buffer,
          sourceOffset: chunk.byteOffset,
          destinationBuffer: readback,
          destinationOffset,
          size
        });
        destinationOffset += size;
      }
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      const bytes = await readback.readAsync();
      const integers = new Uint32Array(bytes.buffer, bytes.byteOffset, 16);
      expect(Array.from(integers.slice(0, 5))).toEqual([
        0,
        1,
        2,
        UNREACHABLE_VERTEX,
        UNREACHABLE_VERTEX
      ]);
      expect(Array.from(integers.slice(5, 10))).toEqual([
        UNREACHABLE_VERTEX,
        0,
        1,
        UNREACHABLE_VERTEX,
        UNREACHABLE_VERTEX
      ]);
      expect(Array.from(integers.slice(10, 14))).toEqual([3, 10, 20, 30]);
      const ranks = new Float32Array(bytes.buffer, bytes.byteOffset + 64, 6);
      // One iteration from uniform scores. Vertices 3 and 4 contribute dangling mass.
      for (const [index, expected] of [0.14, 0.24, 0.24, 0.24, 0.14, 0.24].entries()) {
        expect(ranks[index]).toBeCloseTo(expected, 5);
      }
      const analytics = new Uint32Array(bytes.buffer, bytes.byteOffset + 88, 16);
      expect(Array.from(analytics.slice(0, 5))).toEqual([1, 1, 1, 0, 0]);
      expect(Array.from(analytics.slice(5, 10))).toEqual([0, 0, 0, 0, 4]);
      expect(Array.from(analytics.slice(10, 15))).toEqual([0, 0, 0, 0, 4]);
      expect(analytics[15]).toBe(1);
    } finally {
      submit.mockRestore();
      readback.destroy();
      encoder.destroy();
      ranking.destroy();
      compiled.destroy();
    }
    expect(mask.data[0].buffer.destroyed).toBe(true);
    expect(degrees.data[0].buffer.destroyed).toBe(true);
    expect(labels.data[0].buffer.destroyed).toBe(true);
    expect(communities.data[0].buffer.destroyed).toBe(true);
    expect(predecessors.data[0].buffer.destroyed).toBe(false);
    expect(scores.data[0].buffer.destroyed).toBe(true);
    expect(residual!.data[0].buffer.destroyed).toBe(true);
    expect(topology.forward.offsets.data[0].buffer.destroyed).toBe(true);
    expect(buffers.every(buffer => !buffer.destroyed)).toBe(true);
  } finally {
    commandGraph.destroy();
    for (const vector of vectors) vector.destroy();
    for (const buffer of buffers) buffer.destroy();
  }
});

it('GPUGraphAlgorithmsBreadthFirstSearch plans bounded three-dimensional seed and vertex dispatch', () => {
  expect(getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(0, 2)).toEqual({x: 1, y: 1, z: 1});
  expect(getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(512, 2)).toEqual({x: 2, y: 1, z: 1});
  expect(getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(513, 2)).toEqual({x: 2, y: 2, z: 1});
  expect(getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(1025, 2)).toEqual({
    x: 2,
    y: 2,
    z: 2
  });
  expect(() => getGPUGraphAlgorithmsBreadthFirstSearchDispatchLayout(2049, 2)).toThrow(
    /3D dispatch limit/
  );
});

for (const scenario of searchScenarios) {
  it(`GPUGraphAlgorithmsBreadthFirstSearch GPU traversal: ${scenario.name}`, async () => {
    const device = await getWebGPUTestDevice();
    if (!device) {
      return;
    }

    const expected = calculateExpectedSearch(scenario);
    const fixture = createExecutionFixture(device, scenario, expected);
    try {
      compileSearch(fixture, scenario.maximumWorkgroups);
      executeSearch(fixture);
      await assertSearch(fixture, expected);
      expect(
        fixture.search.seeds.data.map(chunk => chunk.length),
        'traversal preserves ordered seed chunks and empty seed batches'
      ).toEqual(scenario.seedChunks.map(chunk => chunk.length));
      if (scenario.assertNoScratch) {
        expect(
          fixture.compiled?.stats.logicalTransientBufferCount,
          'shortest-path traversal adds no frontier or scratch buffers beyond CSR construction'
        ).toBe(3);
      }
    } finally {
      destroyExecutionFixture(fixture);
    }
  });
}

it('GPUGraphAlgorithmsBreadthFirstSearch rereads dynamic seeds, depth, and sources on every encoding', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const original: SearchScenario = {
    name: 'dynamic repeated search',
    vertexCount: 6,
    sourceChunks: [[0, 1], [], [2, 4]],
    targetChunks: [[1, 2], [], [3, 5]],
    seedChunks: [[0, 4], [], [5]],
    reverse: true,
    direction: 'both',
    maxDepth: 3,
    activeSeedCount: 1,
    activeDepth: 1
  };
  const fixture = createExecutionFixture(device, original, calculateExpectedSearch(original));
  const submitSpy = vi.spyOn(device, 'submit');
  const sourceReadbackSpies = [
    ...fixture.graph.sourceVertices.data,
    ...fixture.graph.targetVertices.data,
    ...fixture.search.seeds.data
  ].map(chunk => vi.spyOn(chunk.buffer, 'readAsync'));

  try {
    compileSearch(fixture);
    expect(submitSpy.mock.calls.length, 'topology and search construction never submit').toBe(0);
    expect(
      Boolean(sourceReadbackSpies.every(spy => spy.mock.calls.length === 0)),
      'graph construction and compilation never read source or seed buffers'
    ).toBe(true);
    submitSpy.mockRestore();
    for (const sourceReadbackSpy of sourceReadbackSpies) sourceReadbackSpy.mockRestore();

    executeSearch(fixture);
    await assertSearch(fixture, calculateExpectedSearch(original));

    (fixture.search.seedCount!.data[0].buffer as Buffer).write(Uint32Array.from([2]));
    (fixture.search.activeDepth!.data[0].buffer as Buffer).write(Uint32Array.from([3]));
    const expanded = {...original, activeSeedCount: 2, activeDepth: 3};
    executeSearch(fixture);
    await assertSearch(fixture, calculateExpectedSearch(expanded));

    const sourceBuffer = fixture.graph.sourceVertices.data[0].buffer as Buffer;
    sourceBuffer.write(Uint32Array.from([9, 1]));
    const updated = {...expanded, sourceChunks: [[9, 1], [], [2, 4]]};
    executeSearch(fixture);
    await assertSearch(fixture, calculateExpectedSearch(updated));
    expect(
      fixture.graph.sourceVertices.data[0].buffer,
      'source updates retain the original caller-owned GPUData chunk'
    ).toBe(sourceBuffer);
  } finally {
    submitSpy.mockRestore();
    for (const sourceReadbackSpy of sourceReadbackSpies) sourceReadbackSpy.mockRestore();
    destroyExecutionFixture(fixture);
  }
});

/** Builds complete CPU adjacency before applying deterministic multi-source shortest-hop search. */
function calculateExpectedSearch(scenario: SearchScenario): ExpectedSearch {
  const outgoing = Array.from({length: scenario.vertexCount}, () => [] as number[]);
  const incoming = Array.from({length: scenario.vertexCount}, () => [] as number[]);
  let invalidEdgeCount = 0;

  for (const [chunkIndex, sources] of scenario.sourceChunks.entries()) {
    for (const [rowIndex, source] of sources.entries()) {
      const target = scenario.targetChunks[chunkIndex][rowIndex];
      if (source >= scenario.vertexCount || target >= scenario.vertexCount) {
        invalidEdgeCount++;
        continue;
      }
      outgoing[source].push(target);
      if (scenario.directed === false) {
        if (source !== target) outgoing[target].push(source);
      } else {
        incoming[target].push(source);
      }
    }
  }

  const forwardCount = outgoing.reduce((count, neighbors) => count + neighbors.length, 0);
  const reverseCount = incoming.reduce((count, neighbors) => count + neighbors.length, 0);
  const forwardOverflow = forwardCount > (scenario.capacity ?? forwardCount);
  const reverseOverflow = Boolean(
    scenario.reverse && reverseCount > (scenario.reverseCapacity ?? reverseCount)
  );
  const direction = scenario.direction ?? 'outgoing';
  const requiredOverflow =
    scenario.directed === false || direction === 'outgoing'
      ? forwardOverflow
      : direction === 'incoming'
        ? reverseOverflow
        : forwardOverflow || reverseOverflow;
  const distances = new Array<number>(scenario.vertexCount).fill(UNREACHABLE_VERTEX);
  const predecessors = new Array<number>(scenario.vertexCount).fill(UNREACHABLE_VERTEX);

  if (!requiredOverflow) {
    const seeds = scenario.seedChunks.flat();
    const activeSeedCount = Math.min(scenario.activeSeedCount ?? seeds.length, seeds.length);
    for (let seedIndex = 0; seedIndex < activeSeedCount; seedIndex++) {
      const seed = seeds[seedIndex];
      if (seed < scenario.vertexCount) distances[seed] = 0;
    }

    const depth = Math.min(scenario.maxDepth ?? 1, scenario.activeDepth ?? Number.MAX_SAFE_INTEGER);
    for (let hop = 0; hop < depth; hop++) {
      for (let source = 0; source < scenario.vertexCount; source++) {
        if (distances[source] !== hop) continue;
        const neighbors =
          scenario.directed === false || direction === 'outgoing'
            ? outgoing[source]
            : direction === 'incoming'
              ? incoming[source]
              : [...outgoing[source], ...incoming[source]];
        for (const neighbor of neighbors) {
          const nextDistance = hop + 1;
          if (distances[neighbor] > nextDistance) {
            distances[neighbor] = nextDistance;
            predecessors[neighbor] = source;
          } else if (distances[neighbor] === nextDistance) {
            predecessors[neighbor] = Math.min(predecessors[neighbor], source);
          }
        }
      }
    }
  }

  return {
    distances,
    predecessors,
    mask: distances.map(distance => Number(distance !== UNREACHABLE_VERTEX)),
    invalidEdgeCount,
    forwardCount,
    reverseCount,
    forwardOverflow,
    reverseOverflow,
    requiredOverflow
  };
}

function createExecutionFixture(
  device: Device,
  scenario: SearchScenario,
  expected: ExpectedSearch
): SearchExecutionFixture {
  const buffers: Buffer[] = [];
  const vectors: GPUVector[] = [];
  const sourceVertices = createInputVector(
    device,
    buffers,
    vectors,
    'source-vertices',
    'uint32',
    scenario.sourceChunks
  );
  const targetVertices = createInputVector(
    device,
    buffers,
    vectors,
    'target-vertices',
    'uint32',
    scenario.targetChunks
  );
  const edgeWeights = scenario.weightChunks
    ? createInputVector(
        device,
        buffers,
        vectors,
        'source-weights',
        'float32',
        scenario.weightChunks
      )
    : undefined;
  const graph = new GPUGraphAlgorithmsData({
    vertexCount: scenario.vertexCount,
    sourceVertices,
    targetVertices,
    edgeWeights,
    directed: scenario.directed
  });
  const forward = createOutputAdjacency(
    device,
    buffers,
    vectors,
    'forward',
    scenario.vertexCount,
    scenario.capacity ?? expected.forwardCount,
    Boolean(edgeWeights),
    scenario.byteOffset
  );
  const reverse = scenario.reverse
    ? createOutputAdjacency(
        device,
        buffers,
        vectors,
        'reverse',
        scenario.vertexCount,
        scenario.reverseCapacity ?? expected.reverseCount,
        Boolean(edgeWeights),
        scenario.byteOffset
      )
    : undefined;
  const invalidEdgeCount = createOutputVector(
    device,
    buffers,
    vectors,
    'invalid-edges',
    'uint32',
    1
  );
  const topology = new GPUGraphAlgorithmsTopology({graph, forward, reverse, invalidEdgeCount});
  const seeds = createInputVector(
    device,
    buffers,
    vectors,
    'search-seeds',
    'uint32',
    scenario.seedChunks,
    scenario.byteOffset
  );
  const distances = createOutputVector(
    device,
    buffers,
    vectors,
    'search-distances',
    'uint32',
    scenario.vertexCount,
    scenario.byteOffset
  );
  const predecessors = createOutputVector(
    device,
    buffers,
    vectors,
    'search-predecessors',
    'uint32',
    scenario.vertexCount,
    scenario.byteOffset
  );
  const mask =
    scenario.mask === false
      ? undefined
      : createOutputVector(
          device,
          buffers,
          vectors,
          'search-mask',
          'uint32',
          scenario.vertexCount,
          scenario.byteOffset
        );
  const seedCount =
    scenario.activeSeedCount === undefined
      ? undefined
      : createInputVector(
          device,
          buffers,
          vectors,
          'active-seed-count',
          'uint32',
          [[scenario.activeSeedCount]],
          scenario.byteOffset
        );
  const activeDepth =
    scenario.activeDepth === undefined
      ? undefined
      : createInputVector(
          device,
          buffers,
          vectors,
          'active-search-depth',
          'uint32',
          [[scenario.activeDepth]],
          scenario.byteOffset
        );
  const search = new GPUGraphAlgorithmsBreadthFirstSearch({
    topology,
    seeds,
    seedCount,
    distances,
    predecessors,
    mask,
    maxDepth: scenario.maxDepth,
    activeDepth,
    direction: scenario.direction
  });

  return {
    device,
    buffers,
    vectors,
    graph,
    topology,
    search,
    commandGraph: new GPUCommandGraph(device)
  };
}

function createInputVector<Format extends ScalarFormat>(
  device: Device,
  buffers: Buffer[],
  vectors: GPUVector[],
  name: string,
  format: Format,
  chunks: readonly number[][],
  byteOffset = 0
): GPUVector<Format> {
  const data = chunks.map((chunk, chunkIndex) => {
    const values = format === 'float32' ? Float32Array.from(chunk) : Uint32Array.from(chunk);
    const buffer = device.createBuffer({
      id: `${name}-chunk-${chunkIndex}`,
      byteLength: byteOffset + Math.max(values.length, 1) * Uint32Array.BYTES_PER_ELEMENT,
      usage: Buffer.STORAGE | Buffer.COPY_DST
    });
    if (values.length > 0) buffer.write(values, byteOffset);
    buffers.push(buffer);
    return new GPUData<Format>({
      buffer,
      format,
      length: values.length,
      byteOffset,
      ownsBuffer: false
    });
  });
  const vector = new GPUVector<Format>({type: 'data', name, format, data, ownsData: false});
  vectors.push(vector);
  return vector;
}

function createOutputAdjacency(
  device: Device,
  buffers: Buffer[],
  vectors: GPUVector[],
  name: string,
  vertexCount: number,
  capacity: number,
  weighted: boolean,
  byteOffset = 0
): GPUGraphAlgorithmsAdjacency {
  return {
    offsets: createOutputVector(
      device,
      buffers,
      vectors,
      `${name}-offsets`,
      'uint32',
      vertexCount + 1,
      byteOffset
    ),
    neighbors: createOutputVector(
      device,
      buffers,
      vectors,
      `${name}-neighbors`,
      'uint32',
      capacity
    ),
    edgeIds: createOutputVector(device, buffers, vectors, `${name}-edge-ids`, 'uint32', capacity),
    edgeWeights: weighted
      ? createOutputVector(device, buffers, vectors, `${name}-weights`, 'float32', capacity)
      : undefined,
    count: createOutputVector(device, buffers, vectors, `${name}-count`, 'uint32', 1),
    overflow: createOutputVector(device, buffers, vectors, `${name}-overflow`, 'uint32', 1)
  };
}

function createOutputVector<Format extends ScalarFormat>(
  device: Device,
  buffers: Buffer[],
  vectors: GPUVector[],
  name: string,
  format: Format,
  length: number,
  byteOffset = 0
): GPUVector<Format> {
  const buffer = device.createBuffer({
    id: name,
    byteLength: byteOffset + Math.max(length, 1) * Uint32Array.BYTES_PER_ELEMENT,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  buffers.push(buffer);
  const vector = new GPUVector<Format>({
    type: 'buffer',
    name,
    format,
    buffer,
    length,
    byteOffset,
    ownsBuffer: false
  });
  vectors.push(vector);
  return vector;
}

function compileSearch(fixture: SearchExecutionFixture, maximumWorkgroups?: number): void {
  fixture.topology.addToGraph(fixture.commandGraph);
  if (maximumWorkgroups === undefined) {
    fixture.search.addToGraph(fixture.commandGraph);
  } else {
    addGPUGraphAlgorithmsBreadthFirstSearchToGraphWithDispatchLimit(
      fixture.search,
      fixture.commandGraph,
      maximumWorkgroups
    );
  }
  fixture.compiled = fixture.commandGraph.compile();
}

function executeSearch(fixture: SearchExecutionFixture): void {
  const commandEncoder = fixture.device.createCommandEncoder({id: 'gpu-graph-breadth-first-test'});
  fixture.compiled!.encode(commandEncoder, {parameters: undefined});
  fixture.device.submit(commandEncoder.finish());
}

async function assertSearch(
  fixture: SearchExecutionFixture,
  expected: ExpectedSearch
): Promise<void> {
  const [distances, predecessors, mask, invalidEdgeCount, forwardOverflow, reverseOverflow] =
    await Promise.all([
      readUint32Vector(fixture.search.distances),
      readUint32Vector(fixture.search.predecessors),
      fixture.search.mask ? readUint32Vector(fixture.search.mask) : Promise.resolve(undefined),
      readUint32Vector(fixture.topology.invalidEdgeCount),
      readUint32Vector(fixture.topology.forward.overflow),
      fixture.topology.reverse
        ? readUint32Vector(fixture.topology.reverse.overflow)
        : Promise.resolve(undefined)
    ]);

  expect(distances, 'shortest-hop distances match the CPU oracle').toEqual(expected.distances);
  expect(
    predecessors,
    'equal-length paths choose the deterministic lowest stable predecessor ID'
  ).toEqual(expected.predecessors);
  if (mask) {
    expect(mask, 'optional reachability masks stay source aligned').toEqual(expected.mask);
  }
  expect(invalidEdgeCount[0], 'invalid graph edges remain excluded').toBe(
    expected.invalidEdgeCount
  );
  expect(forwardOverflow[0], 'forward overflow remains explicit').toBe(
    Number(expected.forwardOverflow)
  );
  if (reverseOverflow) {
    expect(reverseOverflow[0], 'reverse overflow remains explicit').toBe(
      Number(expected.reverseOverflow)
    );
  }
  if (expected.requiredOverflow) {
    expect(
      Boolean(
        distances.every(distance => distance === UNREACHABLE_VERTEX) &&
          predecessors.every(predecessor => predecessor === UNREACHABLE_VERTEX)
      ),
      'required adjacency overflow fails closed without exposing misleading partial paths'
    ).toBe(true);
  }
}

async function readUint32Vector(vector: GPUVector<'uint32'>): Promise<number[]> {
  if (vector.length === 0) return [];
  const data = vector.data[0];
  const bytes = await (data.buffer as Buffer).readAsync(
    data.byteOffset,
    vector.length * Uint32Array.BYTES_PER_ELEMENT
  );
  return Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, vector.length));
}

function destroyExecutionFixture(fixture: SearchExecutionFixture): void {
  fixture.compiled?.destroy();
  for (const vector of fixture.vectors) vector.destroy();
  expect(
    Boolean(fixture.buffers.every(buffer => !buffer.destroyed)),
    'destroying a compiled traversal and borrowed vectors preserves every caller-owned buffer'
  ).toBe(true);
  for (const buffer of fixture.buffers) buffer.destroy();
}
