# Naming graph operations

Use `graph.add(gpuCompact, bindings)` to bind a reusable WebGPU operation to named graph values. The definition describes its scalar and vector ports, output capacity, and WebGPU implementation. Each call adds a distinct occurrence. Supply actual input data when running the compiled graph.

## Choose a name[​](#choose-a-name "Direct link to Choose a name")

| What the API does                                     | Convention                                                                                                                                                  | Example                                                                       |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Describes work to add to a graph                      | A lower camel case `gpu` name for the GPU operation. Prefer a verb such as `compact`; a recognized algorithm name such as `connectedComponents` also works. | `graph.add(gpuExpression, props)`, `graph.add(gpuConnectedComponents, props)` |
| Attaches work immediately                             | A verb describing the mutation, with the destination graph as an argument                                                                                   | `appendEffects(graph, props)`                                                 |
| Represents an operation implementation                | A PascalCase class or interface                                                                                                                             | `GPUGraphOperationInstance`, `GPUCommandOperation`                            |
| Holds device resources or persistent simulation state | A noun with an explicit lifecycle                                                                                                                           | `GPUVector`, `GPURigidBodyWorld`                                              |

A definition describes an operation independently of any particular use. Pass its configuration to `graph.add(definition, configuration)`. The graph owns scheduling and intermediate allocation. An operation's `gpu` prefix describes where the work executes; check the operation's backend support separately. The connected-components and compaction example below requires WebGPU.

Export general-purpose definitions from `@luma.gl/graph`. Export domain definitions from the library that implements them. Existing expression built-ins such as `sqrt` and `sin` stay inside expressions, and evaluator functions retain their own API.

## GPU modules as graph libraries[​](#gpu-modules-as-graph-libraries "Direct link to GPU modules as graph libraries")

A domain library exports operations that read and produce named graph values. Keep shader code and command producers in the module that implements the work. A producer can also serve a lower-level command graph, so both entry points report the same GPU resource dependencies and scheduling costs. Applications import the operations they use directly.

Some libraries need a controller. For example, scientific advection exposes `gpuAdvectParticles` for one integration step; `ScientificFlowGraph` owns playback time, resident field snapshots and rotating particle buffers. The sphere world owns solver state across steps. These classes can orchestrate the same GPU work that an application composes itself. The fixed-step flow controllers can record into a `GPUGraphFrame`, share tentative buffers with rendering, and publish their clocks and buffer roles when the submitted frame completes.

## What can I pass to graph.add()?[​](#what-can-i-pass-to-graphadd "Direct link to What can I pass to graph.add()?")

For fixed-port operations, the two-argument form accepts a `GPUGraphOperation` definition and a map of its port names to graph value names. TypeScript infers the required keys from the definition. The definition's `lower(context, bindings, id)` hook constructs WebGPU commands for each use. The compiler supplies an ID unique to that lowering, including repeated iterations. Output ports can declare `capacityLike` to inherit an input vector's capacity and chunk boundaries.

The single-argument form accepts a step or a nested array of steps.

`GPUGraphStep` is the union of two independent interfaces. Both are exported from `@luma.gl/graph`. The graph binds each definition to a step when you call `add`.

| Step                        | What you supply                                                             | When to use it                                                                                                         |
| --------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GPUGraphOperationInstance` | An `id`, a semantic `type`, and optionally metadata and a resource contract | Describe work such as `gpuExpression.bind(props)` and let the compiler lower it.                                       |
| `GPUGraphCommandProducer`   | `getCommandNodes(graph)` returning a list of `GPUCommandGraphEntry` values  | Supply explicit commands or compose other producers. The method can use the target graph to declare scratch resources. |

A producer with fixed children can omit the graph argument. Here a single authoring step groups two producers. At compilation the command graph visits their children in order until it reaches concrete compute, render, or copy commands.

```
import type {GPUGraphCommandProducer} from '@luma.gl/graph/gpu-graph';



