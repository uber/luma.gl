# Type Alias: GPUTableModelDrawBatchesOptions

> **GPUTableModelDrawBatchesOptions** = `object`

Defined in: [modules/engine/src/api/tables/gpu-table-model.ts:42](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-model.ts#L42)

## Properties[​](#properties "Direct link to Properties")

### onBatch?[​](#onbatch "Direct link to onBatch?")

> `optional` **onBatch?**: (`batch`, `batchIndex`) => `void`

Defined in: [modules/engine/src/api/tables/gpu-table-model.ts:44](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-model.ts#L44)

Called immediately before drawing each non-empty preserved GPU record batch.

#### Parameters[​](#parameters "Direct link to Parameters")

##### batch[​](#batch "Direct link to batch")

`GPURecordBatch`

##### batchIndex[​](#batchindex "Direct link to batchIndex")

`number`

#### Returns[​](#returns "Direct link to Returns")

`void`
