# GPUSimpleGraph

`@luma.gl/graph/gpu-simple-graph` provides portable expression and transfer execution and the lazy evaluator API on WebGL and WebGPU. Evaluator operations and their fusion/caching behavior remain available.

For a reusable WebGPU program that mixes expressions and custom lowerings, see the [GPUGraph walkthrough](https://luma.gl/next/docs/api-reference/graph/getting-started.md).

## Choose an authoring mode[​](#choose-an-authoring-mode "Direct link to Choose an authoring mode")

| Mode                      | Authoring and compilation                                                                         | Result ownership                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Reusable named operations | `new GPUSimpleGraph()`, `addInput()`, shared expression/upload/copy operations, `compile(device)` | Allocated results returned by `run()` belong to the caller |
| Evaluator-backed recipes  | `new GPUSimpleGraph(device)`, `addValue()` or upload/copy operations, `compile()`                 | Generated recipe results belong to the compiled graph      |

Use reusable expressions when supplying new input vectors on each run. Use evaluator recipes for the broader evaluator operation set and lazy materialization. Do not mix the modes in one graph. The reusable path rejects state and custom full-graph lowerings; the evaluator path rejects declaration-based inputs/state. `GPUGraph` has a separate WebGPU execution implementation.

## Reusable declaration-based expressions[​](#reusable-declaration-based-expressions "Direct link to Reusable declaration-based expressions")

Use `addInput(name, {type: 'vector', format: 'float32'})` or a scalar descriptor to declare external inputs, add a [`GPUExpressionOperation`](https://luma.gl/next/docs/api-reference/graph/gpu-expression-operation.md), and call `compile(device)`. Expressions and shared [upload/copy operations](https://luma.gl/next/docs/api-reference/graph/gpu-transfer-operations.md) infer their results; callers need not declare intermediates. On WebGPU, reusable programs also support [texture bindings](https://luma.gl/next/docs/api-reference/graph/gpu-graph-textures.md) and [fullscreen shader passes](https://luma.gl/next/docs/api-reference/graph/gpu-fullscreen-draw-operation.md). Texture-copy/shader-pass programs report `compiled.supportsCallerOwnedEncoding === true` and support synchronous `prepare()`; mixed evaluator programs use `run()`. Supply actual inputs with `compiled.run({inputs})`. Vector lengths can change between runs. See [Graph inputs, results, and state](https://luma.gl/next/docs/api-reference/graph/gpu-graph-values.md); use `GPUGraph.addState()` when a program needs persistent mutable vectors. The expression reference documents the shared interface with `GPUGraph`, supported syntax, and caller-owned output results. The evaluator-based APIs below remain available unchanged.

With reusable declarations, each `compile(device, options)` creates an independent program. For example, compile once with `outputs: ['color']` for rendering, then compile the same builder with `outputs: ['color', 'mask']` for inspection. A failed selection can be corrected and retried on that builder. Destroy each compiled program after use.

## Evaluator-backed graph values[​](#evaluator-backed-graph-values "Direct link to Evaluator-backed graph values")

Evaluator recipes can use graph values instead of directly constructing evaluators:

```
import {

  GPUSimpleGraph, GPUSimpleGraphValue, simpleGraphOperations

} from '@luma.gl/graph/gpu-simple-graph';



const input = GPUSimpleGraphValue.upload(new Float32Array([1, 2, 3]));

const output = simpleGraphOperations.add(simpleGraphOperations.multiply(input, 2), 1);

const graph = new GPUSimpleGraph(device);

graph.addValue('output', output);

const compiledGraph = graph.compile();

const results = await compiledGraph.run(); // results.output is a GPUVector

// Consume results.output on the GPU; readback is explicit.

compiledGraph.destroy(); // after all consumers finish
```

`GPUSimpleGraphValue.upload(data, options)` describes a CPU input. `constant(value)` describes a scalar or vector literal. `fromGPUData(chunk)` borrows an existing GPU chunk. `simpleGraphOperations` exposes the existing GPGPU arithmetic, dot, length, extent, fround, gather, interleave, equalAll, select, sequence, segmentedMap, swizzle, castData, and convertColorData functions with graph-value operands. Their arguments, output layouts, backend support, and numerical behavior are unchanged. These recipes do not extend the operation set supported by WebGL or promise a full GPUCommandGraph lowering.

`graph.addValue(name, value)` publishes a named output and returns the same value. A shared value is lowered once per compilation; reuse across compiled graphs creates independent execution state. Compilation creates internal evaluators without GPU allocation. The compiled graph owns the entire generated evaluator tree, including literal and fused operation dependencies. It borrows external GPU buffers. Graph values need no `destroy()`; keep input arrays and buffers alive until their consumers finish. Results owned by the compiled graph become invalid when it is destroyed. Do not mutate recipes after authoring.

For chunked vectors, supply an ordered array of graph values. Mapping is explicit, so reductions remain per chunk and the API never silently repacks or merges chunks:

```
const chunks = inputVector.data.map(chunk =>

  simpleGraphOperations.multiply(GPUSimpleGraphValue.fromGPUData(chunk), 2)

);

graph.addValue('scaled', chunks);
```

Use `new GPUSimpleGraphValueOperation({id, value})` when composing with operation arrays or shared composite groups. `compiled.outputs` and `addEvaluator()` remain compatibility interfaces for existing evaluator users; new consumers use the GPUVectors returned by `run()`. Evaluator exports remain supported. Evaluator recipes can invalidate changed input contents and rebind render resources without rebuilding; changing evaluator input layouts still requires a new compilation. Use reusable expression mode for per-run named input bindings.

## Evaluator recipe upload and copy[​](#evaluator-recipe-upload-and-copy "Direct link to Evaluator recipe upload and copy")

For reusable `compile(device)` graphs, use the shared [gpuUpload and gpuCopy](https://luma.gl/next/docs/api-reference/graph/gpu-transfer-operations.md). The following operations belong to the older evaluator recipe mode.

```
import {

  GPUSimpleGraph,

  GPUSimpleGraphUploadOperation,

  GPUSimpleGraphCopyOperation

} from '@luma.gl/graph/gpu-simple-graph';



const graph = new GPUSimpleGraph(device).add([

  new GPUSimpleGraphUploadOperation({

    id: 'input', data: new Float32Array([1, 2, 3]), size: 1

  }),

  new GPUSimpleGraphCopyOperation({id: 'result', input: 'input'})

]);

const compiledGraph = graph.compile({outputs: ['result']});

const {result} = await compiledGraph.run(); // GPUVector, no CPU readback

// After all consumers finish:

compiledGraph.destroy();
```

Upload inputs use the existing array layout rules: optional `type`, `size`, `normalized`, and byte `offset`/`stride`. Typed arrays are borrowed until materialization; plain arrays are converted during compilation. Compilation allocates no GPU storage. Repeated runs use cached results. After editing a borrowed typed array, call `compiled.invalidate([inputId])` before the next run. Plain arrays are copied at compilation; rebuild for changes to those arrays or to the input layout. Uploads can issue immediate queue writes even inside a scope; cancellation does not undo those writes.

Copy inputs name an earlier operation's output. Copies preserve stored bytes and chunk boundaries, use independent output storage, and perform no CPU readback. WebGPU requires `COPY_SRC` on source buffers, `COPY_DST` on destinations, and four-byte aligned copy offsets and sizes. Contiguous rows use one copy; strided rows use one copy per row. Unsupported unaligned copies fail explicitly. Copies to the same buffer are unsupported in this pass.

## Borrowed output storage[​](#borrowed-output-storage "Direct link to Borrowed output storage")

```
const compiledGraph = graph.compile({

  outputs: ['result'],

  outputTargets: {

    result: {buffer: destination, byteOffset: 16, byteStride: 8}

  }

});
```

Targets address selected output names. A vector with several chunks takes an ordered array of targets, one per chunk. Offsets and strides are in bytes. Targets must belong to the graph device and be large enough for the result. A target stride must fit one row.

This first pass adds a final copy into each target, reusing the evaluator's existing borrowed-target support. It preserves borrowed input evaluators and their caches; it does not promise direct computation into the target or eliminate intermediate allocations. Destroying the compiled graph releases its internal results but never destroys caller-owned target buffers or explicitly wrapped evaluators. Keep targets alive until all GPU consumers finish. Overlapping writes to shared targets are the caller's responsibility.

## Scoped execution on WebGPU[​](#scoped-execution-on-webgpu "Direct link to Scoped execution on WebGPU")

```
import {GPUEvaluationScope} from '@luma.gl/graph/gpu-simple-graph';



const scope = new GPUEvaluationScope(device);

try {

  const first = await firstCompiled.run({scope});

  const second = await secondCompiled.run({scope});

  // Append consumers to scope.commandEncoder using first/second's GPUVector chunks.

  scope.submit();

} finally {

  scope.cancel(); // Discards pending work; harmless after submission.

}
```

Await each run before starting another scoped operation. Scope and graph devices must match. A compiled graph remains retained until submission or cancellation: running it again or destroying it during that interval fails. Returned resources are available for commands on the same encoder but must not be read back or consumed elsewhere before submission. A failed run cancels the scope, including earlier graphs recorded in it. Cancellation invalidates newly materialized results and restores output targets for retry; previously cached results are preserved. Caller-owned raw buffers remain the caller's lifetime responsibility.

`run()` without a scope retains immediate evaluation and caching behavior. Scoped runs require WebGPU and opted-in operation handlers. `capabilities.callerControlledSubmission` indicates device support; it does not guarantee every operation supports scopes. This API does not yet register evaluator passes as full GPUCommandGraph resource-aware operations.

## Inspection and composition[​](#inspection-and-composition "Direct link to Inspection and composition")

`compiled.nodes` is built from GPGPU's evaluator inspection snapshots, with named output IDs and vector collection nodes added by SimpleGraph. Shared dependencies appear once, formats come from the shared decoder, and inspection never executes or reads back GPU work. `compiled.outputNodes` maps selected names to nodes. `operationTree` retains authored semantic groups; fused evaluator dependencies can differ from that authored tree.

Existing `GPUSimpleGraphOperation` and `addEvaluator()` remain available for wrapping GPGPU expressions. Semantic scalar literals/arithmetic and vector multiply-add continue to work unchanged. The full GPUCommandGraph semantic operations and GPGPU operation implementations are unchanged. The reusable named-operation mode above provides dynamic bindings and WebGPU texture operations; these do not extend evaluator recipe semantics. Transient texture reuse remains separate work.

## Shared render operations[​](#shared-render-operations "Direct link to Shared render operations")

These passes use evaluator recipe mode: construct `new GPUSimpleGraph(device)` and call `compile()` without a device argument. Reusable `compile(device)` expression graphs keep their existing CPU/GPU input, transfer and execution contracts. Render primitives can also contribute their passes to `GPUCommandGraph`.

`gpuRender` (from `@luma.gl/graph/gpu-graph`) contributes ordinary graph render nodes. Add it to a SimpleGraph with `graph.add(operation)`, or add the same operation to a WebGPU `GPUCommandGraph` or an authored `GPUGraph`. Its factory is called for each compilation; create logical resources in the factory and shaders/models in each node's `compile` callback. The full graph sees each pass and its declared resource accesses, rather than an opaque operation that submits another graph.

```
const clear = gpuRender.bind({

  id: 'clear',

  createNodes: graph => {

    const target = graph.importTexture({

      id: 'target', format: 'rgba8unorm', width: 256, height: 256,

      usage: Texture.RENDER

    }, outputTexture);

    return [{

      type: 'render', id: 'clear-target',

      attachments: {colorAttachments: [graph.createTextureView(target)]},

      compile: () => ({

        getRenderPassProps: () => ({clearColor: [0, 0, 0, 1]}),

        encode: () => {}

      })

    }];

  }

});

simpleGraph.add(clear);

const compiledGraph = simpleGraph.compile();

compiledGraph.runSync(); // WebGL; asynchronous run() also supports WebGPU
```

Declare sampled textures and buffer reads/writes in `resources`. Attachment writes are inferred from `attachments`. The shared graph compiler validates usage, views, and hazards, allocates transient textures, and owns framebuffers and compiled node state. Imported buffers and textures remain caller-owned. Destroy the compiled SimpleGraph after its work is no longer in use; its `renderGraph` exposes the usual resource statistics, preflight metadata, and inspection APIs. Transient textures may alias when lifetimes do not overlap; publish persistent results into imports.

In this first pass, render operations follow all evaluator operations. Adding an evaluator operation after a render operation is rejected. Use explicit output buffer targets to connect evaluator results to render inputs. `runSync()` supports WebGL evaluators that already have synchronous execution; it does not read data back. WebGL passes execute immediately. On WebGPU, `run({scope})` appends render passes to the same evaluation scope encoder and leaves submission to the caller.

Only the render primitive is portable to the full graph: evaluator execution is still a SimpleGraph phase. `GPUCommandGraph` continues to require WebGPU. This API does not promise WebGL compute, storage textures, indirect dispatch, or multisample resolves.

WebGL sampled textures must use the full default view. Selected mip/layer ranges are rejected because WebGL sampler bindings cannot represent those texture views. Render attachments may still select supported individual mip levels and layers.

Before the first synchronous evaluator run, eagerly register its backend, for example `await backendRegistry.add('webgl', import('@luma.gl/graph/gpu-simple-graph/webgl'))` using `backendRegistry` from `@luma.gl/graph/gpu-simple-graph`. Synchronous execution cannot wait for lazy backend imports. Render-only graphs do not need evaluator backend registration.

## Input invalidation[​](#input-invalidation "Direct link to Input invalidation")

Publish an input with `addValue('positions', GPUSimpleGraphValue.upload(typedArray))` or `GPUSimpleGraphValue.fromGPUData(chunk)`, then reference that value from your expressions. After changing the original typed array or writing to the borrowed GPU buffer, call `compiled.invalidate(['positions'])`. The next run recomputes only the reachable dependent results. Unrelated cached outputs keep their existing buffers. External semantic vector bindings are addressable by their GPUGraph input IDs too.

Invalidation accepts named leaf inputs owned by the compilation, including chunked inputs. Compilation rejects duplicate input names across uploads and semantic bindings. It rejects unknown names, intermediate expressions, and borrowed legacy evaluators without changing their caches. Calls are forbidden during a run or while an evaluation scope is pending. Input lengths, formats, chunk boundaries, and layouts remain fixed; rebuild the graph to change them. Empty invalidation lists do nothing.

`outputTargets` keep their borrowed buffer identity and layout across invalidation. Internal cached allocations may be recycled, so consumers must finish using previous results before invalidating them and obtain fresh result views from the next run. No readback or data comparison is performed to detect changes automatically.

## Per-run render bindings and parameters[​](#per-run-render-bindings-and-parameters "Direct link to Per-run render bindings and parameters")

Render inputs use the same `buffers`, `textures`, and `parameters` fields as full graph encoding. Resource replacement is per invocation and addressed by logical resource ID; omitted bindings revert to their imported defaults. The shared graph validates device, capacity, usage, texture layout, and physical aliasing. These bindings affect render passes, not evaluator input vectors or `outputTargets`.

```
const graph = new GPUSimpleGraph<{weightsChanged: boolean}>(device);

const operation = gpuRender.bind<{weightsChanged: boolean}>({

  id: 'aggregate',

  createNodes: resources => {

    // Import buffers/textures and construct ordinary render nodes here.

    // A node may use the existing CPU condition contract:

    // condition: {id: 'weights-dirty', source: 'cpu',

    //   evaluate: parameters => parameters.weightsChanged}

    return createAggregationRenderNodes(resources);

  }

});

graph.add(operation);

const compiledGraph = graph.compile();

await compiledGraph.run({

  parameters: {weightsChanged: true},

  buffers: {weights: weightBuffer},

  textures: {bins: binTexture}

});
```

Typed parameters are required when the graph declares a non-void parameter type. A render step bound without an explicit parameter type is parameter-independent (`unknown`) and can be mixed with parameterized passes in either graph API. `add()` checks render-operation parameter types through inferred arrays and shared groups created with `composite.bind()`. Keep the inferred group type rather than widening it to the general `GPUGraphOperationInstance` interface, which erases that information. WebGL `runSync(options)` accepts the same bindings and parameters. Conditions are explicit: rebinding a resource does not automatically mark a channel dirty. A skipped producer must leave valid data for any consumer that still runs. Use imported storage for persistent channel results; transient allocation lifetimes do not promise that skipped-pass results survive reuse by other passes.

The same parameterized render step can be added to a compatible full WebGPU graph. No deck.gl migration is part of this API change.

## CPU callbacks and dynamically sized results[​](#cpu-callbacks-and-dynamically-sized-results "Direct link to CPU callbacks and dynamically sized results")

Reusable SimpleGraph programs accept a step from `cpuCallback.bind(props)`. Import `cpuCallback` from `@luma.gl/graph`. The same operation also runs in `GPUGraph` on WebGPU. SimpleGraph supports CPU execution through `new GPUSimpleGraph().compile(device)`; evaluator recipes are not supported.

```
import {cpuCallback, gpuExpression} from '@luma.gl/graph/gpu-graph';

import {GPUSimpleGraph} from '@luma.gl/graph/gpu-simple-graph';



const graph = new GPUSimpleGraph();

graph.addInput('positions', {type: 'vector', format: 'float32x2'});

graph.add(cpuCallback.bind({

  id: 'tessellate',

  inputs: {positions: 'positions'},

  outputs: {

    meshPositions: {type: 'vector', format: 'float32x2'},

    meshIndices: {type: 'vector', format: 'uint32'}

  },

  async execute({inputs}) {

    const positions = inputs.positions;

    if (typeof positions === 'number') throw new Error('Expected vector');

    const mesh = await tessellate(positions.pack()); // Application-provided CPU algorithm.

    return {meshPositions: mesh.positions, meshIndices: mesh.indices};

  }

}));

graph.add(gpuExpression.bind({output: 'scaled', expression: 'meshPositions * 2'}));

const compiledGraph = graph.compile(device, {outputs: {scaled: {type: 'vector', format: 'float32x2'}, meshIndices: {type: 'vector', format: 'uint32'}}});

const results = await compiledGraph.run({inputs: {positions: positionsVector}});
```

Callbacks receive numeric scalars or CPU vector snapshots with `format`, `length`, and `chunks`. Each chunk has `values` and `length`. Readback preserves source chunks; `pack()` explicitly combines them into a new array. Treat input arrays as read-only.

Each named output returns a packed `Float32Array`, `Uint32Array`, or `Int32Array`, or `{chunks: [{values: typedArray}, ...]}` to specify chunk boundaries. Array types must match formats. Complete rows are required: six float32 components in `float32x2` represent three rows. Empty arrays are supported. Optional descriptor `length` and `chunkLengths` constraints are checked. Formats are fixed at compilation; lengths can change on every run. Only the portable 32-bit numeric formats with one to four components are supported.

The executor awaits the callback and retains CPU results until a GPU consumer or selected GPU output requires upload. Do not mutate returned arrays until `run()` settles. CPU callbacks can delegate to workers through promises; closures are not automatically moved to workers. CPU-to-CPU chains retain their results in CPU memory without GPU transfers.

CPU boundaries submit preceding GPU work before readback. These programs do not support `prepare()`, caller-controlled scopes, textures, state, or `outputTargets`. Use `addInput()` for external inputs. Every authored operation executes in order on each run, without caching. Selected results transfer to the caller; intermediates are released after the run, including on failure. Inputs remain borrowed. A failed callback does not prevent a later run.

## CPU coordinate projection[​](#cpu-coordinate-projection "Direct link to CPU coordinate projection")

`CPUProjectionOperation` from `@luma.gl/graph/gpu-project` accepts `{id, input, output, format, projection}`. Supply `float32x2` or `float32x3` and a prepared projection from `projectionEngine.createProjectionAsync()` in `@math.gl/geospatial/projection`. The operation preserves row counts and chunk boundaries, copies input arrays before projection, and lets the executor upload the results. Forward projection follows the prepared transform's axis and height conventions. Prepare a reversed CRS pair for inverse projection. Input and output storage use Float32 precision. Projection errors reject the run.

`CPUData` and `CPUVector`, exported by `@luma.gl/graph/gpu-data`, provide borrowed CPU storage with the same memory format strings as GPUVector. CPUData accepts a buffer or view, format, length, and optional byte layout, flattened value count, list offsets, and validity bitmap. Byte offsets are relative to the supplied view; the stored byteOffset is absolute within its underlying buffer. CPUVector contains ordered CPUData chunks. Construction does not copy payloads or combine chunks; mutations of borrowed memory remain visible. CPU memory is garbage-collected and has no destroy method. These storage types do not yet integrate with graph bindings, automatic transfers, nested lists, or Arrow schemas.

## Declarative render inputs[​](#declarative-render-inputs "Direct link to Declarative render inputs")

`GPURenderInputs` connects graph resource references to shader names. It is shared by SimpleGraph render operations and render operations lowered from an authored `GPUGraph`. It is exported from `@luma.gl/graph` and `@luma.gl/graph/gpu-graph`.

```
const operation = gpuRender.bind({

  id: 'draw',

  createNodes: resources => {

    const positions = resources.importBuffer(positionDescriptor, positionBuffer);

    const positionView = resources.createDataView(positions, {

      format: 'float32x3', length: vertexCount, byteOffset: 16, byteStride: 16

    });

    const image = resources.importTexture(imageDescriptor, imageTexture);

    const inputs = new GPURenderInputs({

      attributes: {position: {source: positionView, stepMode: 'vertex'}},

      textures: {image: {source: resources.createTextureView(image)}}

    });

    return [{

      type: 'render', id: 'draw-pass', inputs,

      attachments: {colorAttachments: [outputView]},

      compile: ({device}) => {

        const model = new Model(device, {

          ...modelProps, bufferLayout: inputs.bufferLayout

        });

        return {

          encode: context => {

            inputs.apply(model, context);

            model.draw(context.renderPass);

          },

          destroy: () => model.destroy()

        };

      }

    }];

  }

});
```

The node derives `vertex`, storage, `uniform`, and `sampled` resource accesses from `inputs`. Do not repeat those declarations in `resources`; that field remains available for additional accesses performed by custom encode code. Attachment writes continue to be inferred from `attachments`. Graph ownership, usage, aliasing, and texture-view validation apply as usual.

* `attributes`: names match shader attributes. Each source is a fixed-format `GPUGraphDataView`; its format, stride, and offset are preserved. Packed field offsets remain in the vertex layout so the buffer binding stays four-byte aligned. `stepMode` defaults to `vertex`; use `instance` explicitly for instance data. Supply `inputs.bufferLayout` when constructing the model. Separate views can reference interleaved fields of one buffer without repacking.
* `storage`: names match shader storage bindings. Each entry has `source` and `access: 'read' | 'read-write'`. Optional `byteOffset` and `byteLength` select a range relative to the source view (or buffer). The default covers the view's byte footprint, including stride gaps. The selected range is also used for graph resource declarations and storage alias checks. This does not synthesize a shader struct layout. Shader access must match the declared access; device-specific alignment constraints still apply. Storage render inputs require WebGPU.
* `uniforms` maps each uniform binding name to `{source: bufferHandle}`. The entire buffer is bound for reading and must have `Buffer.UNIFORM` usage.
* `textures`: names match sampled texture bindings; sources are graph textures or texture views. Use `samplers: {shaderSamplerName: sampler}` for separately named, caller-owned samplers. WebGL retains its existing full-resource sampled-view limit.

Use logical references for composition. Import actual application buffers/textures once; resource IDs remain the keys for per-run import replacement and diagnostics. `apply()` resolves physical resources on every encoding, so replacing an imported resource does not require rebuilding this binding plan. Inputs own no GPU allocations and never destroy imported buffers, textures, or samplers.

This first pass accepts explicit command-graph resource references. SimpleGraph expression outputs still connect through explicit output-target buffers; automatic semantic-value resolution and multi-chunk drawing are follow-ups. Uniform buffers, storage textures, and index/indirect draw inputs are not part of this initial API.

## Related imports[​](#related-imports "Direct link to Related imports")

* [`@luma.gl/graph/gpu-simple-graph/cpu`](https://luma.gl/next/docs/api-reference/graph/entry-points/gpu-simple-graph-cpu.md) Use the CPU operations for a reusable simple graph.
* [`@luma.gl/graph/gpu-simple-graph/webgl`](https://luma.gl/next/docs/api-reference/graph/entry-points/gpu-simple-graph-webgl.md) Use the WebGL operations for a reusable simple graph.
* [`@luma.gl/graph/gpu-simple-graph/webgpu`](https://luma.gl/next/docs/api-reference/graph/entry-points/gpu-simple-graph-webgpu.md) Use the WebGPU operations for a reusable simple graph.