function sequence(first: GPUGraphCommandProducer, second: GPUGraphCommandProducer): GPUGraphCommandProducer {

  return {getCommandNodes: () => [first, second]};

}
```

Use `composite.bind(...)` for a named semantic operation that preserves children for inspection. Grouping execution nodes introduces no synchronization boundary.

The target convention for public GPU names reserves `GPU<Name>` and `GPU<Name>Props` outside an established family for a graph operation and its configuration. For instance, `GPUCompactProps` configures `gpuCompact`. Shared graph concepts use a family prefix such as `GPUGraph` or `GPUCommand`.

Shared types for operation authors use the `GPUGraphOperation` prefix. For example, `GPUGraphOperationContract` describes logical resource access, and a `GPUGraphOperationLowering` tells the compiler how to lower an operation.

## Command-graph contributions[​](#command-graph-contributions "Direct link to Command-graph contributions")

On a `GPUCommandGraph`, the two-argument form of `add` binds concrete graph views and typically takes an `id`. Before compiling, pass that ID and the same definition or query to `graph.getContribution(id, contributor)` to infer the result type and check which contributor produced it. Use `getContribution<Result>(id)` when a generic result needs a more specific type. Consumers use the returned views to declare resource dependencies. Use graph views within the graph that created them. A result returned as a concrete `GPUVector` can be imported into another graph. Encode its producer first and keep the owning compiled graph and any borrowed inputs alive through submission.

A library can offer both forms under the same definition. For example, `gpuEffects` takes named textures on `GPUGraph`. On `GPUCommandGraph`, it takes texture views and can bind temporal history and per-frame uniforms. Use `gpuEffects.commands(props)` when composing a nested command producer, and `gpuEffects.bind(props)` when composing a named step.

## Core operations[​](#core-operations "Direct link to Core operations")

Pass operation definitions to `GPUGraph.add`. Use the built-in `if` and `loop` methods for structured control flow. `gpuCompact`, `gpuMultiplyAdd`, and `gpuDotProduct` declare fixed scalar and vector ports. Configured definitions such as `gpuExpression` and `gpuUpload` take typed props. `GPUGraphOperation` describes both forms. An expression's `getContract(props)` derives its reads from the parsed expression. The same contract is used for compilation and can be inspected before adding the step:

```
const props = {expression: 'x * scale', output: 'scaled'};

const accesses = gpuExpression.getContract(props).values;

graph.add(gpuExpression, props);
```

Here `accesses` contains reads of `x` and `scale` and a write of `scaled`. For a nested body, `gpuExpression.bind(props)` creates the same bound occurrence without adding it to a graph.

```
import {GPUGraph, gpuUpload} from '@luma.gl/graph/gpu-graph';

import {gpuMultiplyAdd, gpuDotProduct} from '@luma.gl/graph/gpu-graph';



const graph = new GPUGraph();

graph.addInput('scale', {type: 'scalar', format: 'float32'});

graph.add(gpuUpload, {output: 'x', format: 'float32', data: new Float32Array([1, 2, 3])});

graph.add(gpuMultiplyAdd, {input: 'x', scale: 'scale', addend: 'x', output: 'y'});

graph.add(gpuDotProduct, {left: 'x', right: 'y', output: 'total'});

