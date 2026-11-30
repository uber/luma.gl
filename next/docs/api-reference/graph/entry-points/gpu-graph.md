# @luma.gl/graph/gpu-graph

Import `GPUGraph` and operations such as `gpuExpression` here to declare inputs, compose operations, and compile a reusable graph. Use the same entry when writing a [custom operation lowering](https://luma.gl/next/docs/api-reference/graph/gpu-operation.md) or working directly with command passes, resource handles, and scheduling. A lowering can implement one logical operation as several physical passes.

For application code, start with the [graph authoring guide](https://luma.gl/next/docs/api-reference/graph/getting-started.md). Use `run()` for graph-managed submission. When `compiled.supportsCallerOwnedEncoding` is true, use `prepare()` to append commands to your own encoder.

For standalone compute or render work, this entry also exports [kernels and execution helpers](https://luma.gl/next/docs/api-reference/graph/entry-points/execution.md), including `Kernel`, `RenderKernel`, and `GPUReadbackRing`.

## Related imports[​](#related-imports "Direct link to Related imports")

* [`@luma.gl/graph/gpu-graph/diagnostics`](https://luma.gl/next/docs/api-reference/graph/entry-points/gpu-graph-diagnostics.md) Inspect a compiled graph with `inspectGPUGraphCompilation`. Observe command encodings with `GPUCommandGraphInspector`, capture buffers with `GPUBufferCapture`, and tune kernel selection with `GPUCommandGraphAutotuner`.
