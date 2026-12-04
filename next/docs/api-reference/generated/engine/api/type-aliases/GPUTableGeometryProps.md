# Type Alias: GPUTableGeometryProps

> **GPUTableGeometryProps** = `object`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:11](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L11)

Props for exposing one packed GPU table as GPU geometry.

## Properties[​](#properties "Direct link to Properties")

### indices?[​](#indices "Direct link to indices?")

> `optional` **indices?**: `Buffer` | `null`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:17](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L17)

Optional GPU index buffer. Indexed geometry requires `vertexCount`.

***

### ownsTable?[​](#ownstable "Direct link to ownsTable?")

> `optional` **ownsTable?**: `boolean`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:21](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L21)

Whether geometry destruction also destroys the supplied table.

***

### table[​](#table "Direct link to table")

> **table**: `GPUTable`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:13](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L13)

Single-batch or already-packed GPU table supplying static geometry buffers.

***

### topology[​](#topology "Direct link to topology")

> **topology**: `PrimitiveTopology`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:15](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L15)

Determines how vertices are assembled into primitives.

***

### vertexCount?[​](#vertexcount "Direct link to vertexCount?")

> `optional` **vertexCount?**: `number`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:19](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L19)

Explicit draw vertex/index count. Defaults to `table.numRows` for non-indexed geometry.
