# Abstract Class: CommandEncoder

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:160](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L160)

Records commands onto a single backend command encoder and can finish them into one command buffer. DeviceResource helpers invoked through a CommandEncoder must record onto that encoder rather than allocating hidden encoders or submitting work eagerly.

## Extends[​](#extends "Direct link to Extends")

* [`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md)<[`CommandEncoderProps`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/CommandEncoderProps.md)>

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new CommandEncoder**(`device`, `props`): `CommandEncoder`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:169](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L169)

#### Parameters[​](#parameters "Direct link to Parameters")

##### device[​](#device "Direct link to device")

[`Device`](https://luma.gl/next/docs/api-reference/generated/core/classes/Device.md)

##### props[​](#props "Direct link to props")

[`CommandEncoderProps`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/CommandEncoderProps.md)

#### Returns[​](#returns "Direct link to Returns")

`CommandEncoder`

#### Overrides[​](#overrides "Direct link to Overrides")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`constructor`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#constructor)

## Properties[​](#properties "Direct link to Properties")

### \_gpuTimeMs?[​](#_gputimems "Direct link to _gpuTimeMs?")

> `optional` **\_gpuTimeMs?**: `number`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:167](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L167)

***

### device[​](#device-1 "Direct link to device")

> `abstract` `readonly` **device**: [`Device`](https://luma.gl/next/docs/api-reference/generated/core/classes/Device.md)

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:127](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L127)

The device that this resource is associated with

#### Inherited from[​](#inherited-from "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`device`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#device)

***

### handle[​](#handle "Direct link to handle")

> `abstract` `readonly` **handle**: `unknown`

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:129](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L129)

The handle for the underlying resource, e.g. WebGL object or WebGPU handle

#### Inherited from[​](#inherited-from-1 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`handle`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#handle)

***

### id[​](#id "Direct link to id")

> **id**: `string`

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:121](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L121)

props.id, for debugging.

#### Inherited from[​](#inherited-from-2 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`id`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#id)

***

### props[​](#props-1 "Direct link to props")

> `readonly` **props**: `Required`<`Props`>

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:123](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L123)

The props that this resource was created with

#### Inherited from[​](#inherited-from-3 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`props`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#props-1)

***

### userData[​](#userdata "Direct link to userData")

> `readonly` **userData**: `Record`<`string`, `unknown`> = `{}`

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:125](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L125)

User data object, reserved for the application

#### Inherited from[​](#inherited-from-4 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`userData`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#userdata)

***

### defaultProps[​](#defaultprops "Direct link to defaultProps")

> `static` **defaultProps**: `Required`<[`CommandEncoderProps`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/CommandEncoderProps.md)>

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:307](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L307)

Default properties for resource

#### Overrides[​](#overrides-1 "Direct link to Overrides")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`defaultProps`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#defaultprops)

## Accessors[​](#accessors "Direct link to Accessors")

### \[toStringTag][​](#tostringtag "Direct link to \[toStringTag]")

#### Get Signature[​](#get-signature "Direct link to Get Signature")

> **get** **\[toStringTag]**(): `string`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:161](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L161)

##### Returns[​](#returns-1 "Direct link to Returns")

`string`

#### Overrides[​](#overrides-2 "Direct link to Overrides")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`[toStringTag]`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#tostringtag)

***

### destroyed[​](#destroyed "Direct link to destroyed")

#### Get Signature[​](#get-signature-1 "Direct link to Get Signature")

> **get** **destroyed**(): `boolean`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:27](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L27)

Whether destruction has completed, including when cleanup reported an error.

##### Returns[​](#returns-2 "Direct link to Returns")

`boolean`

#### Inherited from[​](#inherited-from-5 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`destroyed`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#destroyed)

***

### isHandleBorrowed[​](#ishandleborrowed "Direct link to isHandleBorrowed")

#### Get Signature[​](#get-signature-2 "Direct link to Get Signature")

> **get** **isHandleBorrowed**(): `boolean`

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:146](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L146)

Whether luma.gl may only reference the opaque externally owned resource handle.

##### Returns[​](#returns-3 "Direct link to Returns")

`boolean`

#### Inherited from[​](#inherited-from-6 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`isHandleBorrowed`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#ishandleborrowed)

***

### ownedResources[​](#ownedresources "Direct link to ownedResources")

#### Get Signature[​](#get-signature-3 "Direct link to Get Signature")

> **get** **ownedResources**(): readonly [`Resource`](https://luma.gl/next/docs/api-reference/generated/core/classes/Resource.md)\[]

Defined in: [modules/core/src/api/adapter/resources/resource.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L22)

A snapshot of this resource's children. Mutating the snapshot cannot change ownership.

##### Returns[​](#returns-4 "Direct link to Returns")

readonly [`Resource`](https://luma.gl/next/docs/api-reference/generated/core/classes/Resource.md)\[]

#### Inherited from[​](#inherited-from-7 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`ownedResources`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#ownedresources)

***

### owner[​](#owner "Direct link to owner")

#### Get Signature[​](#get-signature-4 "Direct link to Get Signature")

> **get** **owner**(): [`Resource`](https://luma.gl/next/docs/api-reference/generated/core/classes/Resource.md) | `null`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:17](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L17)

The resource responsible for destroying this resource, or null for caller-managed lifetime.

##### Returns[​](#returns-5 "Direct link to Returns")

[`Resource`](https://luma.gl/next/docs/api-reference/generated/core/classes/Resource.md) | `null`

#### Inherited from[​](#inherited-from-8 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`owner`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#owner)

***

### ownsHandle[​](#ownshandle "Direct link to ownsHandle")

#### Get Signature[​](#get-signature-5 "Direct link to Get Signature")

> **get** **ownsHandle**(): `boolean`

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:139](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L139)

Whether luma.gl created and owns the underlying resource handle.

##### Returns[​](#returns-6 "Direct link to Returns")

`boolean`

#### Inherited from[​](#inherited-from-9 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`ownsHandle`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#ownshandle)

## Methods[​](#methods "Direct link to Methods")

### \[dispose]\()[​](#dispose "Direct link to \[dispose]()")

> **\[dispose]**(): `void`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:50](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L50)

Destroy the resource when leaving a using scope.

#### Returns[​](#returns-7 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-10 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`[dispose]`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#dispose)

***

### ~~attachResource()~~[​](#attachresource "Direct link to attachresource")

> **attachResource**(`resource`): `void`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:96](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L96)

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### resource[​](#resource "Direct link to resource")

[`Resource`](https://luma.gl/next/docs/api-reference/generated/core/classes/Resource.md)

#### Returns[​](#returns-8 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated "Direct link to Deprecated")

Use resource.transferOwnershipTo(this).

#### Inherited from[​](#inherited-from-11 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`attachResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#attachresource)

***

### beginComputePass()[​](#begincomputepass "Direct link to beginComputePass()")

> `abstract` **beginComputePass**(`props?`): [`ComputePass`](https://luma.gl/next/docs/api-reference/generated/core/classes/ComputePass.md)

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:186](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L186)

Create a ComputePass using the default CommandEncoder

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### props?[​](#props-2 "Direct link to props?")

[`ComputePassProps`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/ComputePassProps.md)

#### Returns[​](#returns-9 "Direct link to Returns")

[`ComputePass`](https://luma.gl/next/docs/api-reference/generated/core/classes/ComputePass.md)

***

### beginRenderPass()[​](#beginrenderpass "Direct link to beginRenderPass()")

> `abstract` **beginRenderPass**(`props?`): [`RenderPass`](https://luma.gl/next/docs/api-reference/generated/core/classes/RenderPass.md)

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:183](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L183)

Create a RenderPass using the default CommandEncoder

#### Parameters[​](#parameters-3 "Direct link to Parameters")

##### props?[​](#props-3 "Direct link to props?")

[`RenderPassProps`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/RenderPassProps.md)

#### Returns[​](#returns-10 "Direct link to Returns")

[`RenderPass`](https://luma.gl/next/docs/api-reference/generated/core/classes/RenderPass.md)

***

### captureTimestampQuerySet()?[​](#capturetimestampqueryset "Direct link to captureTimestampQuerySet()?")

> `optional` **captureTimestampQuerySet**(`querySet`): [`TimestampQuerySnapshot`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/TimestampQuerySnapshot.md)

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:250](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L250)

WebGPU-only capture of this encoding's timestamp results, resolved before query reuse.

#### Parameters[​](#parameters-4 "Direct link to Parameters")

##### querySet[​](#queryset "Direct link to querySet")

[`QuerySet`](https://luma.gl/next/docs/api-reference/generated/core/classes/QuerySet.md)

#### Returns[​](#returns-11 "Direct link to Returns")

[`TimestampQuerySnapshot`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/TimestampQuerySnapshot.md)

***

### copyBufferToBuffer()[​](#copybuffertobuffer "Direct link to copyBufferToBuffer()")

> `abstract` **copyBufferToBuffer**(`options`): `void`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:189](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L189)

Add a command that that copies data from a sub-region of a Buffer to a sub-region of another Buffer.

#### Parameters[​](#parameters-5 "Direct link to Parameters")

##### options[​](#options "Direct link to options")

[`CopyBufferToBufferOptions`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/CopyBufferToBufferOptions.md)

#### Returns[​](#returns-12 "Direct link to Returns")

`void`

***

### copyBufferToTexture()[​](#copybuffertotexture "Direct link to copyBufferToTexture()")

> `abstract` **copyBufferToTexture**(`options`): `void`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:192](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L192)

Add a command that copies data from a sub-region of a GPUBuffer to a sub-region of one or multiple continuous texture subresources.

#### Parameters[​](#parameters-6 "Direct link to Parameters")

##### options[​](#options-1 "Direct link to options")

[`CopyBufferToTextureOptions`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/CopyBufferToTextureOptions.md)

#### Returns[​](#returns-13 "Direct link to Returns")

`void`

***

### copyTextureToBuffer()[​](#copytexturetobuffer "Direct link to copyTextureToBuffer()")

> `abstract` **copyTextureToBuffer**(`options`): `void`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:195](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L195)

