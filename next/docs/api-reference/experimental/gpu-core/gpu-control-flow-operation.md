# GPU Graph control flow

## Overview[​](#overview "Direct link to Overview")

Use `graph.if(predicate, body)` to guard a sequence of operations and `graph.loop(options, body)` to repeat one. A body receives a `GPUGraphScope` with the same `add`, `if`, and `loop` methods as the graph. Return the scope to capture its steps. Each control-flow method returns the enclosing graph or scope for chaining.

```
graph

  .loop(

    {id: 'solve', predicate: keepGoing, maximumIterations: 20},

    scope =>

      scope.if(hasUpdate, branch =>

        branch

          .add(gpuCopy, {input: 'next', target: 'state'})

          .add(gpuCopy, {input: 'nextMetric', target: 'metric'})

      )

  )

  .add(gpuCopy, {input: 'state', output: 'result'});
```

Here `state` and `metric` are mutable vectors declared on the enclosing graph. `keepGoing` and `hasUpdate` refer to scalar values written by graph operations. The body callbacks run once when you add the control flow. During execution, the GPU evaluates the predicates and runs the captured steps. Use named resources from the enclosing graph inside any nested scope.

## At a glance

| Question                 | Answer                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------ |
| **Problem**              | Represent bounded loops and conditional branches in a backend-independent program.   |
| **Reads / writes**       | Predicates reference logical uint32 scalar state; child operations declare data use. |
| **Ownership**            | Control operations own semantic hierarchy but no buffers or command submission.      |
| **Output contract**      | A bounded operation subtree with explicit predicate and iteration semantics.         |
| **Expected work**        | Maximum iterations provide a static upper bound for backend planning.                |
| **Chunks**               | Child operations retain their declared logical shapes and chunk behavior.            |
| **Conditions / budgets** | WebGPU lowers runtime predicates to bounded GPU-gated indirect dispatch sequences.   |
| **Neighborhood**         | logical predicate + operation body → control-flow lowering → conditioned nodes.      |

**Cost**Bounded lowering may materialize commands for every possible iteration.

**Common mistake**Do not model an unbounded device loop or read predicates back between iterations.

## Predicates and iteration bounds[​](#predicates-and-iteration-bounds "Direct link to Predicates and iteration bounds")

A `GPUGraphPredicate` references a logical `uint32` scalar. Zero is false and any nonzero value is true. An optional `expression` describes the condition in reports.

```
const active = graph.compiler.scalar('active', 'uint32');

const keepGoing = {

  id: 'residual-above-tolerance',

  source: 'gpu' as const,

  value: active,

  expression: 'residualSquared > toleranceSquared'

};
```

Every loop requires a positive `maximumIterations`. Use `minimumIterations` for iterations that must execute before the predicate is tested. Omit the predicate to execute the bounded body a fixed number of times. For a convergence loop, update the predicate's scalar inside the body so the next iteration can see the new result.

## Lowering and inspection[​](#lowering-and-inspection "Direct link to Lowering and inspection")

On WebGPU, fixed-count loops expand into a bounded sequence of commands. For an `if` or a loop with a predicate, the compiler gates eligible compute commands with GPU-written indirect arguments. Each gated command needs exact dispatch geometry. See [WebGPU runtime control](https://luma.gl/next/docs/api-reference/experimental/gpu-core/webgpu-runtime-control.md) for the execution contract.

The graph's operation tree retains the branch or loop and its captured children. The lowering report links any expanded command nodes to that semantic path. Set an explicit `id` on important branches and loops so reports identify them by name.
