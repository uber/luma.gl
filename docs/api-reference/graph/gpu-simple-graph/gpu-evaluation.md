---
slug: /api-reference/graph/gpu-evaluation
title: GPU evaluator programming
description: Evaluate portable GPU data operations and compose vectors, custom operations, and precision-aware compute workflows.
---

import {GPGPUDocsTabs} from '@site/src/components/docs/gpgpu-docs-tabs';

# GPU evaluator programming

<GPGPUDocsTabs active="overview" />

The `@luma.gl/graph/gpu-simple-graph` entry point exports lazy evaluators for transforming GPU data. Use `GPUDataEvaluator` for a single chunk and `GPUVectorEvaluator` to apply a transform across the chunks of a column.

## Evaluate a lazy expression

```ts
import {GPUDataEvaluator, add, cleanEvaluate} from '@luma.gl/graph/gpu-simple-graph';

const values = GPUDataEvaluator.fromArray(new Float32Array([1, 2, 3]), {size: 1});
const adjusted = add(values, GPUDataEvaluator.fromConstant(0.5));
await cleanEvaluate(device, adjusted);
const result = await adjusted.evaluate(device);
```

Operations stay lazy until evaluation. `cleanEvaluate()` retains the requested output and releases
intermediate evaluator results. The evaluator owns the materialized result. Call `adjusted.destroy()` after its last use.

## Decisions and tradeoffs

- Prefer GPGPU evaluators when portability and expression composition matter most.
- Prefer `@luma.gl/graph/gpu-primitives` when WebGPU-only scheduling, GPU-written work counts, or multi-pass resource
  planning matter more than backend portability.
- Preserve source chunks in GPU vectors and tables instead of silently repacking streaming data.
- Avoid readback between operations unless the CPU actually needs the result.

## Common mistakes

- Evaluating every intermediate expression separately instead of evaluating the final expression.
- Treating GPU memory layout and shader value types as the same contract.
- Choosing a command graph for a single simple operation that has no scheduling problem to solve.

## Next steps

- [GPU Evaluations](/docs/api-guide/gpu/gpu-evaluations)

- [GPU physics: background and architecture](/docs/api-guide/gpu/gpu-physics)

- [Choosing a GPU data-processing API](/docs/api-guide/gpu/gpu-data-processing)
- [GPU tables](/docs/api-guide/gpu/gpu-tables)
- [Tabular data in WGSL](/docs/api-guide/gpu/tabular-data-in-wgsl)
- [GPU floating-point precision](/docs/api-guide/shaders/gpu-floating-point-precision)

## API Reference

- [`Operations`](/docs/api-reference/graph/operations)
- [`Custom Operations`](/docs/api-reference/graph/custom-operation)
- [`GPU Evaluators`](/docs/api-reference/graph/gpu-data-evaluator)
- [`GPU Data`](/docs/api-reference/graph/gpu-data)
- [GPU time series](/docs/api-reference/experimental/gpu-timeseries): exact chart envelopes over chunked uniform samples.
- [`cleanEvaluate`](/docs/api-reference/graph/clean-evaluate)

## GPU Graph package

Graph-based submodules now belong to [`@luma.gl/graph`](/docs/api-reference/graph). Import graph subpaths from that package; GPU data primitives remain in `@luma.gl/graph/gpu-data`.

| Subpath | Reference |
| --- | --- |
| `gpu-data` | [GPU Data and GPUVector storage](/docs/api-reference/graph/gpu-data) |
| `gpu-graph` | [GPUCommandGraph execution scheduling](/docs/api-reference/experimental/gpu-core/gpu-command-graph) |
| `gpu-core` | [Compute primitives, programs, and execution helpers](/docs/api-reference/experimental/gpu-core) |
| `gpu-graph-algorithms` | [Graph analytics and layouts](/docs/api-reference/experimental/gpu-graph) |
| `gpu-parse` | [Encoded columnar page decoding](/docs/api-reference/graph/gpu-parse) |
| `gpu-physics` | [GPU-resident physics](/docs/api-reference/graph/gpu-physics) |
| `gpu-vector-search` | [Similarity search](/docs/api-reference/graph/gpu-vector-search) |
| `gpu-timeseries` | [Time series and chart envelopes](/docs/api-reference/experimental/gpu-timeseries) |
| `gpu-geometry` | [Geometry computations](/docs/api-reference/graph/gpu-geometry) |
| `gpu-pointcloud` | [Point-cloud operations](/docs/api-reference/graph/gpu-pointcloud) |
| `gpu-dggs` | [Discrete global grids](/docs/api-reference/experimental/gpu-dggs) |
| `gpu-h3` | [H3 cell projection](/docs/api-reference/experimental/gpu-h3) |
| `gpu-a5` | [A5 cell projection](/docs/api-reference/experimental/gpu-a5) |