Add a command that copies data from a sub-region of one or multiple continuous texture subresources to a sub-region of a Buffer.

#### Parameters[​](#parameters-7 "Direct link to Parameters")

##### options[​](#options-2 "Direct link to options")

[`CopyTextureToBufferOptions`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/CopyTextureToBufferOptions.md)

#### Returns[​](#returns-14 "Direct link to Returns")

`void`

***

### copyTextureToTexture()[​](#copytexturetotexture "Direct link to copyTextureToTexture()")

> `abstract` **copyTextureToTexture**(`options`): `void`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:198](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L198)

Add a command that copies data from a sub-region of one or multiple contiguous texture subresources to another sub-region of one or multiple continuous texture subresources.

#### Parameters[​](#parameters-8 "Direct link to Parameters")

##### options[​](#options-3 "Direct link to options")

[`CopyTextureToTextureOptions`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/CopyTextureToTextureOptions.md)

#### Returns[​](#returns-15 "Direct link to Returns")

`void`

***

### ~~delete()~~[​](#delete "Direct link to delete")

> **delete**(): `this`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:90](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L90)

#### Returns[​](#returns-16 "Direct link to Returns")

`this`

#### Deprecated[​](#deprecated-1 "Direct link to Deprecated")

Use destroy().

#### Inherited from[​](#inherited-from-12 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`delete`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#delete)

