# Naming graph operations

Use `graph.add(gpuCompact, bindings)` to bind a reusable WebGPU operation to named
graph values. The definition describes its scalar and vector ports, output capacity,
and WebGPU implementation. Each call adds a distinct occurrence. Supply actual
input data when running the compiled graph.

## Choose a name

| What the API does | Convention | Example |
| --- | --- | --- |
| Describes work to add to a graph | A lower camel case `gpu` name for the GPU operation. Prefer a verb such as `compact`; a recognized algorithm name such as `connectedComponents` also works. | `graph.add(gpuExpression, props)`, `graph.add(gpuConnectedComponents, props)` |
| Attaches work immediately | A verb describing the mutation, with the destination graph as an argument | `appendEffects(graph, props)` |
| Represents an operation implementation | A PascalCase class or interface | `GPUCompactionOperation`, `GPUGraphOperationInstance` |
| Holds device resources or persistent simulation state | A noun with an explicit lifecycle | `GPUVector`, `GPURigidBodyWorld` |

A definition describes an operation independently of any particular use. Pass its
configuration to `graph.add(definition, configuration)`. The graph owns scheduling and intermediate
allocation. An operation's `gpu` prefix describes where the work executes; check the
operation's backend support separately. The connected-components and compaction example below requires WebGPU.

Export general-purpose definitions from `@luma.gl/graph`. Export domain definitions from the
library that implements them. Existing expression built-ins such as `sqrt` and `sin`
stay inside expressions, and evaluator functions retain their own API.

## What can I pass to graph.add()?

For fixed-port operations, the two-argument form accepts a `GPUGraphOperation` definition and a map of its
port names to graph value names. TypeScript infers the required keys from the
definition. The definition's `lower(context, bindings, id)` hook constructs
WebGPU commands for each use. The compiler supplies an ID unique to that
lowering, including repeated iterations. Output ports can declare
`capacityLike` to inherit an input vector's capacity and chunk boundaries.

The single-argument form accepts a step or a nested array of steps.


`GPUGraphStep` is the union of two independent interfaces. Both are exported from
`@luma.gl/graph`. The graph binds each definition to a step when you call `add`.

| Step | What you supply | When to use it |
| --- | --- | --- |
| `GPUGraphOperationInstance` | An `id`, a semantic `type`, and optionally metadata and a resource contract | Describe work such as `gpuExpression.bind(props)` and let the compiler lower it. |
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

Use `composite.bind(...)` for a named semantic operation that preserves children for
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

Every authoring operation below can be passed directly to `GPUGraph.add`.
`gpuCompact`, `gpuMultiplyAdd`, and `gpuDotProduct` declare fixed scalar and
vector ports. Configured definitions such as `gpuExpression`, `gpuUpload` and
`gpuLoop` take typed props. The flat `GPUGraphOperation` type describes both forms. An expression's
`getContract(props)` derives its reads from the parsed expression. The same
contract is used for compilation and can be inspected before adding the step:

```ts
const props = {expression: 'x * scale', output: 'scaled'};
const accesses = gpuExpression.getContract(props).values;
graph.add(gpuExpression, props);
```

Here `accesses` contains reads of `x` and `scale` and a write of `scaled`. For a nested body, `gpuExpression.bind(props)` creates the same
bound occurrence without adding it to a graph.

```ts
import {GPUGraph, gpuUpload} from '@luma.gl/graph';
import {gpuMultiplyAdd, gpuDotProduct} from '@luma.gl/graph/gpu-core';

const graph = new GPUGraph();
graph.addInput('scale', {type: 'scalar', format: 'float32'});
graph.add(gpuUpload, {output: 'x', format: 'float32', data: new Float32Array([1, 2, 3])});
graph.add(gpuMultiplyAdd, {input: 'x', scale: 'scale', addend: 'x', output: 'y'});
graph.add(gpuDotProduct, {left: 'x', right: 'y', output: 'total'});
const compiled = graph.compile(device, {outputs: ['total']});
```

Supply `scale` at execution. Multiply-add allocates `y` with the capacity and
chunk partition of `x`. Dot product produces a scalar and can consume vectors
with different chunk boundaries. Use the constructors `GPUGraphVectorMADD` and
`GPUGraphDotProduct` when composing bound steps with compiler resource handles.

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
| `scalarArithmetic`, `scalarCompare` | Configured definitions for `GPUGraphScalarOperation` |
| `gpuMultiplyAdd`, `gpuDotProduct` | `GPUGraphVectorMADD`, `GPUGraphDotProduct` |
| `gpuSparseMatVec` | `GPUGraphSpMV` |
| `gpuRender` | `GPURenderOperation` |
| `composite` | Configured definition for `GPUCompositeOperation`, also exported from the root |

Pass operation descriptions directly to `graph.add([...])` to build a sequence.
Use `composite.bind(operations, {id})` when the group needs an identity. Scheduling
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

