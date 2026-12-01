# GPU Graph module

`@luma.gl/graph` lets you describe a GPU computation as a graph of operations. One operation can produce a value that another consumes directly on the GPU. For example, you can filter rows, aggregate the selected values, and pass the result to a rendering step without reading the intermediate data back to JavaScript.

Start with [Getting started with graphs](https://luma.gl/next/docs/api-reference/graph/getting-started.md) to declare an input vector, add two operations, and run the graph. You can compile the graph once and supply new inputs on each run.

## Choose an entry point[​](#choose-an-entry-point "Direct link to Choose an entry point")

| Entry point                                                                                     | What it provides                                                                                                                        |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [`/gpu-data`](https://luma.gl/next/docs/api-reference/graph/entry-points/gpu-data.md)      | Buffer-backed data, vectors, and tables that preserve batch boundaries.                                                                 |
| [`/gpu-graph`](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-graph.md) | WebGPU graphs with named inputs and outputs, compute and render operations, mutable state, and GPU-controlled branches and loops.       |
| [`/gpu-simple-graph`](https://luma.gl/next/docs/api-reference/graph/gpu-simple-graph.md)   | Portable expression graphs and [lazy data and vector evaluators](https://luma.gl/next/docs/api-reference/graph/gpu-evaluation.md). |
| [`/arrow`](https://luma.gl/next/docs/api-reference/arrow.md)                               | Adapters for moving Apache Arrow data into and out of GPU storage.                                                                      |

[GPU Graph Modules](https://luma.gl/next/docs/api-reference/graph/compute-libraries.md) provide operations for tasks such as reductions, SQL queries, raster processing, and physics simulation. The [GPU Graph Cookbook](https://luma.gl/next/docs/api-reference/graph/gpu-graph-cookbook.md) shows how to combine operations in an application.