***

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:55](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L55)

Destroy children before this resource. Subclasses implement hooks instead of overriding.

#### Returns[​](#returns-17 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-13 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`destroy`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#destroy)

***

### ~~destroyAttachedResource()~~[​](#destroyattachedresource "Direct link to destroyattachedresource")

> **destroyAttachedResource**(`resource`): `void`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:108](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L108)

#### Parameters[​](#parameters-9 "Direct link to Parameters")

##### resource[​](#resource-1 "Direct link to resource")

[`Resource`](https://luma.gl/next/docs/api-reference/generated/core/classes/Resource.md)

#### Returns[​](#returns-18 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated-2 "Direct link to Deprecated")

Check resource.owner and call resource.destroy().

#### Inherited from[​](#inherited-from-14 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`destroyAttachedResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#destroyattachedresource)

***

### ~~destroyAttachedResources()~~[​](#destroyattachedresources "Direct link to destroyattachedresources")

> **destroyAttachedResources**(): `void`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:115](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L115)

#### Returns[​](#returns-19 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated-3 "Direct link to Deprecated")

Destroy individually owned resources, or destroy the owner.

#### Inherited from[​](#inherited-from-15 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`destroyAttachedResources`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#destroyattachedresources)

***

### ~~detachResource()~~[​](#detachresource "Direct link to detachresource")

