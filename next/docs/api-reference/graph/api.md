# @luma.gl/graph/api

Use [GPUData](https://luma.gl/next/docs/api-reference/graph/gpu-data.md) and [GPUVector](https://luma.gl/next/docs/api-reference/graph/gpu-vector.md) for buffer-backed values. Organize vectors into columns and preserve batch boundaries with [GPU tables](https://luma.gl/next/docs/api-reference/experimental/gpu-tables.md).

[DynamicBuffer](https://luma.gl/next/docs/api-reference/graph/api/dynamic-buffer.md) and [DynamicTexture](https://luma.gl/next/docs/api-reference/graph/api/dynamic-texture.md) wrap core resources whose backing allocation can change. Dynamic textures can also initialize from asynchronous image data.

Import `GPUGraph` and operations such as `gpuExpression` here to declare inputs, compose operations, and compile a reusable graph. Use the same entry when writing a [custom operation lowering](https://luma.gl/next/docs/api-reference/graph/gpu-operation.md) or working directly with command passes, resource handles, and scheduling. A lowering can implement one logical operation as several physical passes.

For an overview of graph inputs, operations, and control flow, start with the [GPU Graph guide](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-graph.md). The [getting started tutorial](https://luma.gl/next/docs/api-reference/graph/getting-started.md) walks through compiling and running a graph. Use `run()` for graph-managed submission. When `compiledGraph.supportsCallerOwnedEncoding` is true, use `prepare()` to append commands to your own encoder.

For standalone compute or render work, this entry also exports [kernels and execution helpers](https://luma.gl/next/docs/api-reference/graph/entry-points/execution.md), including `Kernel`, `RenderKernel`, and `GPUReadbackRing`.

## Related imports[​](#related-imports "Direct link to Related imports")

* [`@luma.gl/graph/api/diagnostics`](https://luma.gl/next/docs/api-reference/graph/api/diagnostics.md) Inspect a compiled graph with `inspectGPUGraphCompilation`. Observe command encodings with `GPUCommandGraphInspector`, capture buffers with `GPUBufferCapture`, and tune kernel selection with `GPUCommandGraphAutotuner`.
