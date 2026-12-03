---
sidebar_label: WebGPU control-flow lowering
slug: /api-reference/experimental/gpu-core/webgpu-runtime-control
---

import {GPUOperationContract} from '@site/src/components/docs/gpu-operation-contract';

# WebGPU runtime control-flow lowering

## Overview

WebGPU has indirect compute dispatch but no executable graph loop or device-side command launch. luma.gl therefore lowers semantic runtime control flow into a bounded command sequence whose individual compute dispatches are enabled or disabled entirely on the GPU.

<GPUOperationContract operation="webgpu-runtime-control" />

## Logical predicate state

A `GPUGraph` declares backend-independent scalar state:

```ts
const active = program.compiler.scalar('active', 'uint32');
```

A control-flow predicate references that logical scalar. Zero means false; non-zero means true. The semantic program contains no WebGPU buffer or binding.

During WebGPU compilation each logical scalar is materialized as a `GPUScalar` in the graph's packed `GPUValueArena`. `compilation.scalars` exposes the resulting backend bindings for diagnostics and native WebGPU lowerers.

## Exact dispatch geometry

A runtime-conditioned compute node must declare the exact direct workgroup dimensions it would normally dispatch:

```ts
setGPUComputeDispatchWorkgroups(node, [x, y, z]);
```

This is deliberately separate from `maximumWorkgroupCount`. A workload estimate is not execution geometry and must never be guessed into an indirect command.

## Conditional lowering

For a compute node with true dispatch `[x,y,z]`, the compiler inserts a tiny gate update before the node:

```text
logical uint32 predicate
        |
        v
GPU gate update
        |
        +-- false -> indirect args [0,y,z]
        |
        +-- true  -> indirect args [x,y,z]
        v
original compute node
  dispatch() redirected to dispatchIndirect()
```

No predicate readback reaches JavaScript.

## Loop lowering

WebGPU cannot repeat an arbitrary multi-dispatch body dynamically, so a semantic loop becomes a bounded sequence:

```text
GPULoopOperation max=256
        |
        v
iteration 0: gated body
iteration 1: gated body
...
iteration 255: gated body
```

The body may update the logical predicate scalar. Each later gate reads the new GPU value. Once it becomes zero, later indirect dispatches execute zero workgroups.

`minimumIterations` leaves the requested initial iterations ungated before runtime convergence begins.

This differs from a future CUDA backend, where the same semantic loop may lower to a native CUDA Graph conditional WHILE node.

## Migration constraint

Dynamic runtime control requires exact dispatch geometry. Existing legacy `getCommandNodes()` contributors can participate only after their compute-node descriptors opt into `setGPUComputeDispatchWorkgroups()`. Native semantic operation lowerers should provide this metadata as part of their WebGPU realization.

The compiler rejects missing geometry rather than assuming a one-dimensional dispatch.

## Nested predicates

Nested predicates are combined into graph-owned uint32 conjunction values. Each gated dispatch
uses the conjunction of its active conditions, preserving outer conditions inside nested loops
and conditionals without CPU readback.
