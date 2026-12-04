# Type Alias: GPUTableModelProps

> **GPUTableModelProps** = [`ModelProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/ModelProps.md) & `object`

Defined in: [modules/engine/src/api/tables/gpu-table-model.ts:33](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-model.ts#L33)

Props for rendering one GPU table through a luma.gl Model.

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### gpuInputSchema?[​](#gpuinputschema "Direct link to gpuInputSchema?")

> `optional` **gpuInputSchema?**: `GPUInputSchema`

Optional logical-column contract used to resolve constants and renamed shader inputs.

### table?[​](#table "Direct link to table?")

> `optional` **table?**: `GPUTable`

GPU table supplying model-ready attributes, bindings, and preserved batches.

### tableCount?[​](#tablecount "Direct link to tableCount?")

> `optional` **tableCount?**: [`GPUTableModelCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUTableModelCount.md)

Controls whether table rows infer `instanceCount`, `vertexCount`, or neither.
