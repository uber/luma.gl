# GPU Evaluators

[Overview](https://luma.gl/next/docs/api-reference/graph/gpu-evaluation.md)[GPU evaluators](https://luma.gl/next/docs/api-reference/graph/gpu-data-evaluator.md)[Operations](https://luma.gl/next/docs/api-reference/graph/operations.md)[Custom operations](https://luma.gl/next/docs/api-reference/graph/custom-operation.md)[cleanEvaluate](https://luma.gl/next/docs/api-reference/graph/clean-evaluate.md)

`@luma.gl/graph/gpu-simple-graph` has two evaluator layers:

* `GPUDataEvaluator` runs one lazy transform over one fixed-width `GPUData` chunk or `GPUDataView`.
* `GPUVectorEvaluator` applies one lazy `GPUDataEvaluator` transform independently to every ordered `GPUData` chunk in a `GPUVector`.

There is no `GPUTable` evaluator input path. Streaming code should pass an incoming `GPUData` chunk or borrowed `GPUDataView` directly to `GPUDataEvaluator` operations, or wrap a `GPUVector` with `GPUVectorEvaluator` when the same transform should preserve every existing chunk boundary.

![GPU evaluator split](data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNDAwIDgyMCIgcm9sZT0iaW1nIiBhcmlhLWxhYmVsbGVkYnk9InRpdGxlIGRlc2NyaXB0aW9uIj4KICA8dGl0bGUgaWQ9InRpdGxlIj5HUFUgZXZhbHVhdG9yIHNwbGl0PC90aXRsZT4KICA8ZGVzYyBpZD0iZGVzY3JpcHRpb24iPgogICAgR1BVRGF0YUV2YWx1YXRvciB0cmFuc2Zvcm1zIG9uZSBHUFVEYXRhIGNodW5rLCB3aGlsZSBHUFVWZWN0b3JFdmFsdWF0b3IgbWFwcyBhIHRyYW5zZm9ybSBvdmVyIEdQVVZlY3RvciBjaHVua3Mgd2l0aG91dCBwYWNraW5nIHRoZW0uCiAgPC9kZXNjPgogIDxkZWZzPgogICAgPHN0eWxlPgogICAgICAuYmFja2dyb3VuZCB7IGZpbGw6ICNmZmZmZmY7IH0KICAgICAgLnRpdGxlIHsgZmlsbDogIzExMTgyNzsgZm9udDogNzAwIDU0cHggSW50ZXIsIEFyaWFsLCBzYW5zLXNlcmlmOyB9CiAgICAgIC5zZWN0aW9uIHsgZmlsbDogIzExMTgyNzsgZm9udDogNzAwIDI4cHggSW50ZXIsIEFyaWFsLCBzYW5zLXNlcmlmOyB9CiAgICAgIC5sYWJlbCB7IGZpbGw6ICMxMTE4Mjc7IGZvbnQ6IDcwMCAyM3B4ICJTRk1vbm8tUmVndWxhciIsIENvbnNvbGFzLCBtb25vc3BhY2U7IH0KICAgICAgLmNhcHRpb24geyBmaWxsOiAjNGI1NTYzOyBmb250OiA1MDAgMjFweCBJbnRlciwgQXJpYWwsIHNhbnMtc2VyaWY7IH0KICAgICAgLnNtYWxsIHsgZmlsbDogIzRiNTU2MzsgZm9udDogNjAwIDE4cHggSW50ZXIsIEFyaWFsLCBzYW5zLXNlcmlmOyB9CiAgICAgIC5hcnJvdyB7IGZpbGw6IG5vbmU7IHN0cm9rZTogIzZiNzI4MDsgc3Ryb2tlLXdpZHRoOiA4OyBzdHJva2UtbGluZWNhcDogcm91bmQ7IHN0cm9rZS1saW5lam9pbjogcm91bmQ7IH0KICAgICAgLmFycm93LWhlYWQgeyBmaWxsOiAjNmI3MjgwOyB9CiAgICAgIC5yZW1vdmVkIHsgZmlsbDogI2ZlZTJlMjsgc3Ryb2tlOiAjZWY0NDQ0OyBzdHJva2Utd2lkdGg6IDQ7IH0KICAgICAgLmRhdGEgeyBmaWxsOiAjZjNmNGY2OyBzdHJva2U6ICM5Y2EzYWY7IHN0cm9rZS13aWR0aDogMzsgfQogICAgICAuZGF0YS1ldmFsdWF0b3IgeyBmaWxsOiAjZGJlYWZlOyBzdHJva2U6ICMyNTYzZWI7IHN0cm9rZS13aWR0aDogNDsgfQogICAgICAudmVjdG9yLWV2YWx1YXRvciB7IGZpbGw6ICNkY2ZjZTc7IHN0cm9rZTogIzE2YTM0YTsgc3Ryb2tlLXdpZHRoOiA0OyB9CiAgICAgIC52ZWN0b3IgeyBmaWxsOiAjZjlmYWZiOyBzdHJva2U6ICM2YjcyODA7IHN0cm9rZS13aWR0aDogNDsgfQogICAgICAuY2h1bmsgeyBmaWxsOiAjZTVlN2ViOyBzdHJva2U6ICM5Y2EzYWY7IHN0cm9rZS13aWR0aDogMjsgfQogICAgICAudHJhbnNmb3JtIHsgZmlsbDogI2VjZmVmZjsgc3Ryb2tlOiAjMDg5MWIyOyBzdHJva2Utd2lkdGg6IDM7IH0KICAgICAgLmxlZ2VuZCB7IGZpbGw6ICNmOWZhZmI7IHN0cm9rZTogI2QxZDVkYjsgc3Ryb2tlLXdpZHRoOiAzOyB9CiAgICAgIC5zdHJpa2UgeyBzdHJva2U6ICNlZjQ0NDQ7IHN0cm9rZS13aWR0aDogMTA7IHN0cm9rZS1saW5lY2FwOiByb3VuZDsgfQogICAgICAuZ3JlZW4tYXJyb3cgeyBmaWxsOiBub25lOyBzdHJva2U6ICMxNmEzNGE7IHN0cm9rZS13aWR0aDogNzsgc3Ryb2tlLWxpbmVjYXA6IHJvdW5kOyBzdHJva2UtbGluZWpvaW46IHJvdW5kOyB9CiAgICA8L3N0eWxlPgogIDwvZGVmcz4KCiAgPHJlY3QgY2xhc3M9ImJhY2tncm91bmQiIHdpZHRoPSIxNDAwIiBoZWlnaHQ9IjgyMCIgLz4KICA8dGV4dCBjbGFzcz0idGl0bGUiIHg9IjcwIiB5PSI4MiI+R1BVIGV2YWx1YXRvciBzcGxpdDwvdGV4dD4KCiAgPHRleHQgY2xhc3M9InNlY3Rpb24iIHg9IjcwIiB5PSIxNTUiPlJlbW92ZWQgbWlzbGVhZGluZyBBUEk8L3RleHQ+CiAgPHJlY3QgY2xhc3M9InJlbW92ZWQiIHg9IjcwIiB5PSIxODUiIHdpZHRoPSIzNjAiIGhlaWdodD0iODIiIHJ4PSIyMiIgLz4KICA8dGV4dCBjbGFzcz0ibGFiZWwiIHg9IjExMiIgeT0iMjM3Ij5HUFVUYWJsZUV2YWx1YXRvcjwvdGV4dD4KICA8bGluZSBjbGFzcz0ic3RyaWtlIiB4MT0iOTYiIHkxPSIyNTMiIHgyPSI0MDIiIHkyPSIxOTgiIC8+CiAgPHRleHQgY2xhc3M9InNtYWxsIiB4PSI0NjAiIHk9IjIzMyI+Tm8gR1BVVGFibGUgaW5wdXQgcGF0aDwvdGV4dD4KCiAgPHRleHQgY2xhc3M9InNlY3Rpb24iIHg9IjcwIiB5PSIzNTIiPkdQVURhdGEgcGF0aDwvdGV4dD4KICA8cmVjdCBjbGFzcz0iZGF0YSIgeD0iNzAiIHk9IjM5MCIgd2lkdGg9IjIyMCIgaGVpZ2h0PSI5NiIgcng9IjI0IiAvPgogIDx0ZXh0IGNsYXNzPSJsYWJlbCIgeD0iMTE2IiB5PSI0NDciPkdQVURhdGE8L3RleHQ+CiAgPHBhdGggY2xhc3M9ImFycm93IiBkPSJNIDMxMiA0MzggSCA0MTAiIC8+CiAgPHBvbHlnb24gY2xhc3M9ImFycm93LWhlYWQiIHBvaW50cz0iNDEwLDQzOCAzODIsNDIwIDM4Miw0NTYiIC8+CiAgPHJlY3QgY2xhc3M9ImRhdGEtZXZhbHVhdG9yIiB4PSI0MzAiIHk9IjM3OCIgd2lkdGg9IjM2MCIgaGVpZ2h0PSIxMjAiIHJ4PSIyOCIgLz4KICA8dGV4dCBjbGFzcz0ibGFiZWwiIHg9IjQ5MCIgeT0iNDQ3Ij5HUFVEYXRhRXZhbHVhdG9yPC90ZXh0PgogIDxwYXRoIGNsYXNzPSJhcnJvdyIgZD0iTSA4MTIgNDM4IEggOTEwIiAvPgogIDxwb2x5Z29uIGNsYXNzPSJhcnJvdy1oZWFkIiBwb2ludHM9IjkxMCw0MzggODgyLDQyMCA4ODIsNDU2IiAvPgogIDxyZWN0IGNsYXNzPSJkYXRhIiB4PSI5MzAiIHk9IjM5MCIgd2lkdGg9IjIyMCIgaGVpZ2h0PSI5NiIgcng9IjI0IiAvPgogIDx0ZXh0IGNsYXNzPSJsYWJlbCIgeD0iOTc2IiB5PSI0NDciPkdQVURhdGE8L3RleHQ+CiAgPHJlY3QgY2xhc3M9InRyYW5zZm9ybSIgeD0iNTI1IiB5PSI1MTUiIHdpZHRoPSIxNzAiIGhlaWdodD0iNTQiIHJ4PSIxOCIgLz4KICA8dGV4dCBjbGFzcz0ic21hbGwiIHg9IjU2MCIgeT0iNTQ5Ij50cmFuc2Zvcm08L3RleHQ+CiAgPHRleHQgY2xhc3M9ImNhcHRpb24iIHg9IjcwIiB5PSI1NTciPlJ1bnMgZGlyZWN0bHkgb24gb25lIGluY29taW5nIEdQVURhdGEgY2h1bmsuPC90ZXh0PgoKICA8dGV4dCBjbGFzcz0ic2VjdGlvbiIgeD0iNzAiIHk9IjY1NSI+R1BVVmVjdG9yIHBhdGg8L3RleHQ+CiAgPHJlY3QgY2xhc3M9InZlY3RvciIgeD0iNzAiIHk9IjY4OCIgd2lkdGg9IjM0MCIgaGVpZ2h0PSI5OCIgcng9IjI0IiAvPgogIDx0ZXh0IGNsYXNzPSJsYWJlbCIgeD0iMTAwIiB5PSI3MjQiPkdQVVZlY3RvcjwvdGV4dD4KICA8cmVjdCBjbGFzcz0iY2h1bmsiIHg9IjEwMCIgeT0iNzM4IiB3aWR0aD0iODIiIGhlaWdodD0iMjgiIHJ4PSIxMiIgLz4KICA8cmVjdCBjbGFzcz0iY2h1bmsiIHg9IjE5NCIgeT0iNzM4IiB3aWR0aD0iODIiIGhlaWdodD0iMjgiIHJ4PSIxMiIgLz4KICA8cmVjdCBjbGFzcz0iY2h1bmsiIHg9IjI4OCIgeT0iNzM4IiB3aWR0aD0iODIiIGhlaWdodD0iMjgiIHJ4PSIxMiIgLz4KICA8cGF0aCBjbGFzcz0iYXJyb3ciIGQ9Ik0gNDMyIDczNyBIIDUyMCIgLz4KICA8cG9seWdvbiBjbGFzcz0iYXJyb3ctaGVhZCIgcG9pbnRzPSI1MjAsNzM3IDQ5Miw3MTkgNDkyLDc1NSIgLz4KICA8cmVjdCBjbGFzcz0idmVjdG9yLWV2YWx1YXRvciIgeD0iNTQwIiB5PSI2NzUiIHdpZHRoPSIzOTAiIGhlaWdodD0iMTI0IiByeD0iMjgiIC8+CiAgPHRleHQgY2xhc3M9ImxhYmVsIiB4PSI1OTAiIHk9Ijc0NCI+R1BVVmVjdG9yRXZhbHVhdG9yPC90ZXh0PgogIDxwYXRoIGNsYXNzPSJncmVlbi1hcnJvdyIgZD0iTSA5NTIgNzA3IEggMTA0MiIgLz4KICA8cGF0aCBjbGFzcz0iZ3JlZW4tYXJyb3ciIGQ9Ik0gOTUyIDczNyBIIDEwNDIiIC8+CiAgPHBhdGggY2xhc3M9ImdyZWVuLWFycm93IiBkPSJNIDk1MiA3NjcgSCAxMDQyIiAvPgogIDxwb2x5Z29uIGNsYXNzPSJhcnJvdy1oZWFkIiBwb2ludHM9IjEwNDIsNzA3IDEwMTgsNjkyIDEwMTgsNzIyIiAvPgogIDxwb2x5Z29uIGNsYXNzPSJhcnJvdy1oZWFkIiBwb2ludHM9IjEwNDIsNzM3IDEwMTgsNzIyIDEwMTgsNzUyIiAvPgogIDxwb2x5Z29uIGNsYXNzPSJhcnJvdy1oZWFkIiBwb2ludHM9IjEwNDIsNzY3IDEwMTgsNzUyIDEwMTgsNzgyIiAvPgogIDxyZWN0IGNsYXNzPSJ2ZWN0b3IiIHg9IjEwNjAiIHk9IjY4OCIgd2lkdGg9IjI3MCIgaGVpZ2h0PSI5OCIgcng9IjI0IiAvPgogIDx0ZXh0IGNsYXNzPSJsYWJlbCIgeD0iMTA5MCIgeT0iNzI0Ij5HUFVWZWN0b3I8L3RleHQ+CiAgPHJlY3QgY2xhc3M9ImNodW5rIiB4PSIxMDkwIiB5PSI3MzgiIHdpZHRoPSI2MiIgaGVpZ2h0PSIyOCIgcng9IjEyIiAvPgogIDxyZWN0IGNsYXNzPSJjaHVuayIgeD0iMTE2NCIgeT0iNzM4IiB3aWR0aD0iNjIiIGhlaWdodD0iMjgiIHJ4PSIxMiIgLz4KICA8cmVjdCBjbGFzcz0iY2h1bmsiIHg9IjEyMzgiIHk9IjczOCIgd2lkdGg9IjYyIiBoZWlnaHQ9IjI4IiByeD0iMTIiIC8+CgogIDxyZWN0IGNsYXNzPSJsZWdlbmQiIHg9IjEwMTAiIHk9IjE2NSIgd2lkdGg9IjMyMCIgaGVpZ2h0PSIxNjIiIHJ4PSIyNCIgLz4KICA8dGV4dCBjbGFzcz0ic21hbGwiIHg9IjEwNDQiIHk9IjIwNSI+T2ZmaWNpYWwgQVBJczwvdGV4dD4KICA8dGV4dCBjbGFzcz0ic21hbGwiIHg9IjEwNDQiIHk9IjI0NSI+R1BVRGF0YUV2YWx1YXRvciA9IG9uZSBHUFVEYXRhPC90ZXh0PgogIDx0ZXh0IGNsYXNzPSJzbWFsbCIgeD0iMTA0NCIgeT0iMjc5Ij5HUFVWZWN0b3JFdmFsdWF0b3IgPSBtYXAgY2h1bmtzPC90ZXh0PgogIDx0ZXh0IGNsYXNzPSJjYXB0aW9uIiB4PSI3MCIgeT0iODEyIj5HUFVWZWN0b3JFdmFsdWF0b3IgcHJlc2VydmVzIGNodW5rIGJvdW5kYXJpZXMgYW5kIGRvZXMgbm90IHBhY2sgc3RyZWFtaW5nIGRhdGEgaW1wbGljaXRseS48L3RleHQ+Cjwvc3ZnPgo=)

## Usage[​](#usage "Direct link to Usage")

### One incoming `GPUData`[​](#one-incoming-gpudata "Direct link to one-incoming-gpudata")

```
import {GPUDataEvaluator, add} from '@luma.gl/graph/gpu-simple-graph';



const offset = GPUDataEvaluator.fromConstant([1, 2, 3]);

const translatedChunk = add(incomingGPUData, offset);



const translatedVector = await translatedChunk.evaluate(device);
```

### One `GPUVector`[​](#one-gpuvector "Direct link to one-gpuvector")

```
import {GPUDataEvaluator, GPUVectorEvaluator, add} from '@luma.gl/graph/gpu-simple-graph';



const offset = GPUDataEvaluator.fromConstant([1, 2, 3]);

const translatedVector = GPUVectorEvaluator.fromGPUVector(vector).mapGPUData(data =>

  add(data, offset)

);



const outputVector = await translatedVector.evaluate(device);
```

`GPUVectorEvaluator` preserves `vector.data[]` order and chunk boundaries. It does not combine streaming batches or pack buffers implicitly.

### Interleaved attribute input[​](#interleaved-attribute-input "Direct link to Interleaved attribute input")

```
import {add} from '@luma.gl/graph/gpu-simple-graph';

import {makeGPUDataViewFromAttribute} from '@luma.gl/graph/api';



const positions = makeGPUDataViewFromAttribute({

  buffer: interleavedBuffer,

  bufferLayout,

  attributeName: 'positions',

  length: instanceCount

});



const translatedPositions = add(positions, [10, 0, 0]);

const packedOutput = await translatedPositions.evaluate(device);
```

Input views retain their offset and stride, so multiple attributes may borrow the same interleaved buffer. Operation results use newly materialized packed outputs by default. Call `setTargetBuffer()` before evaluation to direct an operation result into an existing buffer range.

### Evaluate into an existing buffer[​](#evaluate-into-an-existing-buffer "Direct link to Evaluate into an existing buffer")

```
import {cleanEvaluate, fround, GPUDataEvaluator} from '@luma.gl/graph/gpu-simple-graph';



const source = GPUDataEvaluator.fromArray(new Float64Array(values), {size: 3});

const splitPositions = fround(source);



splitPositions.setTargetBuffer({

  buffer: attributeBuffer,

  byteOffset: destinationByteOffset

});



await cleanEvaluate(device, splitPositions);
```

The target is borrowed. Evaluation writes directly into `attributeBuffer` and does not allocate or copy through a separate output buffer. `cleanEvaluate()` recycles unreferenced owned dependency buffers, but preserves the borrowed root target. Calling `splitPositions.destroy()` is not required to release the target and never destroys `attributeBuffer`.

## `GPUDataEvaluator`[​](#gpudataevaluator "Direct link to gpudataevaluator")

`GPUDataEvaluator` describes a 2D row layout backed by CPU values, one borrowed `GPUData` chunk, borrowed `GPUDataView`, another `GPUDataEvaluator`, or a lazy `Operation` output. Each row contains `size` scalar elements of the same numeric type.

### `GPUDataEvaluatorProps`[​](#gpudataevaluatorprops "Direct link to gpudataevaluatorprops")

| Property      | Type                                    | Description                                                                            |
| ------------- | --------------------------------------- | -------------------------------------------------------------------------------------- |
| `id?`         | `string`                                | Optional debug name used by `toString()`.                                              |
| `type`        | `SignedDataType`                        | Scalar element type, such as `'float32'` or `'uint32'`.                                |
| `size`        | `number`                                | Number of scalar elements in each row.                                                 |
| `offset?`     | `number`                                | Byte offset to the first element of the first row. Defaults to `0`.                    |
| `stride?`     | `number`                                | Byte distance between adjacent rows. Defaults to `ValueType.BYTES_PER_ELEMENT * size`. |
| `normalized?` | `boolean`                               | Whether integer values are normalized when exposed as vertex formats.                  |
| `value?`      | `TypedArray`                            | CPU-side data for the evaluator.                                                       |
| `buffer?`     | `Buffer \| DynamicBuffer`               | Borrowed GPU buffer backing this evaluator.                                            |
| `gpuData?`    | `GPUData`                               | Borrowed fixed-width GPUData chunk backing this evaluator.                             |
| `format?`     | `GPUVectorFormat`                       | Optional memory format preserved for GPUVector interop.                                |
| `source?`     | `Operation \| GPUDataEvaluator \| null` | Lazy source for this evaluator.                                                        |
| `isConstant?` | `boolean`                               | Whether every row shares the same value. Defaults to `false`.                          |
| `length?`     | `number`                                | Row count. Optional when `isConstant` is `true` or `value` is provided.                |

### Static Methods[​](#static-methods "Direct link to Static Methods")

#### `GPUDataEvaluator.fromArray(value, props?): GPUDataEvaluator`[​](#gpudataevaluatorfromarrayvalue-props-gpudataevaluator "Direct link to gpudataevaluatorfromarrayvalue-props-gpudataevaluator")

Creates one evaluator from a typed array or numeric array. Plain JavaScript arrays use `props.type` or `'float32'` by default. `Float64Array` inputs are reinterpreted as `uint32` pairs for GPU-oriented operations such as `fround()`.

#### `GPUDataEvaluator.fromConstant(value, type?): GPUDataEvaluator`[​](#gpudataevaluatorfromconstantvalue-type-gpudataevaluator "Direct link to gpudataevaluatorfromconstantvalue-type-gpudataevaluator")

Creates one constant evaluator with a shared row value. A scalar becomes a one-element row, and an array becomes a row with `value.length` elements.

#### `GPUDataEvaluator.fromGPUData(data, options?): GPUDataEvaluator`[​](#gpudataevaluatorfromgpudatadata-options-gpudataevaluator "Direct link to gpudataevaluatorfromgpudatadata-options-gpudataevaluator")

Creates one evaluator view over a fixed-width `GPUData` chunk. The input must have a fixed-width `GPUData.format` and matching `rowByteLength`. Strided rows are preserved. The evaluator borrows `data.buffer` and does not destroy it.

#### `GPUDataEvaluator.fromGPUDataView(view, options?): GPUDataEvaluator`[​](#gpudataevaluatorfromgpudataviewview-options-gpudataevaluator "Direct link to gpudataevaluatorfromgpudataviewview-options-gpudataevaluator")

Creates an evaluator over a borrowed fixed-width `GPUDataView`, preserving its format, length, byte offset, and byte stride. Existing operations accept views directly through `GPUDataEvaluatorInput`.

CPU, WebGL, and WebGPU support strided 32-bit component formats. Other formats remain subject to backend capabilities; unsupported WebGPU storage types fail explicitly rather than being repacked. Offsets and strides must be aligned to the stored scalar component width.

### Methods[​](#methods "Direct link to Methods")

#### `setTargetBuffer(target: GPUDataEvaluatorTargetBuffer): void`[​](#settargetbuffertarget-gpudataevaluatortargetbuffer-void "Direct link to settargetbuffertarget-gpudataevaluatortargetbuffer-void")

Assigns borrowed storage for the next evaluation of a deferred operation output. This method is only valid before evaluation and on an evaluator whose source is an `Operation`.

| Property      | Type     | Description                                                                                                                                    |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `buffer`      | `Buffer` | Borrowed buffer that receives the operation output.                                                                                            |
| `byteOffset?` | `number` | Byte offset of the first output row. Defaults to `0`.                                                                                          |
| `byteStride?` | `number` | Byte distance between adjacent output rows. Defaults to the operation output's current packed stride. Backend layout restrictions still apply. |

`setTargetBuffer()` records the target without changing the evaluator's logical layout. When evaluation begins, the target replaces the normal pooled output allocation and `offset`, `stride`, and `byteLength` are updated to describe the physical target layout. The target buffer must belong to the evaluation device and be large enough for the resulting range.

The evaluator borrows the assigned buffer. Evaluating or destroying the evaluator never transfers ownership of or destroys that buffer.

#### `evaluate(device: Device, options?): Promise<GPUVector>`[​](#evaluatedevice-device-options-promisegpuvector "Direct link to evaluatedevice-device-options-promisegpuvector")

Materializes one single-chunk `GPUVector` on the provided device. Lazy dependencies are evaluated before the operation handler writes the output.

#### `evaluateSync(device: Device, options?): GPUVector`[​](#evaluatesyncdevice-device-options-gpuvector "Direct link to evaluatesyncdevice-device-options-gpuvector")

Materializes one single-chunk `GPUVector` synchronously. This is useful for call sites that must stay synchronous, but it is stricter than `evaluate()`:

* backend lookup must already be resolved
* dependencies are evaluated recursively without awaiting
* any required CPU value must already be available

If those conditions are not met, `evaluateSync()` throws.

#### `readValue(startRow?: number, endRow?: number): Promise<TypedArray>`[​](#readvaluestartrow-number-endrow-number-promisetypedarray "Direct link to readvaluestartrow-number-endrow-number-promisetypedarray")

Reads evaluator contents back to the CPU. This is intended for debugging or inspection and may be slower than staying on the GPU.

#### `invalidate(): void`[​](#invalidate-void "Direct link to invalidate-void")

Clears cached computation/readback state without changing the evaluator's fixed layout. CPU-backed leaves retain their original array; GPU-backed leaves retain their borrowed source buffer. Deferred outputs retain explicit borrowed targets for the next evaluation. This method does not propagate to consumers; an owning graph must invalidate dependent results and collected vector views. Do not call during evaluation, readback, or a pending scope. Existing evaluation behavior is unchanged unless invalidation is requested.

#### `destroy(): void`[​](#destroy-void "Direct link to destroy-void")

Releases cached GPU storage owned by this evaluator and prevents future evaluation. Borrowed buffers supplied through the constructor, `fromGPUData()`, `fromGPUDataView()`, or `setTargetBuffer()` are not destroyed.

## `GPUVectorEvaluator`[​](#gpuvectorevaluator "Direct link to gpuvectorevaluator")

`GPUVectorEvaluator` is the official `GPUVector` path. It wraps ordered `GPUDataEvaluator` chunks and materializes one output `GPUVector` with the same chunk boundaries.

### Static Methods[​](#static-methods-1 "Direct link to Static Methods")

#### `GPUVectorEvaluator.fromGPUVector(vector): GPUVectorEvaluator`[​](#gpuvectorevaluatorfromgpuvectorvector-gpuvectorevaluator "Direct link to gpuvectorevaluatorfromgpuvectorvector-gpuvectorevaluator")

Creates one chunk-preserving evaluator over a fixed-width `GPUVector`. The vector must have at least one `GPUData` chunk and must not be interleaved.

#### `GPUVectorEvaluator.fromGPUDataEvaluators(evaluators, options?): GPUVectorEvaluator`[​](#gpuvectorevaluatorfromgpudataevaluatorsevaluators-options-gpuvectorevaluator "Direct link to gpuvectorevaluatorfromgpudataevaluatorsevaluators-options-gpuvectorevaluator")

Creates one vector evaluator from already-built ordered chunk evaluators.

### Methods[​](#methods-1 "Direct link to Methods")

#### `mapGPUData(transform): GPUVectorEvaluator`[​](#mapgpudatatransform-gpuvectorevaluator "Direct link to mapgpudatatransform-gpuvectorevaluator")

Applies one lazy `GPUDataEvaluator` transform independently to each preserved chunk. Use this for row-local streaming transforms that should not repack source batches.

#### `evaluate(device: Device, options?): Promise<GPUVector>`[​](#evaluatedevice-device-options-promisegpuvector-1 "Direct link to evaluatedevice-device-options-promisegpuvector-1")

Materializes every chunk evaluator and returns one `GPUVector` with preserved chunk order and boundaries.

#### `evaluateSync(device: Device, options?): GPUVector`[​](#evaluatesyncdevice-device-options-gpuvector-1 "Direct link to evaluatesyncdevice-device-options-gpuvector-1")

Synchronously materializes every chunk evaluator and returns one `GPUVector` with preserved chunk order and boundaries. This has the same synchronous requirements as `GPUDataEvaluator.evaluateSync()`.

#### `invalidate(): void`[​](#invalidate-void-1 "Direct link to invalidate-void-1")

Clears the collected vector view only. Changed child evaluators must be invalidated separately by their owner. No child storage is destroyed or transferred.

#### `destroy(): void`[​](#destroy-void-1 "Direct link to destroy-void-1")

Releases cached GPU resources owned through child `GPUDataEvaluator` instances.

## Remarks[​](#remarks "Direct link to Remarks")

* Leaf operations accept `GPUDataEvaluator`, `GPUData`, or `GPUDataView`, not `GPUVector`.
* Use `GPUVectorEvaluator.fromGPUVector(vector).mapGPUData(...)` for vector-wide transforms that should preserve streaming chunks.
* `GPUDataEvaluator` operation outputs own their automatically allocated backing resource. Outputs configured with `setTargetBuffer()` borrow their backing resource instead.
* Borrowed `GPUData` chunks are not destroyed by `GPUDataEvaluator.destroy()`.
* Borrowed `GPUDataView` buffers are not destroyed by `GPUDataEvaluator.destroy()`.
* Target buffers assigned with `GPUDataEvaluator.setTargetBuffer()` are not destroyed or recycled by the evaluator.
* Synchronous evaluation is intended for already-prepared graphs where backend registration and any required CPU values are available up front.

## Experimental explicit-submission POC[​](#experimental-explicit-submission-poc "Direct link to Experimental explicit-submission POC")

### Why this is needed[​](#why-this-is-needed "Direct link to Why this is needed")

The portable evaluator is a suitable replacement for backend-specific attribute transforms, but its WebGPU handlers currently own submission. Separate attribute outputs and chains of different operation types can therefore call `device.submit()` repeatedly during one deck.gl update. A host renderer cannot record those operations and its consumers together on an explicit command encoder or choose a single submission point.

This is a scheduling and integration gap, not an existing GPU ordering bug: sequential queue submissions already preserve producer/consumer order. Nor does every nested arithmetic call cause a submission: the evaluator already fuses arithmetic expressions. The useful cases are multiple outputs and chains crossing operation boundaries, such as arithmetic followed by a non-contiguous swizzle and another arithmetic expression. GPU aggregation is another prospective consumer, but reduction support is outside this initial POC.

`GPUEvaluationScope` demonstrates recording those existing row operations without submitting, then letting the caller submit once. Tests verify submission count and results; a frame-time improvement has not been measured. This draft API is intended to establish the execution and resource-lifetime contract before extending every backend handler or integrating deck.gl.

### Example[​](#example "Direct link to Example")

```
import {GPUDataEvaluator, GPUEvaluationScope, add, multiply, swizzle} from '@luma.gl/graph/gpu-simple-graph';



const source = GPUDataEvaluator.fromArray(new Float32Array([1, 2, 3, 4]), {size: 2});

const scaled = multiply(source, 2);

const reordered = swizzle(scaled, [1, 0]);

const positions = add(reordered, 1);

const colors = add(source, 10);



const scope = new GPUEvaluationScope(device);

try {

  const positionVector = await scope.evaluate(positions);

  const colorVector = await scope.evaluate(colors);

  // No evaluator submission has occurred. Additional commands consuming these

  // buffers may be appended to scope.commandEncoder before submission.

  scope.submit();

} catch (error) {

  // Evaluation errors already cancel the scope; cancel() also handles errors

  // in caller-appended commands and is harmless after an earlier cancellation.

  scope.cancel();

  throw error;

}
```

The existing `evaluator.evaluate(device)` API retains its current behavior. This POC does not change its submission policy, fuse additional shaders, or replace the command-graph API.

### Submission and lifetime contract[​](#submission-and-lifetime-contract "Direct link to Submission and lifetime contract")

* A scope is WebGPU-only and owns its encoder. Append commands through `commandEncoder`, but call `scope.submit()` to finish and submit it. Do not finish or submit the encoder separately.
* Explicit scopes select opted-in WebGPU handlers even for single-row attributes and constants. The ordinary `evaluate(device)` API retains its CPU fast path. GPU-computed constants stay GPU-resident and broadcast from row zero when consumed by later row operations.
* Await each `scope.evaluate()` before starting another evaluation, submitting, or cancelling. Evaluation finishes CPU encoding; it does not wait for GPU completion.
* The scope retains participating evaluators and computation resources. Evaluator destruction, readback, and evaluation outside the scope are rejected while the scope is pending. Existing output buffers remain available for binding to later commands on the same encoder.
* Successful submission releases these evaluator leases. Queue ordering allows subsequent GPU consumers without a CPU wait. Explicit readback still waits for the GPU in the usual way.
* `cancel()` is harmless after submission or an earlier cancellation. Otherwise it discards commands and invalidates newly materialized evaluator views, allowing a fresh evaluation. Existing materializations are preserved. Assigned output targets and layouts are restored so a cancelled operation can be retried.
* Evaluation failure cancels the entire scope, including earlier successful evaluations. Submitted and cancelled scopes cannot be reused. Batch submission must not race evaluation.
* The scope borrows external buffers. The application must keep raw buffers alive and unchanged until submission and must not read pending returned vectors directly. These raw resource operations cannot be intercepted by evaluator leases. CPU input uploads may occur immediately; cancellation discards encoded computation, not queue writes or external application changes.

### Deliberate POC limits[​](#deliberate-poc-limits "Direct link to Deliberate POC limits")

`GPUDataEvaluator`, chunk-preserving `GPUVectorEvaluator`, and opt-in WebGPU row handlers are supported: arithmetic, dot, equalAll, fround, interleave, length, select, and swizzle. CPU fallback, multi-pass extent, gather, segmentedMap, sequence, color conversion, and raw-byte casts are not included. Unsupported handlers fail explicitly rather than internally submitting. The existing immediate-submission API remains available for those operations.

Before promoting this API, extend supported handlers, measure representative deck.gl frame workloads, and decide whether this execution scope should instead lower into the existing GPU command graph. Caller-owned encoders and a coordinated submission receipt would also need an explicit lifetime design; a bare `submit: false` flag is insufficient.

## Inspection metadata[​](#inspection-metadata "Direct link to Inspection metadata")

`GPUDataEvaluator.getInspection()` and `GPUVectorEvaluator.getInspection()` return an immutable snapshot of the lazy dependency graph without allocating GPU resources, resolving backend handlers, executing work, or reading back data. `outputs` contains ordered node references (one per vector chunk); `nodes` describes operation names, dependencies, layout, canonical format when representable, and current evaluation state. Shared evaluators appear once, even when several chunks reference them. IDs are local to each snapshot. Nodes describe execution dependencies after expression fusion, so an authored arithmetic chain may appear as one operation. Snapshots contain no buffer handles or CPU payloads. Request another snapshot to observe later evaluation state.

```
const inspection = vectorEvaluator.getInspection();

for (const node of inspection.nodes) {

  console.log(node.id, node.operation, node.dependencies, node.format);

}
```

## Vector evaluation scopes[​](#vector-evaluation-scopes "Direct link to Vector evaluation scopes")

`GPUEvaluationScope.evaluate()` accepts both data and vector evaluators. On WebGPU, vector chunks are recorded sequentially into the scope's encoder, preserving their order and boundaries and reusing shared dependencies. Supported backend handlers must explicitly support deferred submission.

```
const scope = new GPUEvaluationScope(device);

try {

  const vector = await scope.evaluate(vectorEvaluator);

  // Bind vector chunks in further commands on scope.commandEncoder here.

  scope.submit();

} finally {

  scope.cancel(); // Harmless after submission; discards work on failure.

}
```

Await each evaluation before starting another or submitting. Pending outputs must not be read or consumed outside this encoder until submission. Evaluators and their chunks, including cached outputs, remain retained until submission or cancellation. Cancellation discards newly cached outputs and preserves previously evaluated ones; a failing chunk cancels the whole scope. Borrowed buffers must remain alive and unchanged until submission. Ordinary `evaluate()` retains its existing caching and parallel chunk evaluation behavior. These APIs belong to `@luma.gl/graph/gpu-simple-graph` and do not depend on `@luma.gl/graph`.
