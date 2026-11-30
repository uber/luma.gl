# Texture values and execution bindings

Reusable `GPUGraph` programs declare texture inputs without allocating storage or fixing their size. Operations declare their own texture results. Supply actual textures when preparing or running the compiled program. `GPUSimpleGraph` supports the same texture bindings and copy operations on WebGPU; its evaluator API is unchanged.

## Declare and copy a texture[​](#declare-and-copy-a-texture "Direct link to Declare and copy a texture")

```
import {GPUGraph, gpuCopy} from '@luma.gl/graph/gpu-graph';



const graph = new GPUGraph();

// Alternatively: new GPUSimpleGraph(), imported from @luma.gl/graph/gpu-simple-graph.

graph.addInput('image', {type: 'texture', format: 'rgba8unorm'});

graph.add(gpuCopy.bind({input: 'image', output: 'result'}));



const compiledGraph = graph.compile(device, {outputs: {result: {type: 'texture', format: 'rgba8unorm'}}});

const {result} = await compiledGraph.run({inputs: {image: sourceTexture}});

// result has the input's dimensions and mip/layer topology, with independent storage.

// Use it for later GPU work, then destroy it.

result.destroy();

compiledGraph.destroy();

// sourceTexture remains caller-owned.
```

The descriptor selects `result` and checks its format at compilation. The inferred result is `Texture | TextureView`: supplying a view as an output target returns that borrowed view.

`gpuCopy` preserves bytes, dimensions, and every selected mip/layer. It performs no sampling, conversion, resizing, or mip generation. Copies require single-sampled storage, `COPY_SRC` on the source, and `COPY_DST` on a supplied destination.

## Texture descriptors[​](#texture-descriptors "Direct link to Texture descriptors")

| Property    | Meaning                                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------------------- |
| `format`    | Exact stored texture format.                                                                                |
| `dimension` | View dimension; defaults to `2d` when no extent source supplies it.                                         |
| `extent`    | Optional fixed `{width, height, depth?}` or inherited `{like: 'input', scale?: [x, y]}`.                    |
| `mipLevels` | Optional constraint on an input; otherwise inherited from an extent source or defaults to one for a result. |
| `samples`   | Optional constraint on an input; otherwise inherited from an extent source or defaults to one for a result. |

An input without `extent` takes its size from the bound texture or selected view. The same compiled program can accept a different size on its next invocation. Fixed dimensions constrain bindings; they do not resize them.

For a produced texture, `{like: 'image'}` takes dimensions from that logical value. Scaling applies to width and height with `max(1, round(size * scale))`; depth is preserved except that cube results always have six faces. Cube-array results require a depth divisible by six; use a fixed extent with an explicit depth or inherit from an appropriate array input. Specify `mipLevels: 1` when producing a single-level downsampled image from a mipmapped input. All extents must be known during preparation. GPU-generated texture sizes are not supported.

## Operation-produced textures[​](#operation-produced-textures "Direct link to Operation-produced textures")

Custom GPUGraph operations use the existing operation contract and explicit lowering descriptors:

```
const operation = {

  id: 'half-size-filter',

  type: 'my-filter',

  contract: {

    values: [

      {value: 'image', access: 'read', textureUsage: 'sampled'},

      {value: 'filtered', access: 'write', textureUsage: 'render-attachment'}

    ],

    outputs: {

      filtered: {

        type: 'texture',

        format: 'rgba16float',

        extent: {like: 'image', scale: [0.5, 0.5]},

        mipLevels: 1,

        samples: 1

      }

    }

  }

} satisfies GPUGraphOperationInstance;

graph.add(operation);
```

Import `GPUGraphOperationInstance` from `@luma.gl/graph`. Supply a matching `GPUGraphOperationLowering` in `compile(device, {lowerings: [...]})`. Its lowering resolves named textures with `context.resolveTextureView('image')` and contributes render/compute/copy nodes with their actual resource uses. The operation contract and lowered resource accesses must agree; contracts do not replace command-level hazard declarations.

