# Naming graph operations

Use `graph.add(gpuCompact, bindings)` to bind a reusable WebGPU operation to named
graph values. The definition describes its scalar and vector ports, output capacity,
and WebGPU implementation. Each call adds a distinct occurrence. Supply actual
input data when running the compiled graph.

## Choose a name

| What the API does | Convention | Example |
| --- | --- | --- |
| Describes work to add to a graph | A lower camel case `gpu` name for the GPU operation. Prefer a verb such as `compact`; a recognized algorithm name such as `connectedComponents` also works. | `gpuExpression(props)`, `gpuConnectedComponents(props)` |
| Attaches work immediately | A verb describing the mutation, with the destination graph as an argument | `appendEffects(graph, props)` |
| Represents an operation implementation | A PascalCase class or interface | `GPUCompactionOperation`, `GPUGraphOperationInstance` |
| Holds device resources or persistent simulation state | A noun with an explicit lifecycle | `GPUVector`, `GPURigidBodyWorld` |

A factory accepts logical graph value names and returns an operation that can be stored,
passed to another module, or added later. The graph owns scheduling and intermediate
allocation. A factory's `gpu` prefix describes where the work executes; check the
operation's backend support separately. The connected-components and compaction example below requires WebGPU.

Export general-purpose factories from `@luma.gl/graph`. Export domain factories from the
library that implements them. Existing expression built-ins such as `sqrt` and `sin`
stay inside expressions, and evaluator functions retain their own API.

## What can I pass to graph.add()?

The two-argument form accepts a `GPUGraphOperation` definition and a map of its
port names to graph value names. TypeScript infers the required keys from the
definition. The definition's `lower(context, bindings, id)` hook constructs
WebGPU commands for each use. The compiler supplies an ID unique to that
lowering, including repeated iterations. Output ports can declare
`capacityLike` to inherit an input vector's capacity and chunk boundaries.

The single-argument form accepts a step or a nested array of steps.


`GPUGraphStep` is the union of two independent interfaces. Both are exported from
`@luma.gl/graph`. Most application code uses factories and lets TypeScript infer the step.

| Step | What you supply | When to use it |
| --- | --- | --- |
| `GPUGraphOperationInstance` | An `id`, a semantic `type`, and optionally metadata and a resource contract | Describe work such as `gpuExpression(props)` and let the compiler lower it. |
| `GPUGraphCommandProducer` | `getCommandNodes(graph)` returning a list of `GPUGraphNode` values | Supply explicit commands or compose other producers. The method can use the target graph to declare scratch resources. |

A producer with fixed children can omit the graph argument. Here a single authoring
step groups two producers. At compilation the command graph visits their children in
order until it reaches concrete compute, render, or copy commands.

```ts
import type {GPUGraphCommandProducer} from '@luma.gl/graph';

function sequence(first: GPUGraphCommandProducer, second: GPUGraphCommandProducer): GPUGraphCommandProducer {
  return {getCommandNodes: () => [first, second]};
}
```

Use `composite(...)` for a named semantic operation that preserves children for
inspection. Grouping execution nodes introduces no synchronization boundary.

The target convention for public GPU names reserves `GPU<Name>` and
`GPU<Name>Props` outside an established family for a graph operation and its
configuration. For example, `GPUCompact` and `GPUCompactProps` would name the
bound operation and its props. The current exports are
`GPUCompactionOperation` and `GPUCompactionOperationProps`. Shared graph
concepts use a family prefix such as `GPUGraph` or `GPUCommand`.

Shared types for operation authors use the `GPUGraphOperation` prefix. For example,
`GPUGraphOperationContract` describes logical resource access, and a
`GPUGraphOperationLowering` tells the compiler how to lower an operation.

## Core operations

Compaction is the first declarative definition. The other factories return bound operations. Use the root for
application code and `/gpu-core` for explicit compiler declarations and control flow.

| Package root | Operation |
| --- | --- |
| `gpuExpression` | `GPUExpressionOperation` |
| `gpuUpload`, `gpuCopy` | `GPUUploadOperation`, `GPUCopyOperation` |
| `gpuCompact` | Declarative definition, added with a separate bindings argument. The constructor form is `GPUCompactionOperation`. |
| `gpuReduce`, `gpuGroupAggregate` | `GPUGraphReduction`, `GPUGraphGroupAggregation` |
| `gpuDrawFullscreen` | `GPUFullscreenDrawOperation` |
| `gpuCommand` | `GPUCommandOperation` |
| `cpuCallback` | `GPUCPUOperation`. The callback executes on the host. |

| Compiler authoring | Operation |
| --- | --- |
| `gpuIf`, `gpuLoop` | `GPUConditionalOperation`, `GPULoopOperation` |
| `gpuScalarLiteral` | `GPUGraphScalarLiteral` |
| `scalarArithmetic`, `scalarCompare` | Existing typed factories for `GPUGraphScalarOperation` |
| `gpuMultiplyAdd`, `gpuDotProduct` | `GPUGraphVectorMADD`, `GPUGraphDotProduct` |
| `gpuSparseMatVec` | `GPUGraphSpMV` |
| `gpuRender` | `GPURenderOperation` |
| `composite` | Existing factory for `GPUCompositeOperation`, also exported from the root |

Pass operation descriptions directly to `graph.add([...])` to build a sequence.
Use `composite(operations, {id})` when the group needs an identity. Scheduling
primitives such as `GPUScan` take concrete resource views and remain in the command API.

## Compose operations from two modules

```typescript
import {GPUGraph, gpuCompact} from '@luma.gl/graph';
import {gpuConnectedComponents} from '@luma.gl/graph/gpu-graph-algorithms';

const graph = new GPUGraph();
const uintRows = {type: 'vector', format: 'uint32'} as const;
graph.addInput('offsets', uintRows);
graph.addInput('neighbors', uintRows);
graph.addInput('keepVertex', uintRows);

graph.add(gpuConnectedComponents({
    offsets: 'offsets', neighbors: 'neighbors', vertexCount: 4, output: 'labels'
}));
graph.add(gpuCompact, {
  input: 'labels', flags: 'keepVertex', output: 'selectedLabels', count: 'selectedCount'
});

const compiled = graph.compile(device, {outputs: ['selectedLabels', 'selectedCount']});
```

The first operation labels each vertex of a graph stored in compressed sparse row (CSR)
form. Supply one packed uint32 chunk for each CSR input. The offsets include a final
sentinel, so four vertices need five offsets. The factory uses the declared vertex count
to size the labels. It applies the existing bounded weak-components algorithm (32 iterations
by default); complete convergence depends on the graph and iteration budget.

The second operation reads the labels by name. The caller supplies one flag per vertex at
execution. `selectedCount` is the number of valid rows in the prefix of `selectedLabels`.
The caller can use both outputs and leave the intermediate `labels` to the graph.
See [compaction](./gpu-compaction-operation.md) for capacity and count semantics.