## GPU Physics

The experimental [GPU physics](../gpu-physics/README.md) subpath provides separate sphere
and rigid-body worlds with GPU-resident state, explicit ownership and diagnostics.
It requires WebGPU; see the world references for supported shapes and limits.

## GPU Data Primitives

The experimental `@luma.gl/graph/gpu-data` subpath provides Arrow-independent GPU storage
primitives for compute and rendering. It is not re-exported from the `@luma.gl/graph/gpu-simple-graph` root in
v9.4.

- [`GPUData`](/docs/api-reference/graph/gpu-data) owns or borrows one GPU buffer and its typed row
  metadata.
- [`GPUDataView`](/docs/api-reference/graph/gpu-data-view) describes a non-owning slice or child
  view.
- [`GPUVector`](/docs/api-reference/graph/gpu-vector) preserves an ordered list of `GPUData`
  chunks.
- [`GPUConstant`](/docs/api-reference/graph/gpu-constant) represents one fixed-width value shared
  across logical rows.
- [`GPUVectorFormat`](/docs/api-reference/graph/gpu-vector-format) describes stored bytes
  independently from shader-facing value types.
- [`GPU Vector Search`](/docs/api-reference/graph/gpu-vector-search) performs exact, bounded
  similarity search over borrowed fixed-size GPU rows.

Each `GPUData` owns or borrows exactly one buffer. A `GPUVector` does not own a separate raw buffer;
it preserves its ordered `GPUData` chunks and their source batch boundaries. Packing and repacking
are explicit higher-level operations, never side effects of append or streaming.

Runtime format strings describe GPU memory, including fixed-width formats such as `float32x3`,
normalized formats such as `unorm8x4`, and variable-length formats such as
`vertex-list<float32x3>`. Shader compatibility is checked at adapter and model boundaries.

[`@luma.gl/graph/gpu-data`](/docs/api-reference/experimental/gpu-tables) adds record
batches, schemas, table bindings, computations, and planners above these primitives.
[`@luma.gl/graph/arrow`](/docs/api-reference/arrow) converts Apache Arrow inputs to the shared GPU data
objects; the GPU data types do not depend on Apache Arrow.

## Installing

```bash
npm install @luma.gl/graph
```

## Usage

Interleaving two buffers together

```ts
import {luma} from '@luma.gl/core/api';
import {webgl2Adapter} from '@luma.gl/core/webgl';
import {GPUDataEvaluator, add, interleave} from '@luma.gl/graph/gpu-simple-graph';

const inputA = GPUDataEvaluator.fromArray(new Float32Array([0, 0, 0, 1, 0, 0]), {size: 3});
const inputB = GPUDataEvaluator.fromArray(new Float32Array([10, 20]), {size: 1});
const output = interleave(inputA, inputB);

// Operations can be chained
const outputAlt = interleave(inputA, add(inputB, GPUDataEvaluator.fromConstant(1)));

// No computation is performed until the output is evaluated.
// The WebGL backend is loaded automatically on first use.

const device = await luma.createDevice({
  type: 'webgl',
  adapters: [webgl2Adapter]
});

const outputVector = await output.evaluate(device);
```

For synchronous call sites that cannot propagate `Promise`s, use the sync
counterparts:

- `output.evaluateSync(device)`
- `cleanEvaluateSync(device, result)`

Sync evaluation requires any backend modules to already be registered and any
required CPU values to already be present. If a sync path would need async work,
it throws immediately instead of waiting.

## BackendRegistry

The `backendRegistry` dispatches lazy operations to the backend module for the
evaluation device. The CPU backend is available by default. When a requested
handler has not been registered for a `webgl` or `webgpu` device, asynchronous
lookup loads the matching built-in backend with a dynamic import. Registered
handlers take precedence over these defaults, so registering a subset does not
disable other built-in operations. A handler registered as `undefined` does not
hide the built-in one. Concurrent lookups share a single built-in import for
each device type. Once it succeeds, synchronous evaluation can use those handlers
too. A later lookup can retry a failed import.

```ts
const outputVector = await output.evaluate(device);
```

Backend modules are also available from dedicated endpoints. Use these imports
when you want to eagerly load a backend or register a custom subset of operation
handlers:

```ts
import {backendRegistry} from '@luma.gl/graph/gpu-simple-graph';
import * as webglBackend from '@luma.gl/graph/gpu-simple-graph/webgl';
import * as webgpuBackend from '@luma.gl/graph/gpu-simple-graph/webgpu';

backendRegistry.add('webgl', webglBackend);
backendRegistry.add('webgpu', webgpuBackend);
```

