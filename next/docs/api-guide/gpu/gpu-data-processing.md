# Choosing a GPU Data-Processing API

[Buffers and memory](https://luma.gl/next/docs/api-guide/gpu/gpu-memory.md)[Ownership](https://luma.gl/next/docs/api-guide/gpu/resource-ownership.md)[Layouts and bindings](https://luma.gl/next/docs/api-guide/gpu/gpu-memory-layouts.md)[Data processing](https://luma.gl/next/docs/api-guide/gpu/gpu-data-processing.md)

luma.gl offers several ways to transform data on the GPU. The right starting point depends mainly on whether your application must run on WebGL, how much control it needs over command submission, and whether the computation is a single transformation or a reusable multi-pass workflow.

## Which API Should I Use?[​](#which-api-should-i-use "Direct link to Which API Should I Use?")

| Start with                                                                                                   | Use it when                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`GPUGraph`](https://luma.gl/next/docs/api-reference/graph/getting-started.md)                          | You want named runtime inputs, operation-defined outputs, and compiler-managed intermediate storage on WebGPU, with convenient or caller-owned submission. |
| [`GPUSimpleGraph` expressions](https://luma.gl/next/docs/api-reference/graph/gpu-simple-graph.md)       | You want the shared `GPUExpressionOperation` subset on WebGL and WebGPU, with new inputs on each execution.                                                |
| [`@luma.gl/graph/gpu-simple-graph`](https://luma.gl/next/docs/api-reference/graph/gpu-evaluation.md)    | You want portable, composable data operations that run on CPU, WebGL, or WebGPU.                                                                           |
| [`GPUCommandGraph`](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-command-graph.md) | You are building a WebGPU-only, multi-pass workflow and need explicit control over resources, command encoding, and temporary memory.                      |
| [`Computation`](https://luma.gl/next/docs/api-reference/engine/compute/computation.md)                  | You want to write and dispatch one custom WebGPU compute shader directly.                                                                                  |
| [`BufferTransform`](https://luma.gl/next/docs/api-reference/engine/compute/buffer-transform.md)         | You want to write a custom WebGL transform-feedback operation directly.                                                                                    |

Use reusable graph expressions when types and operations stay fixed while input data changes. Use evaluator operations for their broader lazy operation set and cached materialization. Choose the lower-level command graph when you need to author passes and resource descriptors directly. These APIs have distinct ownership and backend contracts; the [graph overview](https://luma.gl/next/docs/api-reference/graph.md) compares them.

## GPUGraph[​](#gpugraph "Direct link to GPUGraph")

Declare inputs with `addInput()` and state with `addState()`. Operations added through `add()` define their own results. `compile(device, {outputs})` creates a reusable program; `run({inputs, state, outputTargets})` prepares and submits one invocation. `prepare()` instead exposes outputs and lets the caller encode into a larger frame. Unselected operation-defined vectors can reuse transient storage within an invocation. See the [complete example](https://luma.gl/next/docs/api-reference/graph/getting-started.md) and [ownership rules](https://luma.gl/next/docs/api-reference/graph/gpu-graph-values.md).

## GPGPU Evaluators[​](#gpgpu-evaluators "Direct link to GPGPU Evaluators")

The `@luma.gl/graph/gpu-simple-graph` module presents computation as lazy values. Operations such as `add()`, `gather()`, and `interleave()` return a `GPUDataEvaluator`; no work runs until the result is evaluated.

```
import {add, multiply} from '@luma.gl/graph/gpu-simple-graph';



const adjusted = add(multiply(sourceData, 2), 1);

const result = await adjusted.evaluate(device);
```

The same expression can use the CPU, WebGL, or WebGPU backend selected for the evaluation device. GPGPU allocates packed output storage automatically and is a good fit when the application thinks in terms of input and output values rather than passes and intermediate resources.

Portable evaluator operations have CPU, WebGL, and WebGPU handlers. APIs exported only from a backend-specific entry point, such as a WebGPU-only helper, do not carry that portability guarantee.

## GPUCommandGraph[​](#gpucommandgraph "Direct link to GPUCommandGraph")

`GPUCommandGraph` presents computation as a reusable WebGPU command workflow. The application declares logical buffers and textures, adds compute, render, and copy nodes, then compiles the graph. The compiled graph can be encoded repeatedly with new parameters or compatible imported resources.

The graph is useful when an application needs to:

* combine several compute, copy, and render passes in one command stream;
* order reads and writes to shared resources safely;
* reuse temporary buffers and textures whose lifetimes do not overlap;
* run vector-wide algorithms such as scan, compaction, reduction, histogram, or grid binning; or
* control when the command encoder is finished and submitted.

The command graph deliberately remains WebGPU-only. Its compute passes, storage resources, texture hazards, and explicit command encoding do not map directly to WebGL transform feedback or CPU execution.

## Evaluators and command graphs compared[​](#evaluators-and-command-graphs-compared "Direct link to Evaluators and command graphs compared")

| Concern             | GPGPU evaluators                                                     | `GPUCommandGraph`                                                                 |
| ------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Backend support     | CPU, WebGL, and WebGPU                                               | WebGPU only                                                                       |
| Programming model   | Functional operations that produce lazy values                       | Explicit resources and compute, render, or copy nodes                             |
| Execution           | `await evaluator.evaluate(device)`                                   | Prefer `await compileAsync()`, then encode into a caller-owned command encoder    |
| Submission          | Managed by the selected backend                                      | Controlled by the application                                                     |
| Reuse               | Materialized results are cached                                      | A compiled workflow can be encoded repeatedly                                     |
| Temporary memory    | Output buffers come from a reusable pool                             | Graph compilation aliases compatible transients with non-overlapping lifetimes    |
| Ordering            | Follows evaluator dependencies                                       | Uses explicit dependencies and conflicting resource accesses                      |
| Outputs             | Packed storage is allocated automatically                            | Outputs are imported caller-owned resources or graph-owned transients             |
| Data model          | `GPUData`, `GPUDataView`, and chunk-preserving `GPUVectorEvaluator`  | Graph handles plus typed data and vector views                                    |
| Chunk behavior      | Vector mapping normally transforms each chunk independently          | Selected primitives treat all chunks as one logical sequence                      |
| Operation strengths | Arithmetic, expressions, gather, select, swizzle, and row transforms | Scan, compaction, sort, reduction, histogram, grid binning, rendering, and copies |

Neither API is intended to replace the other. GPGPU provides a convenient portable vocabulary for computed values. The command graph manages a complete WebGPU execution and its physical resources.

## Using Them Together Today[​](#using-them-together-today "Direct link to Using Them Together Today")

The two APIs exchange caller-owned table resources without repacking them. A materialized GPGPU result is a `GPUVector`, which can be imported into a command graph:

```
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';



const evaluatedVector = await adjusted.evaluate(webgpuDevice);



const graph = new GPUCommandGraph(webgpuDevice);

const graphInput = graph.importGPUVector('adjusted', evaluatedVector);
```

In the other direction, allocate a `GPUData` or `GPUVector`, import it as a graph output, submit the encoded graph, and then pass the same caller-owned data to a GPGPU operation. Both systems borrow imported storage; ownership stays with the caller.

This boundary has several current limitations:

* GPGPU evaluation and command-graph encoding remain separate execution steps.
* Submit graph work before evaluating a GPGPU expression that consumes its output.
* Graph-owned transient allocations cannot escape the graph. Use an imported caller-owned output for data that another system must consume.
* `GPUCommandGraph.importGPUVector()` currently accepts fixed-width, non-interleaved vectors.
* There is no automatic lowering from an evaluator expression into command-graph nodes.

## Integration Direction[​](#integration-direction "Direct link to Integration Direction")

A useful future integration would preserve GPGPU as the portable, value-oriented API while allowing its evaluator expressions to use `GPUCommandGraph` as an optimized WebGPU execution target. On WebGL and CPU devices, the same expressions would continue using their existing backends.

Such an integration would:

* share `GPUDataView` layout metadata between evaluators and graph resources;
* let WebGPU operation implementations encode work without submitting each operation separately;
* lower one evaluator dependency graph into command-graph nodes and transients;
* keep independently mapped chunks distinct from vector-wide algorithms; and
* expose graph primitives as portable GPGPU operations only when equivalent CPU and WebGL implementations exist.

This describes an architectural direction, not a currently available API. Applications should use the explicit resource boundary described above today.

## Related Pages[​](#related-pages "Direct link to Related Pages")

* [GPGPU overview](https://luma.gl/next/docs/api-reference/graph/gpu-evaluation.md)
* [GPGPU operations](https://luma.gl/next/docs/api-reference/graph/operations.md)
* [GPU evaluators](https://luma.gl/next/docs/api-reference/graph/gpu-data-evaluator.md)
* [GPUCommandGraph](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-command-graph.md)
* [GPU tables](https://luma.gl/next/docs/api-guide/gpu/gpu-tables.md)
* [Issuing GPU commands](https://luma.gl/next/docs/api-guide/gpu/gpu-commands.md)
