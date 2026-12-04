# Class: TableTransform

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:65](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L65)

A WebGL transform-feedback program whose input buffers come from a GPUTable.

`TableTransform` keeps the regular [BufferTransform](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md) execution model, while adding table construction and batch-by-batch execution helpers.

## Extends[​](#extends "Direct link to Extends")

* [`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md)

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new TableTransform**(`device`, `props`): `TableTransform`

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:79](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L79)

#### Parameters[​](#parameters "Direct link to Parameters")

##### device[​](#device "Direct link to device")

`Device`

##### props[​](#props "Direct link to props")

[`TableTransformProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/TableTransformProps.md)

#### Returns[​](#returns "Direct link to Returns")

`TableTransform`

#### Overrides[​](#overrides "Direct link to Overrides")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`constructor`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#constructor)

## Properties[​](#properties "Direct link to Properties")

### device[​](#device-1 "Direct link to device")

> `readonly` **device**: `Device`

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:48](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L48)

#### Inherited from[​](#inherited-from "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`device`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#device)

***

### inputVectors[​](#inputvectors "Direct link to inputVectors")

> `readonly` **inputVectors**: `Record`<`string`, `GPUVector`>

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:69](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L69)

GPU vectors backing the transform input attributes.

***

### model[​](#model "Direct link to model")

> `readonly` **model**: [`GPUVectorModel`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUVectorModel.md)

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:49](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L49)

#### Inherited from[​](#inherited-from-1 "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`model`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#model)

***

### outputVectors[​](#outputvectors "Direct link to outputVectors")

> `readonly` **outputVectors**: `Record`<`string`, `GPUVector`>

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:71](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L71)

Dense transform-feedback output vectors allocated for automatic input writeback.

***

### table[​](#table "Direct link to table")

> `readonly` **table**: `GPUTable`

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:67](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L67)

GPU table backing the transform input attributes.

***

### transformFeedback[​](#transformfeedback "Direct link to transformFeedback")

> `readonly` **transformFeedback**: `TransformFeedback`

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:50](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L50)

#### Inherited from[​](#inherited-from-2 "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`transformFeedback`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#transformfeedback)

***

### defaultProps[​](#defaultprops "Direct link to defaultProps")

> `static` **defaultProps**: `Required`<[`BufferTransformProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/BufferTransformProps.md)>

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:54](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L54)

#### Inherited from[​](#inherited-from-3 "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`defaultProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#defaultprops)

## Methods[​](#methods "Direct link to Methods")

### ~~delete()~~[​](#delete "Direct link to delete")

> **delete**(): `void`

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:106](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L106)

#### Returns[​](#returns-1 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated "Direct link to Deprecated")

Use [destroy](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#destroy).

#### Inherited from[​](#inherited-from-4 "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`delete`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#delete)

***

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:180](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L180)

Destroy owned resources.

#### Returns[​](#returns-2 "Direct link to Returns")

`void`

#### Overrides[​](#overrides-1 "Direct link to Overrides")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`destroy`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#destroy)

***

### dispatchBatches()[​](#dispatchbatches "Direct link to dispatchBatches()")

> **dispatchBatches**(`options?`): `void`

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:126](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L126)

Runs the transform once per preserved GPU record batch.

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### options?[​](#options "Direct link to options?")

[`TableTransformBatchOptions`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/TableTransformBatchOptions.md) = `{}`

#### Returns[​](#returns-3 "Direct link to Returns")

`void`

***

### ~~getBuffer()~~[​](#getbuffer "Direct link to getbuffer")

> **getBuffer**(`varyingName`): `Buffer` | `BufferRange` | `null`

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:165](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L165)

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### varyingName[​](#varyingname "Direct link to varyingName")

`string`

#### Returns[​](#returns-4 "Direct link to Returns")

`Buffer` | `BufferRange` | `null`

#### Deprecated[​](#deprecated-1 "Direct link to Deprecated")

App knows what buffers it is passing in - Returns the Buffer or BufferRange for given varying name.

#### Inherited from[​](#inherited-from-5 "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`getBuffer`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#getbuffer)

***

### ~~readAsync()~~[​](#readasync "Direct link to readasync")

> **readAsync**(`varyingName`): `Promise`<`Uint8Array`<`ArrayBufferLike`>>

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:170](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L170)

#### Parameters[​](#parameters-3 "Direct link to Parameters")

##### varyingName[​](#varyingname-1 "Direct link to varyingName")

`string`

#### Returns[​](#returns-5 "Direct link to Returns")

`Promise`<`Uint8Array`<`ArrayBufferLike`>>

#### Deprecated[​](#deprecated-2 "Direct link to Deprecated")

App knows what buffers it is passing in - Reads the Buffer or BufferRange for given varying name.

#### Inherited from[​](#inherited-from-6 "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`readAsync`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#readasync)

***

### run()[​](#run "Direct link to run()")

> **run**(`options?`): `void`

Defined in: [modules/engine/src/api/tables/gpu-table-transform.ts:112](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/tables/gpu-table-transform.ts#L112)

Runs the transform once and optionally copies transform outputs back into input vectors.

#### Parameters[​](#parameters-4 "Direct link to Parameters")

##### options?[​](#options-1 "Direct link to options?")

`DeviceResourceProps` & `object` & `object` | `undefined`

`DeviceResourceProps` & `object` & `object`

***

`undefined`

#### Returns[​](#returns-6 "Direct link to Returns")

`void`

#### Overrides[​](#overrides-2 "Direct link to Overrides")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`run`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#run)

***

### setOutputVectors()[​](#setoutputvectors "Direct link to setOutputVectors()")

> **setOutputVectors**(`vectors`): `void`

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:136](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L136)

Binds borrowed output ranges without taking ownership or repacking vector chunks.

#### Parameters[​](#parameters-5 "Direct link to Parameters")

##### vectors[​](#vectors "Direct link to vectors")

[`GPUVectorModelInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelInputs.md)

#### Returns[​](#returns-7 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-7 "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`setOutputVectors`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#setoutputvectors)

***

### isSupported()[​](#issupported "Direct link to isSupported()")

> `static` **isSupported**(`device`): `boolean`

Defined in: [modules/engine/src/api/compute/buffer-transform.ts:63](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/buffer-transform.ts#L63)

#### Parameters[​](#parameters-6 "Direct link to Parameters")

##### device[​](#device-2 "Direct link to device")

`Device`

#### Returns[​](#returns-8 "Direct link to Returns")

`boolean`

#### Inherited from[​](#inherited-from-8 "Direct link to Inherited from")

[`BufferTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md).[`isSupported`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/BufferTransform.md#issupported)