> **detachResource**(`resource`): `void`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:101](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L101)

#### Parameters[​](#parameters-10 "Direct link to Parameters")

##### resource[​](#resource-2 "Direct link to resource")

[`Resource`](https://luma.gl/next/docs/api-reference/generated/core/classes/Resource.md)

#### Returns[​](#returns-20 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated-4 "Direct link to Deprecated")

Use resource.transferOwnershipTo(null). Only detaches a child owned by this.

#### Inherited from[​](#inherited-from-16 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`detachResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#detachresource)

***

### finish()[​](#finish "Direct link to finish()")

> `abstract` **finish**(): [`CommandBuffer`](https://luma.gl/next/docs/api-reference/generated/core/classes/CommandBuffer.md)

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:180](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L180)

Completes recording and invalidates this encoder.

#### Returns[​](#returns-21 "Direct link to Returns")

[`CommandBuffer`](https://luma.gl/next/docs/api-reference/generated/core/classes/CommandBuffer.md)

A single-use `CommandBuffer` that inherits this encoder's `id` and `userData`.

***

### getProps()[​](#getprops "Direct link to getProps()")

> **getProps**(): `object`

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:174](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L174)

Combines a map of user props and default props, only including props from defaultProps

#### Returns[​](#returns-22 "Direct link to Returns")

`object`

returns a map of overridden default props

#### Inherited from[​](#inherited-from-17 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`getProps`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#getprops)

***

### getTimeProfilingQuerySet()[​](#gettimeprofilingqueryset "Direct link to getTimeProfilingQuerySet()")

> **getTimeProfilingQuerySet**(): [`QuerySet`](https://luma.gl/next/docs/api-reference/generated/core/classes/QuerySet.md) | `null`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:257](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L257)

#### Returns[​](#returns-23 "Direct link to Returns")

[`QuerySet`](https://luma.gl/next/docs/api-reference/generated/core/classes/QuerySet.md) | `null`

***

### getTimeProfilingSlotCount()[​](#gettimeprofilingslotcount "Direct link to getTimeProfilingSlotCount()")

> **getTimeProfilingSlotCount**(): `number`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:253](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L253)

Returns the number of query slots consumed by automatic pass profiling on this encoder.

#### Returns[​](#returns-24 "Direct link to Returns")

`number`

***

### insertDebugMarker()[​](#insertdebugmarker "Direct link to insertDebugMarker()")

> `abstract` **insertDebugMarker**(`markerLabel`): `void`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:301](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L301)

Marks a point in a stream of commands with a label

#### Parameters[​](#parameters-11 "Direct link to Parameters")

##### markerLabel[​](#markerlabel "Direct link to markerLabel")

`string`

#### Returns[​](#returns-25 "Direct link to Returns")

`void`

***

### popDebugGroup()[​](#popdebuggroup "Direct link to popDebugGroup()")

> `abstract` **popDebugGroup**(): `void`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:299](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L299)

Ends the labeled debug group most recently started by pushDebugGroup()

#### Returns[​](#returns-26 "Direct link to Returns")

`void`

***

### pushDebugGroup()[​](#pushdebuggroup "Direct link to pushDebugGroup()")

> `abstract` **pushDebugGroup**(`groupLabel`): `void`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:297](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L297)

Begins a labeled debug group containing subsequent commands

#### Parameters[​](#parameters-12 "Direct link to Parameters")

##### groupLabel[​](#grouplabel "Direct link to groupLabel")

`string`

#### Returns[​](#returns-27 "Direct link to Returns")

`void`

***

