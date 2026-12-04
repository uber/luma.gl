# GPUVector

[GPUConstant](https://luma.gl/next/docs/api-reference/graph/gpu-constant.md)[GPUVector](https://luma.gl/next/docs/api-reference/graph/gpu-vector.md)[GPUData](https://luma.gl/next/docs/api-reference/graph/gpu-data.md)[GPUDataView](https://luma.gl/next/docs/api-reference/graph/gpu-data-view.md)[GPUVectorFormat](https://luma.gl/next/docs/api-reference/graph/gpu-vector-format.md)

From v9.4Experimental API

`GPUVector` represents one logical typed table column over one or more [`GPUData`](https://luma.gl/next/docs/api-reference/graph/gpu-data.md) chunks. It does not own a buffer directly; every concrete buffer lives on a `GPUData` object in `GPUVector.data[]`.

## Usage[​](#usage "Direct link to Usage")

```
import {GPUVector} from '@luma.gl/graph/api';



const gpuVector = new GPUVector({

  type: 'buffer',

  name: 'positions',

  buffer,

  format: 'float32x3',

  length,

  byteStride: 12

});



gpuVector.data[0].buffer; // the bindable storage
```

When the input starts as Apache Arrow, prefer [`makeGPUVectorFromArrow()`](https://luma.gl/next/docs/api-reference/arrow/supported-arrow-types.md) from `@luma.gl/graph/arrow`.

## Constructor Modes[​](#constructor-modes "Direct link to Constructor Modes")

`GPUVector` uses a discriminated constructor prop union.

| Mode                    | Key props                                    | Use when                                                                                            |
| ----------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `{type: 'buffer'}`      | `name`, `buffer`, `format`, `length`         | Wrap one existing typed GPU buffer as one `GPUData` chunk.                                          |
| `{type: 'interleaved'}` | `name`, `buffer`, `byteStride`, `attributes` | Wrap one existing interleaved row buffer as one `GPUData` chunk plus a `BufferLayout`.              |
| `{type: 'data'}`        | `name`, `format`, `data[]`                   | Expose existing `GPUData` chunks as one logical column.                                             |
| `{type: 'appendable'}`  | `name`, `device`, `format`, `byteStride`     | Create an initially empty logical vector that adapter code can append to with new `GPUData` chunks. |

## Properties[​](#properties "Direct link to Properties")

| Property             | Type                           | Meaning                                                                                      |
| -------------------- | ------------------------------ | -------------------------------------------------------------------------------------------- |
| `name`               | `string`                       | Stable vector/table column name.                                                             |
| `format`             | `GPUVectorFormat \| undefined` | Canonical memory-layout descriptor for uploaded bytes.                                       |
| `type`               | `unknown`                      | Deprecated adapter-owned logical metadata.                                                   |
| `dataType`           | `unknown`                      | Deprecated adapter-owned logical metadata.                                                   |
| `length`             | `number`                       | Aggregate logical row count.                                                                 |
| `valueLength`        | `number`                       | Aggregate scalar-row count, flattened variable-list count, or fixed-size-list element count. |
| `stride`             | `number`                       | Number of scalar values represented by one fixed row or flattened element.                   |
| `byteOffset`         | `number`                       | Compatibility metadata for the first row when this vector has one chunk.                     |
| `byteStride`         | `number`                       | Bytes between adjacent fixed rows or flattened elements.                                     |
| `rowByteLength`      | `number`                       | Bytes occupied by one fixed row or flattened element payload.                                |
| `bufferLayout`       | `BufferLayout \| undefined`    | Interleaved buffer layout, when this vector describes multiple attribute views.              |
| `data`               | `GPUData[]`                    | Ordered chunks that define the logical column. Each chunk has its own buffer.                |
| `ownsBuffer`         | `boolean`                      | Whether destroying this vector releases retained GPU storage.                                |
| `capacityRows`       | `number \| undefined`          | Current logical rows for appendable vectors.                                                 |
| `appendedByteLength` | `number`                       | Adapter-reported bytes occupied by appended chunks.                                          |

## Methods[​](#methods "Direct link to Methods")

### `addData(data): this`[​](#adddatadata-this "Direct link to adddatadata-this")

Adds an existing `GPUData` chunk to this logical vector. The chunk must have the same `format`, `byteStride`, and `rowByteLength`.

### `appendDataChunk(data, appendedByteLength): this`[​](#appenddatachunkdata-appendedbytelength-this "Direct link to appenddatachunkdata-appendedbytelength-this")

Adds one adapter-created `GPUData` chunk to an appendable logical vector.

### `resetLastBatch(): this`[​](#resetlastbatch-this "Direct link to resetlastbatch-this")

Clears appendable logical rows and destroys appended `GPUData` buffers.

### `transferBufferOwnership(target): void`[​](#transferbufferownershiptarget-void "Direct link to transferbufferownershiptarget-void")

Transfers same-buffer ownership between two single-chunk vector views. This is a migration helper for adapters that create short-lived views.

### `destroy(): void`[​](#destroy-void "Direct link to destroy-void")

Destroys owned `GPUData` chunks and retained detached vectors. Borrowed storage is left alive.

## Notes[​](#notes "Direct link to Notes")

Use `data[]` for binding, copying, batching, and ownership. A single-buffer consumer should explicitly require `vector.data.length === 1` and then bind `vector.data[0].buffer`.

For `vertex-list<...>` vectors, `length` remains the source row count and `valueLength` is the flattened element count. `byteStride` and `rowByteLength` describe one flattened element, not one source row. Offsets and other variable-length metadata are adapter-owned.

For `fixed-size-list<float32,768>` vectors, `length` remains the number of table rows while `valueLength` is `length * 768`. Each `GPUData` chunk stores one complete fixed-size-list row per `byteStride`; `rowByteLength` describes its meaningful payload and may be smaller than a padded physical stride. These columns are storage-only unless an application explicitly expands them into shader-compatible attributes. When binding a packed column through generic WebGPU table shader/computation helpers, its `byteOffset` must satisfy the device's `minStorageBufferOffsetAlignment`; consumers that align bindings internally may support additional suballocation offsets.

```
import {GPUVector, type FixedSizeList} from '@luma.gl/graph/api';



const embeddings = new GPUVector<FixedSizeList<'float32', 768>>({

  type: 'buffer',

  name: 'embedding',

  buffer: embeddingBuffer,

  format: 'fixed-size-list<float32,768>',

  length: rowCount

});



embeddings.length; // Logical source rows.

embeddings.valueLength; // Flattened Float32 embedding coordinates.

embeddings.data; // Original caller-owned GPUData batch chunks.
```

## Batch structure validation[​](#batch-structure-validation "Direct link to Batch structure validation")

`validateGPUVectorBatchStructure(vectors)` is exported from `@luma.gl/graph/api`. Pass a named map or array to verify that every varying vector has the same logical length, chunk count, and per-chunk row counts. Chunk lengths must sum to each vector's length. Constants and undefined entries do not determine batch structure. Validation preserves all source buffers and chunk boundaries.
