# Naming graph operations

Use `graph.add(gpuCompact({...}))` to describe and attach a GPU operation. Calling the
factory creates an operation. The graph compiles it for a device, and execution binds
storage and submits work. Two factories illustrate this convention: `gpuCompact` in the
package root and `gpuConnectedComponents` in the graph-algorithms library.

## Choose a name

| What the API does | Convention | Example |
| --- | --- | --- |
| Describes work to add to a graph | A lower camel case `gpu` name for the GPU operation. Prefer a verb such as `compact`; a recognized algorithm name such as `connectedComponents` also works. | `gpuCompact(props)`, `gpuConnectedComponents(props)` |
| Attaches work immediately | A verb describing the mutation, with the destination graph as an argument | `appendEffects(graph, props)` |
| Represents an operation implementation | A PascalCase class or interface | `GPUCompactionOperation`, `GPUOperation` |
| Holds device resources or persistent simulation state | A noun with an explicit lifecycle | `GPUVector`, `GPURigidBodyWorld` |

A factory accepts logical graph value names and returns an operation that can be stored,
passed to another module, or added later. The graph owns scheduling and intermediate
allocation. A factory's `gpu` prefix describes where the work executes; check the
operation's backend support separately. Both factories here require WebGPU.

Export general-purpose factories from `@luma.gl/graph`. Export domain factories from the
library that implements them. Existing expression built-ins such as `sqrt` and `sin`
stay inside expressions, and evaluator functions retain their own API.

## Compose operations from two modules

```typescript
import {GPUGraph, gpuCompact} from '@luma.gl/graph';
import {gpuConnectedComponents} from '@luma.gl/graph/gpu-graph-algorithms';

const graph = new GPUGraph();
const uintRows = {type: 'vector', format: 'uint32'} as const;
graph.addInput('offsets', uintRows);
graph.addInput('neighbors', uintRows);
graph.addInput('keepVertex', uintRows);

graph.add([
  gpuConnectedComponents({
    offsets: 'offsets', neighbors: 'neighbors', vertexCount: 4, output: 'labels'
  }),
  gpuCompact({
    input: 'labels', flags: 'keepVertex', output: 'selectedLabels', count: 'selectedCount'
  })
]);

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
