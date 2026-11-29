# @luma.gl/graph/gpu-graph

Use this entry when writing a [custom operation lowering](https://luma.gl/next/docs/api-reference/graph/gpu-operation.md) or working directly with command passes, resource handles, and scheduling. A lowering can implement one logical operation as several physical passes.

For application code, start with the [package root](https://luma.gl/next/docs/api-reference/graph/getting-started.md). The same compiled program supports both submission through `run()` and appending commands to your encoder through `prepare()`.