`textureUsage` is required for reusable texture accesses. Supported usages are `sampled`, `storage-read`, `storage-write`, `storage-read-write`, `render-attachment`, `copy-source`, and `copy-destination`. The planner unions required usage flags across consumers. Allocated textures also support sampling and, when single-sampled, copy-source access for downstream use/readback. Caller-supplied textures must already support the usages required by the program.

Inputs are read-only. Results must have a producer before a consumer, and are single-assignment. An extent source must also be a declared read so its dependency is explicit.

## Selected views and output targets[​](#selected-views-and-output-targets "Direct link to Selected views and output targets")

Supply a `TextureView` to bind a selected mip/layer range. Sizes are relative to the selected base mip, and the graph preserves that selection when lowering and encoding:

```
const compiledGraph = graph.compile(device, {outputs: {result: {type: 'texture', format: 'rgba8unorm'}}});

const image = sourceTexture.createView({

  dimension: '2d', baseMipLevel: 1, mipLevelCount: 1,

  baseArrayLayer: 2, arrayLayerCount: 1

});

const result = destinationTexture.createView({

  dimension: '2d', baseMipLevel: 0, mipLevelCount: 1,

  baseArrayLayer: 0, arrayLayerCount: 1

});

const execution = compiledGraph.prepare({

  inputs: {image},

  outputTargets: {result}

});
```

The destination must match the produced value's format, extent, dimension, mip count, and sample count. Its backing texture can be larger than the selected view. Neither the supplied view nor its backing texture becomes graph-owned. Format-reinterpreting and partial-aspect views are not supported in this reusable binding path.

Writable values cannot alias another bound value's backing texture, even through disjoint views. Read-only aliases are allowed. This intentionally conservative rule can be relaxed separately.

## Encoding and ownership[​](#encoding-and-ownership "Direct link to Encoding and ownership")

```
const encoder = device.createCommandEncoder();

try {

  execution.encode(encoder);

  // Append other work that consumes execution.outputs.result.

  device.submit(encoder.finish());

} finally {

  execution.destroy();

  encoder.destroy();

}
```

Preparation allocates results and temporary textures without submitting commands. Encoding is single-use and borrows the encoder. Keep bindings, the compiled program, and the prepared execution alive through submission. After submission, destroy the execution to release temporary storage. Selected allocated outputs belong to the caller and survive execution destruction; selected borrowed outputs retain their original identity and ownership.

For cancellation, abandon the encoder before destroying the prepared execution. Selected allocated outputs still belong to its caller and must be released explicitly. `run()` handles preparation, submission, and failure cleanup, returning selected outputs only on success.

## Backend scope[​](#backend-scope "Direct link to Backend scope")

* GPUGraph supports texture copies and custom lowerings alongside numeric operations, through both `run()` and caller-owned `prepare()`/`encode()`.
* Both graphs support [fullscreen shader-pass operations](https://luma.gl/next/docs/api-reference/graph/gpu-fullscreen-draw-operation.md) on WebGPU.
* SimpleGraph supports mixed numeric, texture-copy and shader-pass operations through `run()` on WebGPU. Its `prepare()` path supports texture-copy and shader-pass programs; numeric evaluator preparation remains asynchronous and is not exposed through that path.
* SimpleGraph texture programs reject WebGL at compilation. Existing numeric/evaluator WebGL execution remains unchanged.
* In a chain of copies or fullscreen passes, both executors can reuse a private texture after its last reader. For example, in `source → a → b → c → result`, the pass writing `c` can reuse the storage for `a` if their resolved descriptors and usage flags permit it. Selecting `a` as a result keeps its storage separate. Each prepared execution owns its own temporaries.
* Input textures and caller-supplied targets are borrowed. Other operation types use separate allocations in this reusable path. Each pass still executes, including repeated effects. See [composing effects](https://luma.gl/next/docs/api-guide/shaders/declarative-effects.md) for the engine adapter.

The existing low-level `graph.compiler.texture()` and `GPUGraphCompiler` APIs remain available for concrete resource descriptors. Their resource and view rules are described in [buffers and textures](https://luma.gl/next/docs/api-reference/experimental/gpu-core/resources.md).
