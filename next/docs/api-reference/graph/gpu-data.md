# GPUData

[GPUConstant](https://luma.gl/next/docs/api-reference/graph/gpu-constant.md)[GPUVector](https://luma.gl/next/docs/api-reference/graph/gpu-vector.md)[GPUData](https://luma.gl/next/docs/api-reference/graph/gpu-data.md)[GPUDataView](https://luma.gl/next/docs/api-reference/graph/gpu-data-view.md)[GPUVectorFormat](https://luma.gl/next/docs/api-reference/graph/gpu-vector-format.md)

From v9.4Experimental API

`GPUData` describes one GPU buffer plus typed row metadata. It is the lowest-level storage object in `@luma.gl/graph/gpu-data`: each `GPUData` owns or borrows its own `Buffer` or `DynamicBuffer`, and higher-level table objects refer to buffers through `GPUData`.

General-purpose CPU and Arrow uploads and packed table columns default to flexible WebGPU buffers with storage, vertex, index, uniform, indirect, query resolve, and copy usage. WebGL keeps the portable vertex buffer defaults because index buffers use a separate native target. A `GPUData` created around an existing buffer uses that buffer's original usage flags.

[`GPUDataView`](https://luma.gl/next/docs/api-reference/graph/gpu-data-view.md) is the non-owning physical counterpart: one fixed-width format, value count, byte offset, and byte stride over any buffer-like resource.

## Usage[​](#usage "Direct link to Usage")

```
import {GPUData} from '@luma.gl/graph/gpu-data';



const gpuData = new GPUData({

  buffer,

  format: 'float32x3',

  length,

  byteStride: 12,

  ownsBuffer: true

});
```

Interleaved rows can use a physical struct format. Field declarations use the same fixed-width format strings as `GPUVectorFormat`:

```
import {GPUData} from '@luma.gl/graph/gpu-data';



const data = new GPUData({

  buffer,

  length,

  format: {

    a: 'sint32',

    b: 'float32'

  },

  layout: 'packed'

});

const b = data.getChild('b'); // GPUDataView<'float32'> | null
```

`getChild()` follows the Apache Arrow-style child API. It creates a borrowed strided view of the selected field without allocating storage or copying bytes.

When the input starts as Apache Arrow, prefer [`makeGPUDataFromArrowData()`](https://luma.gl/next/docs/api-reference/arrow/supported-arrow-types.md) from `@luma.gl/graph/arrow`; it uploads Arrow values into GPU buffers and fills in the required format, layout, and readback metadata.

## Struct Formats[​](#struct-formats "Direct link to Struct Formats")

An object passed to `GPUData.format` describes several named fixed-width fields stored in each row. `GPUData` resolves the physical offsets and retains the canonical `GPUDataStructFormat` in its `format` property. The declaration describes bytes in the buffer and does not declare a parallel shader struct type.

The supported `layout` strings are:

| Layout         | Meaning                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `wgsl-storage` | Default. Aligns raw field carrier types using WGSL storage-struct rules. Compact formats such as `unorm8x4` use `u32` carriers. |
| `packed`       | Applies the minimum padding required by WebGPU vertex-buffer layout rules.                                                      |

For `packed`, each field offset is aligned to `min(4, byteLength(format))`, and the final `byteStride` is rounded up to four bytes. It therefore means minimally padded and vertex-valid, not unconditional byte concatenation. For example, `{tag: 'uint8', value: 'float32'}` uses offsets `0` and `4` with an eight-byte stride. These are [WebGPU vertex-buffer rules](https://gpuweb.github.io/gpuweb/#dom-gpuvertexbufferlayout-arraystride), not an additional WGSL memory layout, so there is no `wgsl-vertex` layout name.

The returned format contains:

| Property        | Meaning                                                                            |
| --------------- | ---------------------------------------------------------------------------------- |
| `type`          | Always `struct`.                                                                   |
| `layout`        | `wgsl-storage` or `packed`.                                                        |
| `fields`        | Fields in declaration order, each with `format`, `byteOffset`, and `byteLength`.   |
| `components`    | Total scalar components represented by one row.                                    |
| `rowByteLength` | Bytes through the end of the final physical field, excluding trailing row padding. |
| `byteStride`    | Bytes between adjacent rows, including required trailing padding.                  |

For `wgsl-storage`, layout is based on raw carriers for the stored bytes, not decoded shader value types. For example, `unorm8x4` occupies a `u32` carrier; a storage shader must explicitly decode it, while vertex fetch exposes normalized values. The public format remains physical and does not publish a parallel shader struct declaration.

Use `getBufferLayoutFromGPUDataStructFormat(name, format, options?)` to lower a struct format into an interleaved `BufferLayout`. The helper preserves field order, offsets, formats, row stride, and optional `stepMode`.

## Constructor[​](#constructor "Direct link to Constructor")

### `new GPUData(props)`[​](#new-gpudataprops "Direct link to new-gpudataprops")

| Prop               | Type                                     | Default               | Meaning                                                                                                                       |
| ------------------ | ---------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `buffer`           | `Buffer \| DynamicBuffer`                | Required              | GPU buffer containing this chunk's bytes.                                                                                     |
| `format`           | `GPUVectorFormat \| GPUDataStructFields` | `undefined`           | A scalar/list format string or an inline record of named fixed-width field formats.                                           |
| `layout`           | `wgsl-storage \| packed`                 | `wgsl-storage`        | Physical packing rules for an inline struct format. Invalid with a scalar/list format.                                        |
| `length`           | `number`                                 | Required              | Number of logical rows in this chunk.                                                                                         |
| `valueLength`      | `number`                                 | Derived from `format` | Number of fixed rows, or flattened variable-list/fixed-size-list element values.                                              |
| `stride`           | `number`                                 | Derived from `format` | Number of scalar values represented by one fixed row or flattened element.                                                    |
| `byteOffset`       | `number`                                 | `0`                   | Byte offset of the first logical row in this chunk's buffer. Most adapters use `0` because chunks own their uploaded buffers. |
| `byteStride`       | `number`                                 | Derived from `format` | Bytes between adjacent fixed rows or flattened elements.                                                                      |
| `rowByteLength`    | `number`                                 | Derived from `format` | Bytes occupied by one fixed row or flattened element payload.                                                                 |
| `valueOffsets`     | `Int32Array`                             | `undefined`           | Chunk-local row boundaries for `vertex-list<...>` and `value-list<...>` data.                                                 |
| `nullBitmap`       | `Uint8Array`                             | `undefined`           | Optional row-validity bitmap normalized to this chunk.                                                                        |
| `valueByteLength`  | `number`                                 | `undefined`           | Number of uploaded value bytes referenced by this chunk.                                                                      |
| `ownsBuffer`       | `boolean`                                | `false`               | Whether `destroy()` releases the backing buffer.                                                                              |
| `readbackMetadata` | `unknown`                                | `undefined`           | Producer-owned metadata retained for adapter-level readback.                                                                  |
| `dataType`         | `unknown`                                | `undefined`           | Deprecated adapter-owned logical metadata retained during migration.                                                          |

## Properties[​](#properties "Direct link to Properties")

| Property           | Type                         | Meaning                                                                          |
| ------------------ | ---------------------------- | -------------------------------------------------------------------------------- |
| `buffer`           | `Buffer \| DynamicBuffer`    | GPU buffer containing this chunk's bytes.                                        |
| `format`           | `GPUDataFormat \| undefined` | Canonical memory-layout descriptor when this chunk has a typed physical view.    |
| `type`             | `unknown`                    | Deprecated adapter-owned logical metadata.                                       |
| `dataType`         | `unknown`                    | Deprecated adapter-owned logical metadata.                                       |
| `length`           | `number`                     | Number of logical rows in this chunk.                                            |
| `valueLength`      | `number`                     | Number of fixed rows, or flattened variable-list/fixed-size-list element values. |
| `stride`           | `number`                     | Number of scalar values represented by one fixed row or flattened element.       |
| `byteOffset`       | `number`                     | Byte offset of the first logical row.                                            |
| `byteStride`       | `number`                     | Bytes between adjacent fixed rows or flattened elements.                         |
| `rowByteLength`    | `number`                     | Bytes occupied by one fixed row or flattened element payload.                    |
| `valueOffsets`     | `Int32Array \| undefined`    | Chunk-local row boundaries for variable-length data.                             |
| `nullBitmap`       | `Uint8Array \| undefined`    | Optional row-validity bitmap normalized to this chunk.                           |
| `valueByteLength`  | `number \| undefined`        | Number of uploaded value bytes referenced by this chunk.                         |
| `readbackMetadata` | `unknown`                    | Optional producer-owned metadata.                                                |
| `ownsBuffer`       | `boolean`                    | Whether this data range currently owns its backing buffer.                       |

## Variable-Length and Segmented Data[​](#variable-length-and-segmented-data "Direct link to Variable-Length and Segmented Data")

`vertex-list<format>` and `value-list<format>` store variable-length logical rows in one flat value buffer. `GPUData` keeps the two lengths separate:

* `length` is the number of logical rows or segments.
* `valueLength` is the number of flattened elements in the buffer.
* `byteStride` and `rowByteLength` describe one flattened element.
* `byteOffset` locates the first flattened element referenced by the chunk.

`valueOffsets` maps each logical row to a half-open range of flattened elements. For a chunk with `length` rows, the offsets must satisfy this contract:

* `valueOffsets.length === length + 1`.
* The first offset is `0` and the final offset equals `valueLength`.
* Offsets are non-decreasing.
* Repeated offsets represent empty rows.

Offsets are local to one `GPUData` chunk. When a `GPUVector` preserves several source batches, every chunk starts its own offsets at zero; the vector does not concatenate, rebase, or repack them.

```
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';



const firstBatch = new GPUData({

  buffer: firstBatchBuffer,

  format: 'vertex-list<float32x2>',

  length: 3,

  valueLength: 3,

  byteStride: 8,

  valueOffsets: new Int32Array([0, 2, 2, 3]) // Empty second row.

});



const secondBatch = new GPUData({

  buffer: secondBatchBuffer,

  format: 'vertex-list<float32x2>',

  length: 2,

  valueLength: 4,

  byteStride: 8,

  valueOffsets: new Int32Array([0, 1, 4]) // Restarts at zero.

});



const paths = new GPUVector({

  type: 'data',

  name: 'paths',

  format: 'vertex-list<float32x2>',

  data: [firstBatch, secondBatch]

});



paths.length; // 5 logical rows.

paths.valueLength; // 7 flattened float32x2 elements.
```

`valueOffsets`, `nullBitmap`, and `valueByteLength` are explicit chunk metadata used by core segmented consumers. `readbackMetadata` remains producer-specific metadata for reconstructing a source representation and should not be required to discover the core segmentation topology.

Fixed-size storage lists preserve table rows independently from flattened scalar coordinates:

```
const embeddings = new GPUData({

  buffer,

  format: 'fixed-size-list<float32,768>',

  length: 1000,

  ownsBuffer: true

});



embeddings.length; // 1000 logical table rows

embeddings.valueLength; // 768000 Float32 elements

embeddings.rowByteLength; // 3072 bytes

embeddings.byteStride; // 3072 bytes, unless rows are explicitly padded
```

## Methods[​](#methods "Direct link to Methods")

### `getChild(name): GPUDataView | null`[​](#getchildname-gpudataview--null "Direct link to getchildname-gpudataview--null")

Returns a borrowed, precisely typed field view for struct-formatted data. The view combines the parent byte offset with the field offset and preserves the parent row stride. Literal field names return the corresponding precise view type; a runtime `string` returns the union of the struct's child view types. Returns `null` for an unknown field or non-struct data.

### `getChildAt(index): GPUDataView | null`[​](#getchildatindex-gpudataview--null "Direct link to getchildatindex-gpudataview--null")

Returns a borrowed field view by declaration order, or `null` when the index is out of range or the data is not struct-formatted.

### `destroy(): void`[​](#destroy-void "Direct link to destroy-void")

Destroys the backing buffer only when `ownsBuffer` is true. Borrowed buffers are left alive.

## Ownership[​](#ownership "Direct link to Ownership")

`GPUData` is the storage-owning layer. `GPUVector`, `GPURecordBatch`, and `GPUTable` follow their ownership graph down to `GPUData`, but buffer destruction is controlled here.

`GPUData` should not be used as a cheap view into a larger aggregate table buffer. If a streaming adapter receives a new source batch, it should create new `GPUData` objects with their own buffers and append those chunks to a `GPUVector`.
