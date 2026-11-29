# Getting started with graphs

A graph describes a GPU computation before its input data is supplied. Declare the external inputs, add operations, choose the results you want to keep, and compile. Each execution binds actual data; operations define intermediate values and the graph manages their storage.

Start with `GPUGraph` on a WebGPU device. For the shared expression subset on WebGL, use [`GPUSimpleGraph`](https://luma.gl/next/docs/api-reference/graph/gpu-simple-graph.md). A semantic operation is not automatically portable between the two implementations.

## 1. Describe the computation[​](#1-describe-the-computation "Direct link to 1. Describe the computation")

```
import {GPUGraph, GPUExpressionOperation, gpuGraph} from '@luma.gl/graph';



const graph = new GPUGraph();

graph.addInput('values', gpuGraph.vector('float32'));

graph.addInput('scale', gpuGraph.scalar('float32'));

graph.add([

  new GPUExpressionOperation({output: 'scaled', expression: 'values * scale'}),

  new GPUExpressionOperation({output: 'result', expression: 'scaled + 1'})

]);
```

Names connect operations. `values` and `scale` are inputs; `scaled` and `result` are produced values. There is no separate declaration or buffer allocation for either produced value. Add producers before consumers. The [expression reference](https://luma.gl/next/docs/api-reference/graph/gpu-expression-operation.md) explains functions, casts, typed rows, component access, and selection.

`gpuGraph.vector('float32')` describes the stored row format, not its length. Length and chunk boundaries come from the `GPUVector` supplied for each execution. A `float32x3` vector has three components per row; it is not three separate graph values. `gpuGraph.scalar('float32')` accepts a JavaScript number at execution time.

## 2. Compile once, supply data per execution[​](#2-compile-once-supply-data-per-execution "Direct link to 2. Compile once, supply data per execution")

Compile once. For this example, `values` is a caller-owned `GPUVector` with one chunk containing three float32 rows: `[1, 2, 3]`. The [executable walkthrough](https://github.com/visgl/luma.gl/blob/master/examples/v10/gpu-simple-graph/src/run-and-encode.ts) includes the upload, readback, and cleanup on failure.

```
const compiled = graph.compile(device, {outputs: {result: gpuGraph.vector('float32')}});

const {result} = await compiled.run({inputs: {values, scale: 2}});

try {

  const chunk = result.data[0];

  const bytes = await chunk.buffer.readAsync(chunk.byteOffset, 12);

  // new Float32Array(bytes.buffer, bytes.byteOffset, 3) contains [3, 5, 7].

} finally {

  result.destroy();

}
```

On this GPU-only path, `run()` submits the work. Reading the bytes waits for the result. Keep `compiled` and `values` for the second invocation below.

## 3. Understand ownership[​](#3-understand-ownership "Direct link to 3. Understand ownership")

| Resource                           | Owner              | Cleanup                                                                    |
| ---------------------------------- | ------------------ | -------------------------------------------------------------------------- |
| Input vector and initialized state | Caller             | Keep alive through submission and subsequent uses                          |
| Unselected operation result        | Prepared execution | Compiler-managed transient storage; eligible results can reuse allocations |
| Returned allocated output          | Caller             | Destroy when no longer needed by submitted or future consumers             |
| Caller-supplied output target      | Caller             | Borrowed by the execution; never destroyed by graph cleanup                |
| Reusable compiled graph            | Caller             | Destroy after its executions have been submitted or abandoned              |

Chunk boundaries are preserved. Expressions require matching vector-input partitions; the graph does not silently concatenate or repack data. Reuse is within one invocation, not a cache shared between concurrent executions. See [values and storage](https://luma.gl/next/docs/api-reference/graph/gpu-graph-values.md) for state, targets, lifetime rules, and allocation limits.

## 4. Compose with a frame[​](#4-compose-with-a-frame "Direct link to 4. Compose with a frame")

Use the same compiled graph and input vector with a new scale. Here a buffer copy stands in for the next consumer in a frame. Both commands use the caller's encoder. When accepting a compiled graph from another component, check `compiled.supportsCallerOwnedEncoding` before preparing it. If false, use `await compiled.run(bindings)` and consume the returned outputs after it resolves.

```
import {Buffer} from '@luma.gl/core';



const readback = device.createBuffer({byteLength: 12, usage: Buffer.MAP_READ | Buffer.COPY_DST});

const execution = compiled.prepare({inputs: {values, scale: 3}});

const encoder = device.createCommandEncoder();

execution.encode(encoder);

const chunk = execution.outputs.result.data[0];

encoder.copyBufferToBuffer({

  sourceBuffer: chunk.buffer instanceof Buffer ? chunk.buffer : chunk.buffer.buffer,

  sourceOffset: chunk.byteOffset,

  destinationBuffer: readback,

  size: 12

});

device.submit(encoder.finish());

encoder.destroy();

execution.destroy();

execution.outputs.result.destroy();

const bytes = await readback.readAsync();

// new Float32Array(bytes.buffer, bytes.byteOffset, 3) contains [4, 7, 10].

readback.destroy();

values.destroy();

compiled.destroy();
```

If encoding fails, discard the unsubmitted encoder before releasing execution scratch and the selected output. A prepared execution encodes once. See [values and state](https://luma.gl/next/docs/api-reference/graph/gpu-graph-values.md#caller-owned-encoding) for the detailed lifetime rules and [CPU and GPU data flow](https://luma.gl/next/docs/api-reference/graph/data-flow.md) for programs with asynchronous CPU stages.

## Where to go next[​](#where-to-go-next "Direct link to Where to go next")

* [Graph inputs, results, and state](https://luma.gl/next/docs/api-reference/graph/gpu-graph-values.md): declarations, execution bindings, ownership, and sizing.
* [Expression syntax](https://luma.gl/next/docs/api-reference/graph/gpu-expression-operation.md): the built-in expression operation shared with SimpleGraph.
* [GPUOperation contracts](https://luma.gl/next/docs/api-reference/graph/gpu-operation.md): define a logical operation and supply its lowering.
* [Command-graph concepts](https://luma.gl/next/docs/api-reference/experimental/gpu-core/concepts.md): passes, hazards, transient resources, and scheduling beneath the operation API.
* [Evaluator operations](https://luma.gl/next/docs/api-reference/graph/operations.md): the separate lazy evaluator API, including operations outside the shared expression subset.

To see why operations need intermediate values, try the [interactive visibility pipeline](https://luma.gl/next/docs/api-reference/experimental/gpu-core/tutorial.md). Toggle a row and trace it from input to draw. The [compiler diagram](https://luma.gl/next/docs/api-reference/experimental/gpu-core/concepts.md) then shows when two named temporaries can occupy the same physical buffer.