If you plan to use synchronous evaluation on a `webgl` or `webgpu` device, eager
registration is recommended so backend lookup is already resolved:

```ts
import {backendRegistry, cleanEvaluateSync, interleave} from '@luma.gl/graph/gpu-simple-graph';
import * as webgpuBackend from '@luma.gl/graph/gpu-simple-graph/webgpu';

backendRegistry.add('webgpu', webgpuBackend);

const packed = interleave(inputA, inputB);
cleanEvaluateSync(device, packed);
```

The same endpoints export individual backend operation handlers. Applications
can combine those handlers with their own custom operation handlers, or register
only the handlers they need. Synchronous evaluation requires the requested
handler to be registered or already loaded; asynchronous evaluation can load
missing built-in handlers:

```ts
import {backendRegistry} from '@luma.gl/graph/gpu-simple-graph';
import {interleave, swizzle} from '@luma.gl/graph/gpu-simple-graph/webgl';
import {customOpWebGL} from './custom-operation';

backendRegistry.add('webgl', {
  // Built-in operation handlers selected from the WebGL backend.
  interleave,
  swizzle,

  // Custom operation handler. The key must match the custom operation name.
  customOp: customOpWebGL
});
```

See [`Custom Operations`](/docs/api-reference/graph/custom-operation) for a full
operation and backend handler example.

The CPU backend can be imported from `@luma.gl/graph/gpu-simple-graph/cpu` when explicitly
registering CPU handlers for another device type.

## Concepts

- [`Choosing a GPU Data-Processing API`](/docs/api-guide/gpu/gpu-data-processing) compares portable GPGPU evaluators with `GPUCommandGraph` and lower-level compute helpers.
- [`Operations`](/docs/api-reference/graph/operations) documents the supported lazy compute operations such as `add()`, `interleave()`, and `fround()`.
- [`Custom Operations`](/docs/api-reference/graph/custom-operation) shows how to define lazy operations and register backend handlers.
- [`GPU Evaluators`](/docs/api-reference/graph/gpu-data-evaluator) documents `GPUDataEvaluator` for one fixed-width `GPUData` or borrowed strided `GPUDataView`, and `GPUVectorEvaluator` for chunk-preserving `GPUVector.data[]` transforms.
- [`cleanEvaluate`](/docs/api-reference/graph/clean-evaluate) evaluates final result tables and cleans up intermediate dependencies in one step.

## Related Engine APIs

`@luma.gl/graph` executes WebGL operations through `RenderKernel`, without depending on engine. Import `Kernel` and `RenderKernel` from `@luma.gl/graph`. Shader-module conveniences `Computation` and `ShaderInputs` belong to `@luma.gl/engine`. The model-based [`BufferTransform`](/docs/api-reference/engine/compute/buffer-transform) and [`TextureTransform`](/docs/api-reference/engine/compute/texture-transform) adapters belong to `@luma.gl/engine`.

## Geometry and point clouds

- [GPU Geometry](../gpu-geometry/README.md): triangle and vertex normals plus adjacency-based mesh smoothing.
- [GPU Point Cloud](../gpu-pointcloud/README.md): deterministic voxel sampling and bounded exact radius filtering.

## Dynamic resource compatibility

Import `DynamicBuffer` and `DynamicTexture` from `@luma.gl/core/dynamic`. Graph accepts these resources, but core owns their implementation. Graph preserves the dynamic resource exports with the same class identity.

## Execution kernels

Import `Kernel` and `RenderKernel` from `@luma.gl/graph`. [Kernel](/docs/api-reference/graph/kernel) executes WebGPU compute shaders; [RenderKernel](/docs/api-reference/graph/render-kernel) executes WebGL/WebGPU render shaders. Both consume already assembled source and explicit per-call bindings.

## SimpleGraph composition

`GPUSimpleGraph` compiles expression programs into `CompiledGPUSimpleGraph`. Use
`GPUSimpleGraphValue`, `GPUSimpleGraphValueOperation`, and `simpleGraphOperations`
to author expressions, or wrap existing evaluators with `GPUSimpleGraphOperation`.
`GPUSimpleGraphUploadOperation` and `GPUSimpleGraphCopyOperation` provide explicit transfers.
See the [SimpleGraph reference](README.md).

`GPUVectorEvaluator` and `getGPUVectorEvaluator` preserve chunked expressions.
`GPUEvaluationScope` supports caller-owned execution scopes. `backendRegistry` registers
operation backends. `getGPUDataEvaluatorInspection` inspects evaluator dependencies and
`getGPUDataEvaluatorFormat` returns their storage format. See the
[evaluator reference](gpu-data-evaluator.md).
