# GPUGraph

For portable fullscreen image processing on WebGPU, use [`gpuDrawFullscreen`](https://luma.gl/next/docs/api-reference/graph/gpu-fullscreen-draw-operation.md) with named texture inputs and scalar parameters. The same operation description also runs on WebGPU GPUSimpleGraph.

## Overview[​](#overview "Direct link to Overview")

`GPUGraph` describes operations and logical values without requiring a device during authoring. Its execution implementation currently requires WebGPU. `GPUCommandGraph` is the lower-level pass and resource graph produced by lowering. Start with the [graph tutorial](https://luma.gl/next/docs/api-reference/graph/getting-started.md) for reusable compilation and runtime inputs; this reference also covers the advanced, concrete-dimension compiler interface.

Built-in reusable operations include [gpuUpload and gpuCopy](https://luma.gl/next/docs/api-reference/graph/gpu-transfer-operations.md), which also work in reusable SimpleGraph, and WebGPU [gpuCompact](https://luma.gl/next/docs/api-reference/graph/gpu-compaction-operation.md), which produces capacity and a GPU logical count.

Add a compaction with `graph.add(gpuCompact, props)`. The same call works on a child scope.

```
const filter = graph.createScope({id: 'filter'}).add(gpuCompact, props);

graph.add(filter);
```

A scope is an ordered group of operations in its graph. `add(scope)` captures the current steps and preserves the group in the operation tree. You can also pass it as an [`if()` or `loop()` body](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-control-flow-operation.md#build-a-body-separately).

## At a glance

| Question                 | Answer                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------- |
| **Problem**              | Compose typed semantic GPU state and operations independently of an execution backend. |
| **Reads / writes**       | Operations reference program-owned logical scalars and vectors.                        |
| **Ownership**            | The program owns semantic declarations; compiled graphs own backend transients.        |
| **Output contract**      | An immutable-view operation tree and typed logical value inventory.                    |
| **Expected work**        | Program construction performs no GPU work; lowering determines the command workload.   |
| **Chunks**               | Vectors preserve their declared length and format without implicit packing.            |
| **Conditions / budgets** | GPUGraphCompiler validates bindings and lowers the program for WebGPU.                 |
| **Neighborhood**         | typed logical values + operations → GPUGraph → backend compiler.                       |

**Cost**CPU-only semantic construction plus backend-specific compilation cost.

**Common mistake**Do not treat GPUGraph as an executable command graph or submission owner.

```
GPUGraph                       semantic / portable

  GPUGraphOperationInstance

  named scopes

  if

  loop

        |

        | GPUGraphCompiler

        v

GPUCommandGraph                  execution / WebGPU

  compute pass

  render pass

  copy pass

  resources / hazards

  dispatch / indirect dispatch

        |

        v

CompiledGPUCommandGraph
```

## Why two graphs?[​](#why-two-graphs "Direct link to Why two graphs?")

A mathematical operation and an executable GPU command are different abstractions. `SpMV` describes sparse matrix-vector multiplication; it does not prescribe a workgroup size, shader, dispatch count, storage binding layout, or even a GPU backend.

`GPUGraph` therefore owns **what** the application asks the GPU to do. `GPUCommandGraph` owns **how WebGPU work is organized and executed**.

This separation is also compatible with native execution systems such as CUDA Graphs. A semantic loop may lower on WebGPU to a bounded sequence of GPU-gated indirect dispatches, while a CUDA backend could lower the same semantic loop to a native CUDA conditional WHILE graph node.

## External inputs and operation-defined results[​](#external-inputs-and-operation-defined-results "Direct link to External inputs and operation-defined results")

Use `addInput(name, {type: 'vector', format: 'float32'})` or a scalar descriptor for external inputs, and `addState()` for mutable vector state. Operations declare their results through contracts; expressions infer theirs automatically. Applications select returned outputs at compilation and supply `{inputs, state, outputTargets}` at execution. See [Graph inputs, results, and state](https://luma.gl/next/docs/api-reference/graph/gpu-graph-values.md) for examples, ownership, dynamic dimension support, and current boundaries.

## API[​](#api "Direct link to API")

```
const graph = new GPUGraph({id: 'pcg'});

graph

  .add(initialize)

  .loop(

    {id: 'iterations', predicate: residualAboveTolerance, maximumIterations: 256},

    scope => scope.add(iteration)

  );



const compilation = new GPUGraphCompiler(device).compile(graph);

const commandGraph = compilation.graph;
```

Use `graph.if()` and `graph.loop()` to capture nested steps in a `GPUGraphScope`. See [GPU Graph control flow](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-control-flow-operation.md) for predicates and iteration bounds. Use `composite` to preserve named groups of steps.

Graph values and operation definitions include `GPUGraphScalar`, `GPUGraphVector`, `GPUGraphTexture`, `GPUGraphTextureViewRef`, `gpuScalarLiteral`, `gpuScalarArithmetic`, `gpuScalarCompare`, `gpuMultiplyAdd`, `gpuDotProduct`, `GPUGraphCSRMatrix`, and `gpuSparseMatVec`. The WebGPU `GPUGraphCompiler` lowers these built-ins using explicit `GPUGraphOperationLowering` descriptors; custom semantic operation types can supply an equally explicit backend lowering.

## Hard boundary[​](#hard-boundary "Direct link to Hard boundary")

A semantic `GPUGraphOperationInstance` does not expose `getCommandNodes()`. Operations do not own a `Device`, command encoder, bindings, dispatch dimensions, or command-graph nodes.

`GPUGraph` also accepts `GPUGraphCommandProducer` objects that construct explicit command nodes against the compiler-supplied graph. There is no graph-mutation compatibility fallback. Semantic operations require an explicit backend lowerer.

The intended end state is:

```
operation -> compiler lowering -> command graph
```

not:

```
operation -> mutates command graph
```

## Compilation owns provenance[​](#compilation-owns-provenance "Direct link to Compilation owns provenance")

Semantic-to-command provenance belongs to the compilation result:

```
compilation.lowering
```

rather than to `GPUCommandGraph`. The same execution graph could in principle be produced from different semantic programs or by direct low-level construction.

The lowering report links command nodes back to root-to-leaf operation paths, enabling semantic timing, memory attribution, strategy explanations, WGSL navigation, control-flow lowering, and future planning layers.

## Backend direction[​](#backend-direction "Direct link to Backend direction")

`GPUGraph` should remain constructible without a WebGPU `Device`. This keeps open a future architecture where the same semantic program targets multiple execution backends:

```
                 GPUGraph

                     |

                planning

              /              \

     GPUGraphCompiler    CUDA compiler

              |               |

     GPUCommandGraph       CUDA Graph

              |               |

           WebGPU             CUDA
```

Backend portability is a design constraint, not a promise of an immediate CUDA implementation.

## Explicit compiler declarations[​](#explicit-compiler-declarations "Direct link to Explicit compiler declarations")

Use the compiler declaration methods `graph.compiler.scalar(name, format)`, `graph.compiler.vector(name, format, ...)`, and `graph.compiler.texture(name, props)` when constructing a program with explicit compiler bindings. Each method adds a named declaration to this graph and returns a reference for operations. `graph.compiler.textureView(texture, props)` selects a subresource of a declared texture. The conjugate-gradient program uses explicit declarations for its solver vectors and iteration scalars.

For reusable application graphs, declare external inputs with `addInput` and mutable vectors with `addState`. An operation's contract declares its results. See [Graph inputs, results, and state](https://luma.gl/next/docs/api-reference/graph/gpu-graph-values.md).

### Vector bindings and chunk topology[​](#vector-bindings-and-chunk-topology "Direct link to Vector bindings and chunk topology")

A `GPUData` describes one physical chunk. A `GPUVector` is an ordered logical sequence of chunks. `GPUGraphVector` declares its logical format and length, plus optional `chunkLengths` when the application needs a particular partition. A single chunk follows the same compilation path.

```
const input = graph.compiler.vector('input', 'float32', batch0.length + batch1.length, {external: true});

const output = graph.compiler.vector('output', 'float32', input.length, {

  chunkLengths: [batch0.length, batch1.length]

});

const compilation = new GPUGraphCompiler(device).compile(graph, {

  vectors: {input: [batch0, batch1]} // Existing GPUData chunks; no upload or concatenation.

});

const chunks = compilation.vectors.get(input.id).chunks;

// Each descriptor has offset (logical rows), length, and data (a physical GPUGraphDataView).
```

Bindings accept a `GPUVectorLike` (including `GPUVector`), a single `GPUData`, or a readonly `GPUData[]`. Raw `Buffer` bindings must be wrapped in `GPUData` with explicit format and layout. Import preserves physical buffers, byte offsets, row strides, empty chunks, and source order. Shared physical buffers share graph hazard tracking. Imports borrow storage; destroying a compiled program does not destroy the source.

Both `GPUVector.chunks` and `GPUGraphVectorView.chunks` use the same metadata definition. A descriptor's `data` holds canonical physical format, byte offset, byte stride and row payload size. Compiler bindings snapshot the current source chunks; later appends require recompilation to participate.

`resolveVector()` and `compilation.vectors` always return `GPUGraphVectorView`. Explicit transient `chunkLengths` are retained; otherwise the compiler partitions transients to fit the device's storage-buffer binding capacity. External bindings must match logical format and length, and must match explicit chunk lengths when supplied. They are never repacked to satisfy a declaration.

MADD intersects source and destination chunk boundaries through borrowed views. Dot product sums chunk partials into one scalar, resetting the result on every invocation. These lowerings retain per-node dispatch geometry for GPU predicates. Neither requires matching source batches or a contiguous copy. Current numeric kernels require packed float32 rows; strided layout can be bound and inspected but is rejected by kernels that do not support it.

CSR SpMV resolves all operands as graph vectors. Row offsets, nonzero columns/values, the dense input, and output may have independent chunk boundaries. Cross-chunk rows use global indices; source buffers remain borrowed, long-row scratch is bounded, and GPU predicates retain each node's exact dispatch geometry. See the individual operation contracts for specialized domain constraints and performance costs.

### Shared vector shape[​](#shared-vector-shape "Direct link to Shared vector shape")

`GPUVectorLike<Format, Data>` is the structural, read-only contract for an ordered vector. Its required fields are `length` and `data`; `format` can be inferred from nonempty chunks. Optional aggregate metadata is inferred during graph import. `GPUVector` and `GPUGraphVectorView` implement this contract using their respective physical and graph-managed chunk types. It carries no allocation or destruction methods, so other implementations do not need to subclass `GPUVector`.

WebGPU graph bindings accept structural vectors whose chunks are `GPUData`, without creating an intermediate `GPUVector` wrapper:

```
compiler.compile(graph, {

  vectors: {input: {format: 'float32', length: 5, data: inputChunks}}

});
```

`GPUVectorInput` names the shared storage input union in `gpu-data`; there is no program-specific vector-binding type. `GPUGraphBindings` is only a TypeScript object type for the named bindings, not a runtime wrapper. `GPUGraphVector` remains a symbolic declaration: it can describe transient storage before a device or buffer exists. Keeping this declaration separate avoids adding program identity, external-binding flags, or compiler allocation state to ordinary `GPUVector` instances.

## Buffer and texture management[​](#buffer-and-texture-management "Direct link to Buffer and texture management")

See [Buffers and textures](https://luma.gl/next/docs/api-reference/experimental/gpu-core/resources.md) for logical values, views, imported and transient ownership, hazard tracking, history, resizing, and encoding contracts.

`graph.compiler.texture(id, props)` declares logical texture storage using the graph texture descriptor fields plus `external`. `graph.compiler.textureView(texture, props)` selects subresources without allocating storage. `GPUGraphCompiler.compile()` accepts optional `textures` defaults; imported textures may also be supplied when encoding. `compilation.textures` exposes logical graph texture handles. Custom lowerers resolve storage with `resolveTexture()` and views with `resolveTextureView()`.

`CompiledGPUGraph.createState()` creates a `GPUGraphState` with explicit borrowing or copying, reset, and destruction. See [Mutable graph state](https://luma.gl/next/docs/api-reference/graph/gpu-graph-state.md).

Reusable `compile(device)` programs also support named texture inputs and operation-produced texture results. See [texture values and execution bindings](https://luma.gl/next/docs/api-reference/graph/gpu-graph-textures.md).

## Grouped aggregation and scalar reduction[​](#grouped-aggregation-and-scalar-reduction "Direct link to Grouped aggregation and scalar reduction")

`gpuGroupAggregate` and `gpuReduce` are built-in semantic operations. They lower to the existing [GPUGroupAggregation](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-group-aggregation.md) and [GPUReduction](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-reduction.md) kernels without custom compiler registration:

```
import {

  GPUGraph, gpuGroupAggregate, gpuReduce

} from '@luma.gl/graph/gpu-graph';



const graph = new GPUGraph();

graph.addInput('keys', {type: 'vector', format: 'uint32'});

graph.addInput('weights', {type: 'vector', format: 'float32'});

graph.addInput('selection', {type: 'vector', format: 'uint32'});

graph

  .add(gpuGroupAggregate, {

    keys: 'keys', values: 'weights', mask: 'selection',

    output: 'groups', groupCount: 100, operation: 'sum'

  })

  .add(gpuReduce, {input: 'groups', output: 'domain', operation: 'extent'});

const compiledGraph = graph.compile(device, {outputs: ['groups', 'domain']});

const result = await compiledGraph.run({inputs: {keys, weights, selection}});

// Both outputs are GPUVectors. Readback is explicit.

result.groups.destroy();

result.domain.destroy();

compiledGraph.destroy();
```

### Inputs and outputs[​](#inputs-and-outputs "Direct link to Inputs and outputs")

* `gpuGroupAggregate` accepts dense `uint32` keys and an optional `uint32` mask. Nonzero mask values select rows; keys outside `[0, groupCount)` are ignored. `count` returns `uint32`; `sum`, `min`, `max`, and `mean` accept finite `float32` contributions and return `float32`. `groupCount` infers a packed result length. It can be omitted with the concrete compiler API when output dimensions are declared explicitly using `graph.compiler.vector(...)`.
* `gpuReduce` accepts scalar `uint32`, `sint32`, or `float32` inputs and an optional `uint32` mask. `sum`, `min`, and `max` return one row; `extent` returns two rows containing minimum and maximum. Output format matches input format.
* Logical references may be names or typed `GPUGraphVector` objects. Inputs retain their supported chunk/stride layouts and masks may have independent partitions. Destinations must be one packed chunk. Use `outputTargets` for caller-owned result storage; operation-defined results cannot overwrite inputs or `addState()`.

### Execution and ownership[​](#execution-and-ownership "Direct link to Execution and ownership")

The compiler uses existing kernels and graph-owned scratch storage. Operations encode no CPU readback. Inputs and caller-provided targets remain borrowed; returned results belong to the caller. Repeated executions reset grouped statistics, including empty groups. Empty counts and sums are zero; empty min/max/mean groups are NaN. Scalar reductions retain the underlying kernel's masking and nonfinite-value rules.

## Adapting command node producers[​](#adapting-command-node-producers "Direct link to Adapting command node producers")

`gpuCommand` gives a command-node producer a logical value contract and named ports. The contract declares reads, writes, output types, and shapes for planning. The factory receives resources resolved for each execution, including the chunk boundaries produced by preceding CPU operations.

```
import {gpuCommand} from '@luma.gl/graph/gpu-graph';

import {GPUScan} from '@luma.gl/graph/gpu-primitives';



program.add(gpuCommand, {

  id: 'prefixes',

  ports: {input: 'values', output: 'prefixes'},

  contract: {

    outputs: {prefixes: {type: 'vector', format: 'uint32'}},

    values: [

      {value: 'values', access: 'read'},

      {value: 'prefixes', access: 'write', shape: {like: 'values'}}

    ]

  },

  createNodes: ({resolveVector}) => new GPUScan({

    input: resolveVector<'uint32'>('input'),

    output: resolveVector<'uint32'>('output')

  })

});
```

Factories can return a producer, concrete nodes, or nested groups accepted by `GPUCommandGraph.add`. Port names are local to the operation. Every port maps to a value declared in the contract. Use `resolveScalar`, `resolveVector`, `resolveTexture`, or `resolveTextureView` with a port name. The resolved format must match the producer's input contract. The normal command graph checks resource ownership and hazards, and preserves vector chunk boundaries.