### resolveQuerySet()[​](#resolvequeryset "Direct link to resolveQuerySet()")

> `abstract` **resolveQuerySet**(`querySet`, `destination`, `options?`): `void`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:206](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L206)

Reads results from a query set into a GPU buffer. Values are 64 bits so byteLength must be querySet.props.count \* 8

#### Parameters[​](#parameters-13 "Direct link to Parameters")

##### querySet[​](#queryset-1 "Direct link to querySet")

[`QuerySet`](https://luma.gl/next/docs/api-reference/generated/core/classes/QuerySet.md)

##### destination[​](#destination "Direct link to destination")

[`Buffer`](https://luma.gl/next/docs/api-reference/generated/core/classes/Buffer.md)

##### options?[​](#options-4 "Direct link to options?")

###### destinationOffset?[​](#destinationoffset "Direct link to destinationOffset?")

`number`

###### firstQuery?[​](#firstquery "Direct link to firstQuery?")

`number`

###### queryCount?[​](#querycount "Direct link to queryCount?")

`number`

#### Returns[​](#returns-28 "Direct link to Returns")

`void`

***

### resolveTimeProfilingQuerySet()[​](#resolvetimeprofilingqueryset "Direct link to resolveTimeProfilingQuerySet()")

> **resolveTimeProfilingQuerySet**(): `Promise`<`void`>

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:223](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L223)

Reads all resolved timestamp pairs on the current profiler query set and caches the sum as milliseconds on this encoder.

#### Returns[​](#returns-29 "Direct link to Returns")

`Promise`<`void`>

***

### toJSON()[​](#tojson "Direct link to toJSON()")

> **toJSON**(): `string`

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:116](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L116)

Compact serialization for assertion diffs and structured debug logs.

#### Returns[​](#returns-30 "Direct link to Returns")

`string`

#### Inherited from[​](#inherited-from-18 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`toJSON`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#tojson)

***

### toString()[​](#tostring "Direct link to toString()")

> **toString**(): `string`

Defined in: [modules/core/src/api/adapter/resources/device-resource.ts:111](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/device-resource.ts#L111)

Returns a string representation of an object.

#### Returns[​](#returns-31 "Direct link to Returns")

`string`

#### Inherited from[​](#inherited-from-19 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`toString`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#tostring)

***

### transferOwnershipTo()[​](#transferownershipto "Direct link to transferOwnershipTo()")

> **transferOwnershipTo**(`owner`): `this`

Defined in: [modules/core/src/api/adapter/resources/resource.ts:32](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/resource.ts#L32)

Transfer exclusive ownership, or return lifetime responsibility to the caller with null.

#### Parameters[​](#parameters-14 "Direct link to Parameters")

##### owner[​](#owner-1 "Direct link to owner")

[`Resource`](https://luma.gl/next/docs/api-reference/generated/core/classes/Resource.md) | `null`

#### Returns[​](#returns-32 "Direct link to Returns")

`this`

#### Inherited from[​](#inherited-from-20 "Direct link to Inherited from")

[`DeviceResource`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md).[`transferOwnershipTo`](https://luma.gl/next/docs/api-reference/generated/core/classes/DeviceResource.md#transferownershipto)

***

### withTimeProfilingQuerySet()?[​](#withtimeprofilingqueryset "Direct link to withTimeProfilingQuerySet()?")

> `optional` **withTimeProfilingQuerySet**<`Result`>(`querySet`, `encode`): `Result`

Defined in: [modules/core/src/api/adapter/resources/command-encoder.ts:217](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/command-encoder.ts#L217)

WebGPU-only scoped profiling. Use a fresh query set for each scope.

#### Type Parameters[​](#type-parameters "Direct link to Type Parameters")

##### Result[​](#result "Direct link to Result")

`Result`

#### Parameters[​](#parameters-15 "Direct link to Parameters")

##### querySet[​](#queryset-2 "Direct link to querySet")

[`QuerySet`](https://luma.gl/next/docs/api-reference/generated/core/classes/QuerySet.md)

##### encode[​](#encode "Direct link to encode")

() => `Result`

#### Returns[​](#returns-33 "Direct link to Returns")

`Result`
