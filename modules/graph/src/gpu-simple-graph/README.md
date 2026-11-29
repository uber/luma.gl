# GPUSimpleGraph

A thin evaluator-backed executor using GPUGraphOperationInstance metadata and GPUCompositeOperation grouping. Import it from `@luma.gl/graph/gpu-simple-graph`.

New code uses `GPUSimpleGraphValue` and `simpleGraphOperations` to author expressions.
The compiled graph owns the internal evaluators and their dependencies. The existing
GPGPU algorithms, shaders, fusion, and evaluation implementation are reused unchanged.

```typescript
import {
  GPUSimpleGraph, GPUSimpleGraphValue, simpleGraphOperations
} from '@luma.gl/graph/gpu-simple-graph';

const input = GPUSimpleGraphValue.upload(new Float32Array([1, 2, 3]));
const output = simpleGraphOperations.multiply(input, 2);
const graph = new GPUSimpleGraph(device);
graph.addValue('output', output);
const compiled = graph.compile();
const {output: result} = await compiled.run();
// result is a GPUVector; CPU readback remains explicit.
compiled.destroy(); // after consumers finish
```

`GPUSimpleGraphValueOperation` places a value in an operation array or composite group.
`GPUSimpleGraphOperation` and `addEvaluator()` remain compatibility adapters that borrow
caller-owned evaluators. No GPGPU APIs are removed in this first phase.

## Existing semantic operations

SimpleGraph executes the existing `GPUGraphScalarLiteral`, `GPUGraphScalarOperation`, and `GPUGraphVectorMADD`
operations without changing their definitions or the full graph compiler:

```typescript
import {
  GPUGraph, GPUGraphScalarLiteral, GPUGraphVectorMADD
} from '@luma.gl/graph/gpu-core';

const program = new GPUGraph();
const input = program.compiler.vector('input', 'float32', inputVector.length, {external: true});
const output = program.compiler.vector('output', 'float32', inputVector.length);
const scale = program.compiler.scalar('scale', 'float32');
program.add([
  new GPUGraphScalarLiteral({output: scale, value: 2}),
  new GPUGraphVectorMADD({input, scale, addend: input, output})
]);
const bindings = {vectors: {input: inputVector}};
const compiled = new GPUSimpleGraph(device).add(program.operations).compile({
  bindings, outputs: ['output']
});
const result = await compiled.run();
// Use result.output; destroy only after consumers have finished with its storage.
compiled.destroy();
```

The same program and bindings can be passed to `GPUGraphCompiler.compile(program, bindings)`.
Bindings use its existing `GPUGraphBindings` type: vectors, GPUData chunks, or arrays of chunks.
Semantic outputs are selected by logical value ID, not operation ID. Semantic operation IDs may
repeat, including default multiply-add IDs. Chains, branches, nested composites, and multiple
selected outputs are supported; explicit evaluator output IDs must remain unique.

Scalar arithmetic supports float32 `copy`, `add`, `subtract`, `multiply`, `divide`, and `sqrt`.
Comparisons, integer arithmetic, `min`, and `max` remain unsupported. Scalar copy is a logical
value copy and may share evaluator storage; it is not a buffer-copy operation.

This initial subset supports float32, nonempty chunk lists, matching input/addend chunk
partitions, and single-assignment internal outputs. Define scalars and intermediate vectors before
using them. It rejects missing bindings, incompatible shapes/formats, output aliases, repeated
writes, and conditional/loop composites. It does not implicitly repack inputs.

Compiled graphs own evaluator adapters and results created for semantic operations; `destroy()`
releases those resources. Input buffers and explicitly supplied evaluator wrappers remain borrowed.

## Composition and lifecycle

- `add(operation)` accepts GPUSimpleGraphOperation, the semantic subset above, ordinary shared composites, and nested arrays. It returns the graph. Unsupported semantic operations and command producers are rejected before registration.
- `addValue(id, value)` registers a graph value or an ordered array of chunk values. It returns the value unchanged. Compiled graphs own their generated evaluation trees.
- `addEvaluator(id, evaluator)` wraps and registers an evaluator, returning it unchanged for convenient expression composition.
- `compile({outputs})` freezes the builder, including when compilation fails. Rebuilding requires a new graph. The default output is the last leaf output (a logical value ID for semantic operations).
- Compilation allocates no GPU resources. It captures selected evaluator operations as an execution plan; `run()` evaluates those roots, allowing GPGPU to traverse dependencies and fuse operations.
- `operationTree` preserves semantic grouping and includes registered operations even when they are not selected outputs. Groups add no synchronization or materialization boundary.
- `compiled.outputNodes` maps each selected output ID to its node ID, including multiple names for one evaluator.
- `compiled.nodes` describes reachable evaluator dependencies in dependency order. It is an inspection view, not a dispatch schedule; fusion can eliminate intermediate expressions.
- Repeated runs reuse evaluator caches and preserve physical chunk boundaries. Explicit wrappers borrow evaluators and results. Callers destroy those evaluators after their results are no longer needed; compiled.destroy() releases semantic adapters.

## Cleaning up explicit evaluator expressions

Destroying an output evaluator releases only its own storage, not its dependencies. For borrowed
expressions, use the existing `cleanEvaluate` helper after the **final** graph run to release
intermediate buffers while preserving every result still in use:

```typescript
import {cleanEvaluate} from '@luma.gl/graph/gpu-simple-graph';

// All retained roots must be listed, including roots used outside this graph.
// These roots are already materialized by the final run.
const retained = {input, ...compiled.outputs};
await cleanEvaluate(device, retained);

// After all consumers have finished with the retained results:
for (const evaluator of new Set(Object.values(retained))) evaluator.destroy();
compiled.destroy();
```

Only clean dependencies exclusively owned by this expression; include other consumers' retained
roots or defer cleanup until those consumers finish. Do not rerun a graph after destroying its
dependencies. Semantic adapters are owned by the compiled graph and need only `compiled.destroy()`.

## Capabilities and limits

GPUSimpleGraphOperation is currently executable only by GPUSimpleGraph. Acceptance by GPUGraph provides shared composition and inspection, not a lowering in GPUGraphCompiler or compatibility with GPUCommandGraph.add().

WebGPU graphs support caller-controlled submission through `run({scope})`; dynamic bindings and transient allocation remain unsupported. There is no standalone encode() method. Backend operation support and the existing CPU constant fast path remain unchanged; the wrapper introduces no CPU fallback or readback.

Snapshots borrow evaluator objects rather than cloning their computation. Treat the evaluator dependencies as immutable after compilation. Concurrent runs over shared evaluators remain unsupported. There is no indirect execution or render command support. Scoped execution cancels all recorded work on failure.

See the [SimpleGraph reference](/docs/api-reference/graph/gpu-simple-graph) for declarative upload/copy operations, borrowed output targets, inspection, and scoped execution.
