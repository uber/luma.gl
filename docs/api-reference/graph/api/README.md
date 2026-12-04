---
slug: /api-reference/graph/api
---

# @luma.gl/graph/api

Use [GPUData](gpu-data.mdx) and [GPUVector](gpu-vector.mdx) for buffer-backed values. Organize vectors into columns and preserve batch boundaries with [GPU tables](tables.mdx).

[DynamicBuffer](dynamic-buffer.md) and [DynamicTexture](dynamic-texture.md) wrap core resources whose backing allocation can change. Dynamic textures can also initialize from asynchronous image data.

Import `GPUGraph` and operations such as `gpuExpression` here to declare inputs, compose operations, and compile a reusable graph. Use the same entry when writing a [custom operation lowering](gpu-operation.md) or working
directly with command passes, resource handles, and scheduling. A lowering can implement one
logical operation as several physical passes.

For an overview of graph inputs, operations, and control flow, start with the [GPU Graph guide](gpu-graph.md). The [getting started tutorial](getting-started.md) walks through compiling and running a graph.
Use `run()` for graph-managed submission. When `compiledGraph.supportsCallerOwnedEncoding`
is true, use `prepare()` to append commands to your own encoder.

For standalone compute or render work, this entry also exports [kernels and execution helpers](kernels.md), including `Kernel`, `RenderKernel`, and `GPUReadbackRing`.

## Related imports

- [`@luma.gl/graph/api/diagnostics`](diagnostics.md) Inspect a compiled graph with `inspectGPUGraphCompilation`. Observe command encodings with `GPUCommandGraphInspector`, capture buffers with `GPUBufferCapture`, and tune kernel selection with `GPUCommandGraphAutotuner`.
