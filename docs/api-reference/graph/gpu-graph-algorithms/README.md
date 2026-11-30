---
slug: /api-reference/experimental/gpu-graph
---

import {ExperimentalDocsTabs} from '@site/src/components/docs/experimental-docs-tabs';
import {ClientOnlyLiveExample} from '@site/src/components/docs/client-only-live-example';
import {GPUExampleCard} from '@site/src/components/docs/gpu-example-card';
import {GPUGraphExplorerExample} from '@site/src/examples';

# GPU Graph Algorithms

<ExperimentalDocsTabs active="gpu-graph" />

## Overview

`@luma.gl/graph/gpu-graph-algorithms` provides graph-data structures and algorithms that compose inside a
caller-owned `GPUCommandGraph`. It keeps adjacency, traversal frontiers, scores, partitions, and
layouts GPU-resident so analysis can feed another analysis or a renderer without downloading the
graph through JavaScript.

## When to use it

Use GPU Graph Algorithms for repeated analytics over a graph already stored on the GPU, especially when results
will drive filtering, styling, layout, or later graph operations. For a single small graph or an
algorithm whose result is immediately needed on the CPU, a CPU graph library may be simpler.

## Quick start

```ts
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import {
  GPUGraphAlgorithmsData,
  gpuGraphTopology,
  gpuLabelPropagation,
  gpuPageRank,
  type GPUGraphAlgorithmsTopology,
  type GPULabelPropagationResult,
  type GPUPageRankResult
} from '@luma.gl/graph/gpu-graph-algorithms';

const edgeData = new GPUGraphAlgorithmsData({vertexCount, sourceVertices, targetVertices});
using graph = new GPUCommandGraph(device, {id: 'graph-analysis'});
graph.add(gpuGraphTopology, {id: 'csr', graph: edgeData, reverse: edgeData.directed});
const topology = graph.getContribution<GPUGraphAlgorithmsTopology>('csr');
graph.add(gpuPageRank, {id: 'importance', topology});
const {output: scores} = graph.getContribution<GPUPageRankResult>('importance');
graph.add(gpuLabelPropagation, {id: 'communities', topology, converged: true});
const {output: labels} = graph.getContribution<GPULabelPropagationResult>('communities');

// Add consumers of scores and labels before compiling.
using compiledGraph = graph.compile();
compiledGraph.encode(commandEncoder, {parameters: undefined});
device.submit(commandEncoder.finish());
```

The graph owns the CSR buffers, scores, and community labels. The application supplies the edge
columns and decides when to encode, submit, or read back a result. The same topology also drives
`gpuVertexDegree`, `gpuConnectedComponents`, and
[breadth-first search](gpu-graph-traversal.md#build-topology-and-traverse-in-one-command-graph).

Graph Explorer uses a single graph for small datasets. At larger scales it schedules components,
communities, and PageRank separately after building CSR once. Keep the compiled topology owner alive
for as long as any stage or renderer borrows its buffers. If a traversal graph is rebuilt on resize,
pass the existing `distances`, `predecessors`, and `mask` destinations to keep their buffer identities.

## Core concepts and data model

- `GPUGraphAlgorithmsData` describes canonical vertex and edge identity.
- `GPUGraphAlgorithmsTopology` builds reusable adjacency views for algorithms that need neighbors.
- Algorithms publish ordinary graph buffers and bounded status so their outputs compose.
- Iterative operations expose capacity, convergence, and incomplete-result behavior explicitly.
- Weighted, directed, and undirected semantics are operation-specific and documented in the
  operations reference.

## Explore a live graph

<GPUExampleCard
  demonstrates={['topology', 'GPU analytics', 'selection', 'progressive layout']}
  input="A canonical vertex/edge graph with GPU-resident adjacency"
  gpuOutput="Scores, selections, layout positions, and renderable graph views"
  cpuReadback="Only compact inspector and status results"
  execution="Reusable graph with progressive layout updates"
  compatibility="WebGPU"
  fullPageHref="/examples/experimental/gpu-graph-explorer"
  sourceHref="https://github.com/visgl/luma.gl/tree/master/examples/experimental/gpu-graph-explorer"
  inspectorHref="/examples/experimental/gpu-graph-explorer?panel=graph"
/>

<ClientOnlyLiveExample>
  <GPUGraphExplorerExample embedded />
</ClientOnlyLiveExample>

## Operations and API index

| Family | Operations |
| --- | --- |
| Graph and topology | `GPUGraphAlgorithmsData`, `GPUGraphAlgorithmsTopology`, `GPUGraphAlgorithmsDegree` |
| Traversal and paths | `GPUGraphAlgorithmsBreadthFirstSearch`, `GPUGraphAlgorithmsSingleSourceShortestPath` |
| Connectivity and communities | `GPUGraphAlgorithmsConnectedComponents`, `GPUGraphAlgorithmsCoreNumber`, `GPUGraphAlgorithmsLabelPropagation`, `GPUGraphAlgorithmsModularityOptimization` |
| Metrics and ranking | `GPUGraphAlgorithmsLocalClusteringCoefficient`, `GPUGraphAlgorithmsModularity`, `GPUGraphAlgorithmsPageRank` |
| Layout | `GPUGraphAlgorithmsForceLayout`, `GPUGraphAlgorithmsSpatialForceLayout` |

The [operations reference](gpu-graph-operations.md) documents usage, buffers, execution, capacity,
validation, and performance for each family.

## Limits and compatibility

- GPU Graph is experimental and WebGPU-only.
- Algorithms use fixed compiled capacities and report convergence or incomplete work explicitly.
- The caller owns source buffers, submission, readback, and cancellation.
- Algorithm support for weights, directionality, self-edges, and parallel edges is documented per
  operation.

## Related modules

- [GPU Core](/docs/api-reference/experimental/gpu-core) provides scheduling and generic GPU
  operations.
- [GPU Dataframe](../gpu-dataframe/README.md) analyzes columnar records rather than graph topology.
- [GPU Trace](../gpu-trace/README.md) adds trace-specific dependency and hierarchy semantics.

## Related imports

- [`@luma.gl/graph/gpu-graph-algorithms/benchmarks`](benchmarks.md) Run and compare the workloads used to measure this GPU operation family.
