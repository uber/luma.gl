# GPU Graph Cookbook

Use these recipes to build and run the [GPU Graph](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-graph.md) introduced in the overview.

| What you want to do                   | GPU Graph API                                                                                                                                            |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supply data when the graph runs       | [Declare a named input](https://luma.gl/next/docs/api-reference/graph/getting-started.md) with `graph.addInput()`.                                  |
| Connect operations                    | Use [`graph.add(operation, props)`](https://luma.gl/next/docs/api-reference/graph/gpu-operation.md) and refer to earlier outputs by name.           |
| Run steps conditionally or repeatedly | [Group the steps](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-control-flow-operation.md) with `graph.if()` or `graph.loop()`. |
| Choose which results to return        | Pass [`outputs`](https://luma.gl/next/docs/api-reference/graph/gpu-graph-values.md) to `graph.compile(device, {outputs})`.                          |
| Reuse the computation with new data   | Call [`compiledGraph.run({inputs})`](https://luma.gl/next/docs/api-reference/graph/gpu-graph-compilation.md) for each set of inputs.                |

## Grouped aggregation and scalar reduction[​](#grouped-aggregation-and-scalar-reduction "Direct link to Grouped aggregation and scalar reduction")

`gpuGroupAggregate` and `gpuReduce` are built-in semantic operations. They lower to the existing [GPUGroupAggregation](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-group-aggregation.md) and [GPUReduction](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-reduction.md) kernels without custom compiler registration:

```
import {

  GPUGraph, gpuGroupAggregate, gpuReduce

} from '@luma.gl/graph/gpu-graph';



const graph = new GPUGraph();

graph.addInput('keys', {type: 'vector', format: 'uint32'});

graph.addInput('weights', {type: 'vector', format: 'float32'});

graph.addInput('selection', {type: 'vector', format: 'uint32'});

graph

  .add(gpuGroupAggregate, {

    keys: 'keys', values: 'weights', mask: 'selection',

    output: 'groups', groupCount: 100, operation: 'sum'

  })

  .add(gpuReduce, {input: 'groups', output: 'domain', operation: 'extent'});

const compiledGraph = graph.compile(device, {outputs: ['groups', 'domain']});

const result = await compiledGraph.run({inputs: {keys, weights, selection}});

// Both outputs are GPUVectors. Readback is explicit.

result.groups.destroy();

result.domain.destroy();

compiledGraph.destroy();
```

### Inputs and outputs[​](#inputs-and-outputs "Direct link to Inputs and outputs")

* `gpuGroupAggregate` accepts dense `uint32` keys and an optional `uint32` mask. Nonzero mask values select rows; keys outside `[0, groupCount)` are ignored. `count` returns `uint32`; `sum`, `min`, `max`, and `mean` accept finite `float32` contributions and return `float32`. `groupCount` infers a packed result length. It can be omitted with the concrete compiler API when output dimensions are declared explicitly using `graph.compiler.vector(...)`.
* `gpuReduce` accepts scalar `uint32`, `sint32`, or `float32` inputs and an optional `uint32` mask. `sum`, `min`, and `max` return one row; `extent` returns two rows containing minimum and maximum. Output format matches input format.
* Logical references may be names or typed `GPUGraphVector` objects. Inputs retain their supported chunk/stride layouts and masks may have independent partitions. Destinations must be one packed chunk. Use `outputTargets` for caller-owned result storage; operation-defined results cannot overwrite inputs or `addState()`.

### Execution and ownership[​](#execution-and-ownership "Direct link to Execution and ownership")

The compiler uses existing kernels and graph-owned scratch storage. Operations encode no CPU readback. Inputs and caller-provided targets remain borrowed; returned results belong to the caller. Repeated executions reset grouped statistics, including empty groups. Empty counts and sums are zero; empty min/max/mean groups are NaN. Scalar reductions retain the underlying kernel's masking and nonfinite-value rules.
