# @luma.gl/graph/gpu-graph

Use this entry when writing a [custom operation lowering](https://luma.gl/next/docs/api-reference/graph/gpu-operation.md) or working directly with command passes, resource handles, and scheduling. A lowering can implement one logical operation as several physical passes.

For application code, start with the [graph authoring guide](https://luma.gl/next/docs/api-reference/graph/getting-started.md). Use `run()` for graph-managed submission. When `compiled.supportsCallerOwnedEncoding` is true, use `prepare()` to append commands to your own encoder.