graph.add(gpuConnectedComponents, {
  offsets: 'offsets', neighbors: 'neighbors', vertexCount: 4, output: 'labels'
});
graph.add(gpuCompact, {
  input: 'labels', flags: 'keepVertex', output: 'selectedLabels', count: 'selectedCount'
});

const compiled = graph.compile(device, {outputs: ['selectedLabels', 'selectedCount']});
```

The first operation labels each vertex of a graph stored in compressed sparse row (CSR)
form. Supply one packed uint32 chunk for each CSR input. The offsets include a final
sentinel, so four vertices need five offsets. The operation uses the declared vertex count
to size the labels. It applies the existing bounded weak-components algorithm (32 iterations
by default); complete convergence depends on the graph and iteration budget.

The second operation reads the labels by name. The caller supplies one flag per vertex at
execution. `selectedCount` is the number of valid rows in the prefix of `selectedLabels`.
The caller can use both outputs and leave the intermediate `labels` to the graph.
See [compaction](./gpu-compaction-operation.md) for capacity and count semantics.

## Domain operations and persistent state

Both definitions below satisfy `GPUGraphOperation` and come from their domain entry points.

```ts
import {gpuVertexDegree} from '@luma.gl/graph/gpu-graph-algorithms';

const analysis = new GPUGraph();
analysis.addInput('rowStarts', {type: 'vector', format: 'uint32'});
analysis.add(gpuVertexDegree, {offsets: 'rowStarts', output: 'degrees', vertexCount: 3});
const program = analysis.compile(device, {outputs: ['degrees']});
const {degrees} = await program.run({inputs: {rowStarts}});
```

Supply one packed CSR offsets chunk with a final sentinel. For example, offsets
`[0, 2, 2, 3]` produce degrees `[2, 0, 1]`. The definition uses `bind` because
the output size comes from configuration. The caller owns the returned vector.

```ts
import {gpuAdvanceSpheres} from '@luma.gl/graph/gpu-physics';

const simulation = new GPUGraph();
simulation.addState('centers', {type: 'vector', format: 'float32x4'});
simulation.addInput('motion', {type: 'vector', format: 'float32x4'});
simulation.addInput('seconds', {type: 'scalar', format: 'float32'});
simulation.add(gpuAdvanceSpheres, {
  positions: 'centers', velocities: 'motion', timeStep: 'seconds'
});
const step = simulation.compile(device, {outputs: ['centers']});
const frame = {inputs: {motion: velocities, seconds: 1 / 60}, state: {centers: positions}};
await step.run(frame);
await step.run(frame);
```

This free-motion step uses the sphere world's packed rows: center XYZ and radius,
velocity XYZ and inverse mass. Each run advances moving centers by velocity times
timestep. Static and disabled spheres retain their positions. Collision solving,
gravity and contact history belong to the full sphere-world solver.

The definition declares `positions` with `access: 'read-write'` and has no produced
ports. Its WebGPU `lower` hook records commands against the supplied vectors.
The caller owns the sphere state and can bind another world's vectors to the same
compiled step. Destroy each compiled program and caller-owned vector after use.

## From sphere motion to selected IDs

A frame can advance spheres, test their new heights and compact the matching IDs
without a CPU readback between operations. This WebGPU example uses the
`centers`, `motion` and `seconds` declarations and the `gpuAdvanceSpheres`
step above. Append the following before compiling the simulation:

```ts
import {gpuCompact, gpuExpression} from '@luma.gl/graph/gpu-core';
import type {GPUVector} from '@luma.gl/graph/gpu-data';

simulation.addInput('ids', {type: 'vector', format: 'uint32'});
simulation.addInput('height', {type: 'scalar', format: 'float32'});
simulation.add(gpuExpression, {output: 'above', expression: 'centers.y > height'});
simulation.add(gpuCompact, {input: 'ids', flags: 'above', output: 'selected', count: 'count'});

const program = simulation.compile<Record<'selected' | 'count', GPUVector<'uint32'>>>(device, {
  outputs: ['selected', 'count']
});
const bindings = {inputs: {ids, motion: velocities, seconds: 1, height: 1}, state: {centers: positions}};
const encoder = device.createCommandEncoder();
const first = program.prepare(bindings);
const second = program.prepare(bindings);
first.encode(encoder);
second.encode(encoder);
device.submit(encoder.finish());
```

Both frames borrow the same positions. Each has its own selection and count;
only the first `count` IDs are valid, in source order. For IDs `[41, 17, 93]`
starting at heights `[0, 1.5, 2.5]` with vertical velocities `[1, -0.25, -1]`,
the first frame selects `[17, 93]` and the second selects `[41]`. A sphere
exactly at the threshold is excluded. Each ID corresponds to the center at
the same logical row; their physical chunk boundaries may differ.

The graph manages the intermediate `above` flags. After submission, destroy
both prepared executions and the encoder. Destroy each frame's `selected` and
`count` vectors after consuming them, and destroy the program when finished.
