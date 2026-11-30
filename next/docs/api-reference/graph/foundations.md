# Foundations

Start with the [graph authoring guide](https://luma.gl/next/docs/api-reference/graph/getting-started.md) to declare inputs, compose operations, and run a compiled graph.

| Import                                                                                        | Use it to                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`/gpu-graph`](https://luma.gl/next/docs/api-reference/graph/entry-points/gpu-graph.md)  | Build reusable WebGPU graphs and encode them into a caller-owned frame or [dispatch standalone kernels](https://luma.gl/next/docs/api-reference/graph/entry-points/execution.md). |
| [`/gpu-simple-graph`](https://luma.gl/next/docs/api-reference/graph/gpu-simple-graph.md) | Run portable numeric operations and evaluator recipes.                                                                                                                                 |
| [`/gpu-data`](https://luma.gl/next/docs/api-reference/graph/entry-points/gpu-data.md)    | Describe buffer ownership, typed chunks, vectors, and [tables](https://luma.gl/next/docs/api-reference/experimental/gpu-tables.md).                                               |
| [`/arrow`](https://luma.gl/next/docs/api-reference/arrow.md)                             | Convert, upload, or read back Apache Arrow data.                                                                                                                                       |