const compiledGraph = graph.compile(device, {outputs: ['total']});
```

Supply `scale` at execution. Multiply-add allocates `y` with the capacity and chunk partition of `x`. Dot product produces a scalar and can consume vectors with different chunk boundaries. Both definitions also accept typed compiler handles. For example, `gpuDotProduct.bind({left: inputVector, right: weightsVector, output: totalScalar})` can be nested in a bounded loop.

| `/gpu-graph` definition          | Configuration type                                     |
| -------------------------------- | ------------------------------------------------------ |
| `gpuExpression`                  | `GPUExpressionProps`                                   |
| `gpuUpload`, `gpuCopy`           | `GPUUploadProps`, `GPUCopyProps`                       |
| `gpuCompact`                     | `GPUCompactProps`                                      |
| `gpuReduce`, `gpuGroupAggregate` | `GPUReduceProps`, `GPUGroupAggregateProps`             |
| `gpuDrawFullscreen`              | `GPUDrawFullscreenProps`                               |
| `gpuCommand`                     | `GPUCommandProps`                                      |
| `cpuCallback`                    | `CPUCallbackProps`. The callback executes on the host. |

| Compiler authoring definition             | Configuration type                                                                           |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| `graph.if()`, `graph.loop()`              | `GPUGraphIfOptions`, `GPUGraphLoopOptions`                                                   |
| `gpuScalarLiteral`                        | `GPUScalarLiteralProps`                                                                      |
| `gpuScalarArithmetic`, `gpuScalarCompare` | `GPUScalarArithmeticProps`, `GPUScalarCompareProps`                                          |
| `gpuMultiplyAdd`, `gpuDotProduct`         | `GPUMultiplyAddProps`, `GPUDotProductProps`. Both accept named bindings or compiler handles. |
| `gpuSparseMatVec`                         | `GPUSparseMatVecProps`                                                                       |
| `gpuRender`                               | `GPURenderProps`                                                                             |
| `composite`                               | An array of steps and optional `GPUGraphCompositeProps`. Also available from `/gpu-graph`.   |

Use `graph.add(definition, props)` for a top-level step in `GPUGraph`. Use `definition.bind(props)` to create a step for a conditional, a loop, a group, or a compatible `GPUSimpleGraph`. Existing constructors with equivalent definitions are deprecated; their returned instance types still describe bound work.

Pass operation descriptions directly to `graph.add([...])` to build a sequence. Use `composite.bind(operations, {id, metadata})` when the group needs diagnostic details. Scheduling primitives such as `GPUScan` take concrete resource views and remain in the command API.

### When an operation still needs a class[​](#when-an-operation-still-needs-a-class "Direct link to When an operation still needs a class")

| Capability                                                  | Example                                                                                                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Immutable configuration over named values or concrete views | `gpuDGGSCellBoundary` supports both through `graph.add()`. It can use caller-supplied views or allocate transient outputs.          |
| Supply compatible parameters for each encoding              | `gpuProjectCoordinates` can select a compatible projection with `programParameter`. The upload is recorded in the caller’s encoder. |
| Own resources or simulation state across frames             | `GPURigidBodyWorld` retains solver resources. `gpuStepRigidBodyWorld` contributes an individual step.                               |
| Assemble command-level scheduling explicitly                | `GPUScan` accepts typed views so another producer can schedule it with its own scratch and dependencies.                            |

## Compose operations from two modules[​](#compose-operations-from-two-modules "Direct link to Compose operations from two modules")

```
import {GPUGraph, gpuCompact} from '@luma.gl/graph/gpu-graph';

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



const compiledGraph = graph.compile(device, {outputs: ['selectedLabels', 'selectedCount']});
```

The first operation labels each vertex of a graph stored in compressed sparse row (CSR) form. Supply one packed uint32 chunk for each CSR input. The offsets include a final sentinel, so four vertices need five offsets. The operation uses the declared vertex count to size the labels. It applies the existing bounded weak-components algorithm (32 iterations by default); complete convergence depends on the graph and iteration budget.

The second operation reads the labels by name. The caller supplies one flag per vertex at execution. `selectedCount` is the number of valid rows in the prefix of `selectedLabels`. The caller can use both outputs and leave the intermediate `labels` to the graph. See [compaction](https://luma.gl/next/docs/api-reference/graph/gpu-compaction-operation.md) for capacity and count semantics.

## Domain operations and persistent state[​](#domain-operations-and-persistent-state "Direct link to Domain operations and persistent state")

Both definitions below satisfy `GPUGraphOperation` and come from their domain entry points.

```
import {gpuVertexDegree} from '@luma.gl/graph/gpu-graph-algorithms';



const analysis = new GPUGraph();

analysis.addInput('rowStarts', {type: 'vector', format: 'uint32'});

analysis.add(gpuVertexDegree, {offsets: 'rowStarts', output: 'degrees', vertexCount: 3});

const program = analysis.compile(device, {outputs: ['degrees']});

