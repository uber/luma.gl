# Type Alias: TableTransformBatchOptions

> **TableTransformBatchOptions** = `RenderPassProps` & `object`

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L24)

Options supplied for one [TableTransform.dispatchBatches](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/TableTransform.md#dispatchbatches) dispatch.

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### outputBuffers?[​](#outputbuffers "Direct link to outputBuffers?")

> `optional` **outputBuffers?**: `TableTransformBufferMap` | ((`batch`, `batchIndex`) => `TableTransformBufferMap`)

Output transform-feedback buffers for the current batch.
