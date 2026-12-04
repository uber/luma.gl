# Class: GPUTableGeometry

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:30](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L30)

Static geometry view over one packed `GPUTable`.

Dynamic table buffers stay outside this first geometry contract. The table is borrowed unless ownership is explicitly requested.

## Extends[​](#extends "Direct link to Extends")

* [`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md)

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new GPUTableGeometry**(`props`): `GPUTableGeometry`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:36](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L36)

#### Parameters[​](#parameters "Direct link to Parameters")

##### props[​](#props "Direct link to props")

[`GPUTableGeometryProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUTableGeometryProps.md)

#### Returns[​](#returns "Direct link to Returns")

`GPUTableGeometry`

#### Overrides[​](#overrides "Direct link to Overrides")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`constructor`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#constructor)

## Properties[​](#properties "Direct link to Properties")

### attributes[​](#attributes "Direct link to attributes")

> `readonly` **attributes**: `Record`<`string`, `Buffer`>

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:59](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L59)

GPU vertex buffers, keyed by buffer layout name.

#### Inherited from[​](#inherited-from "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`attributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#attributes)

***

### bufferLayout[​](#bufferlayout "Direct link to bufferLayout")

> `readonly` **bufferLayout**: `BufferLayout`\[] = `[]`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:50](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L50)

Buffer layout matching [GPUGeometry.attributes](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#attributes).

#### Inherited from[​](#inherited-from-1 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`bufferLayout`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#bufferlayout)

***

### id[​](#id "Direct link to id")

> `readonly` **id**: `string`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:41](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L41)

Application-provided or generated identifier.

#### Inherited from[​](#inherited-from-2 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`id`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#id)

***

### indices?[​](#indices "Direct link to indices?")

> `readonly` `optional` **indices?**: `Buffer` | `null`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:56](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L56)

Optional GPU index buffer.

#### Inherited from[​](#inherited-from-3 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`indices`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#indices)

***

### table[​](#table "Direct link to table")

> `readonly` **table**: `GPUTable`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:32](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L32)

Backing table whose GPU buffers are exposed as geometry vertex buffers.

***

### topology?[​](#topology "Direct link to topology?")

> `readonly` `optional` **topology?**: `PrimitiveTopology`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:47](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L47)

Determines how vertices are assembled into primitives.

#### Inherited from[​](#inherited-from-4 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`topology`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#topology)

***

### userData[​](#userdata "Direct link to userData")

> **userData**: `Record`<`string`, `unknown`> = `{}`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:44](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L44)

Application-owned metadata.

#### Inherited from[​](#inherited-from-5 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`userData`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#userdata)

***

### vertexCount[​](#vertexcount "Direct link to vertexCount")

> `readonly` **vertexCount**: `number`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:53](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L53)

Resolved draw vertex count.

#### Inherited from[​](#inherited-from-6 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`vertexCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#vertexcount)

## Methods[​](#methods "Direct link to Methods")

### \_calculateVertexCount()[​](#_calculatevertexcount "Direct link to _calculateVertexCount()")

> **\_calculateVertexCount**(`positions`): `number`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:102](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L102)

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### positions[​](#positions "Direct link to positions")

`Buffer`

#### Returns[​](#returns-1 "Direct link to Returns")

`number`

#### Inherited from[​](#inherited-from-7 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`_calculateVertexCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#_calculatevertexcount)

***

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/tables/gpu-table-geometry.ts:58](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-geometry.ts#L58)

Destroys owned indices and optionally the borrowed table storage.

#### Returns[​](#returns-2 "Direct link to Returns")

`void`

#### Overrides[​](#overrides-1 "Direct link to Overrides")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`destroy`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#destroy)

***

### getAttributes()[​](#getattributes "Direct link to getAttributes()")

> **getAttributes**(): `Record`<`string`, `Buffer`>

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:93](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L93)

Returns the GPU vertex buffers.

#### Returns[​](#returns-3 "Direct link to Returns")

`Record`<`string`, `Buffer`>

#### Inherited from[​](#inherited-from-8 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`getAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#getattributes)

***

### getIndexes()[​](#getindexes "Direct link to getIndexes()")

> **getIndexes**(): `Buffer` | `null`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:98](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L98)

Returns the GPU index buffer, or `null` for non-indexed geometry.

#### Returns[​](#returns-4 "Direct link to Returns")

`Buffer` | `null`

#### Inherited from[​](#inherited-from-9 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`getIndexes`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#getindexes)

***

### getVertexCount()[​](#getvertexcount "Direct link to getVertexCount()")

> **getVertexCount**(): `number`

Defined in: [modules/engine/src/api/geometry/gpu-geometry.ts:88](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/gpu-geometry.ts#L88)

Returns the draw vertex count.

#### Returns[​](#returns-5 "Direct link to Returns")

`number`

#### Inherited from[​](#inherited-from-10 "Direct link to Inherited from")

[`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md).[`getVertexCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md#getvertexcount)