const {degrees} = await program.run({inputs: {rowStarts}});
```

Supply one packed CSR offsets chunk with a final sentinel. For example, offsets `[0, 2, 2, 3]` produce degrees `[2, 0, 1]`. The definition uses `bind` because the output size comes from configuration. The caller owns the returned vector.

## From sphere motion to selected IDs[​](#from-sphere-motion-to-selected-ids "Direct link to From sphere motion to selected IDs")

A frame steps a caller-owned `GPUSphereWorld`, tests the solved heights and compacts the matching IDs. The world keeps its clock, orientations and contact history across frames. Bind its position and velocity buffers as two mutable graph values. Each vector must wrap the corresponding world buffer as one packed `float32x4` chunk starting at byte zero, with one row per body.

```
import {gpuStepSphereWorld} from '@luma.gl/graph/gpu-physics';

import {gpuCompact, gpuExpression} from '@luma.gl/graph/gpu-graph';

import type {GPUVector} from '@luma.gl/graph/gpu-data';



const simulation = new GPUGraph();

simulation.addState('centers', {type: 'vector', format: 'float32x4'});

simulation.addState('motion', {type: 'vector', format: 'float32x4'});

simulation.add(gpuStepSphereWorld, {world, positions: 'centers', velocities: 'motion'});

simulation.addInput('ids', {type: 'vector', format: 'uint32'});

simulation.addInput('height', {type: 'scalar', format: 'float32'});

simulation.add(gpuExpression, {output: 'above', expression: 'centers.z > height'});

simulation.add(gpuCompact, {input: 'ids', flags: 'above', output: 'selected', count: 'count'});



const program = simulation.compile<Record<'selected' | 'count', GPUVector<'uint32'>>>(device, {

  outputs: ['selected', 'count']

});

const bindings = {inputs: {ids, height: 1.01}, state: {centers: positions, motion: velocities}};

const encoder = device.createCommandEncoder();

const first = program.prepare(bindings);

const second = program.prepare(bindings);

first.encode(encoder);

second.encode(encoder);

device.submit(encoder.finish());
```

Both frames use the world's configured timestep. A sphere falling onto the floor can be below the selection threshold on the first frame and above it after the bounce on the second. Each selection contains the first `count` IDs in source order. The graph reads the updated centers directly from the solver's GPU storage.

For a command graph that already uses the world's buffers directly, call `commandGraph.add(world)`. Both APIs expand the same solver passes. `gpuAdvanceSpheres` remains available for constant-velocity motion.

The graph manages the intermediate `above` flags. After submission, destroy both prepared executions and the encoder. Destroy each frame's `selected` and `count` vectors after consuming them, and destroy the program when finished.

## Migrating constructor-based programs[​](#migrating-constructor-based-programs "Direct link to Migrating constructor-based programs")

At the top level, use `graph.add(definition, props)`. Inside an array, conditional, or loop, use `definition.bind(props)` to place a step in its parent's body. Keep the original operation IDs to preserve their names in diagnostics.

| Deprecated constructor                                                    | Definition                                                                                   |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `GPUCompositeOperation`                                                   | `composite.bind(steps, {id})`                                                                |
| `GPUConditionalOperation`, `GPULoopOperation`                             | `graph.if()`, `graph.loop()`                                                                 |
| `GPUGraphScalarLiteral`, `GPUGraphScalarOperation`                        | `gpuScalarLiteral`, then choose `gpuScalarArithmetic` or `gpuScalarCompare` for the operator |
| `GPUGraphSpMV`, `GPUGraphVectorMADD`, `GPUGraphDotProduct`                | `gpuSparseMatVec`, `gpuMultiplyAdd`, `gpuDotProduct`                                         |
| `GPUGraphGroupAggregation`, `GPUGraphReduction`                           | `gpuGroupAggregate`, `gpuReduce`                                                             |
| `GPUUploadOperation`, `GPUCopyOperation`, `GPUCompactionOperation`        | `gpuUpload`, `gpuCopy`, `gpuCompact`                                                         |
| `GPUExpressionOperation`, `GPUCPUOperation`                               | `gpuExpression`, `cpuCallback`                                                               |
| `GPUCommandOperation`, `GPURenderOperation`, `GPUFullscreenDrawOperation` | `gpuCommand`, `gpuRender`, `gpuDrawFullscreen`                                               |
