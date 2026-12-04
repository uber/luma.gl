# Type Alias: TableTransformProps

> **TableTransformProps** = `Omit`<[`BufferTransformProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/BufferTransformProps.md), `"inputVectors"` | `"outputVectors"`> & `object`

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:32](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L32)

Props for creating a WebGL transform backed by a GPU-resident table.

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### copyOutputToInputVectors?[​](#copyoutputtoinputvectors "Direct link to copyOutputToInputVectors?")

> `optional` **copyOutputToInputVectors?**: [`TableTransformOutputCopyMap`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/TableTransformOutputCopyMap.md)

Allocates dense transform-feedback output vectors and copies them back into named input vectors after each run.

Output names are inferred as transform-feedback outputs when `outputs` is omitted.

### inputVectors?[​](#inputvectors "Direct link to inputVectors?")

> `optional` **inputVectors?**: `TableTransformInputVectors`

Existing GPU vectors converted into the transform input table.

### table?[​](#table "Direct link to table?")

> `optional` **table?**: `GPUTable`

Existing GPU table used as the source for transform input buffers.

### tableCount?[​](#tablecount "Direct link to tableCount?")

> `optional` **tableCount?**: `"vertex"` | `"none"`

Controls whether GPU table row count is assigned to vertexCount.
