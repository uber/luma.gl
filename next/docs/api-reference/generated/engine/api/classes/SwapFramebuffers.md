# Class: SwapFramebuffers

Defined in: [modules/engine/src/api/compute/swap.ts:43](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/swap.ts#L43)

Helper for managing double-buffered framebuffers

## Extends[​](#extends "Direct link to Extends")

* [`Swap`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md)<`Framebuffer`>

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new SwapFramebuffers**(`device`, `props`): `SwapFramebuffers`

Defined in: [modules/engine/src/api/compute/swap.ts:44](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/swap.ts#L44)

#### Parameters[​](#parameters "Direct link to Parameters")

##### device[​](#device "Direct link to device")

`Device`

##### props[​](#props "Direct link to props")

`FramebufferProps`

#### Returns[​](#returns "Direct link to Returns")

`SwapFramebuffers`

#### Overrides[​](#overrides "Direct link to Overrides")

[`Swap`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md).[`constructor`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md#constructor)

## Properties[​](#properties "Direct link to Properties")

### current[​](#current "Direct link to current")

> **current**: `Framebuffer`

Defined in: [modules/engine/src/api/compute/swap.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/swap.ts#L18)

The current resource - usually the source for renders or computations

#### Inherited from[​](#inherited-from "Direct link to Inherited from")

[`Swap`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md).[`current`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md#current)

***

### id[​](#id "Direct link to id")

> **id**: `string`

Defined in: [modules/engine/src/api/compute/swap.ts:15](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/swap.ts#L15)

#### Inherited from[​](#inherited-from-1 "Direct link to Inherited from")

[`Swap`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md).[`id`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md#id)

***

### next[​](#next "Direct link to next")

> **next**: `Framebuffer`

Defined in: [modules/engine/src/api/compute/swap.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/swap.ts#L20)

The next resource - usually the target/destination for transforms / computations

#### Inherited from[​](#inherited-from-2 "Direct link to Inherited from")

[`Swap`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md).[`next`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md#next)

## Methods[​](#methods "Direct link to Methods")

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/compute/swap.ts:29](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/swap.ts#L29)

Destroys the two managed resources

#### Returns[​](#returns-1 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-3 "Direct link to Inherited from")

[`Swap`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md).[`destroy`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md#destroy)

***

### resize()[​](#resize "Direct link to resize()")

> **resize**(`size`): `boolean`

Defined in: [modules/engine/src/api/compute/swap.ts:92](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/swap.ts#L92)

Resizes the Framebuffers.

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### size[​](#size "Direct link to size")

###### height[​](#height "Direct link to height")

`number`

###### width[​](#width "Direct link to width")

`number`

#### Returns[​](#returns-2 "Direct link to Returns")

`boolean`

true if the size changed, otherwise exiting framebuffers were preserved

#### Note[​](#note "Direct link to Note")

any contents are not preserved!

***

### swap()[​](#swap "Direct link to swap()")

> **swap**(): `void`

Defined in: [modules/engine/src/api/compute/swap.ts:35](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/compute/swap.ts#L35)

Make the next resource into the current resource, and reuse the current resource as the next resource

#### Returns[​](#returns-3 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-4 "Direct link to Inherited from")

[`Swap`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md).[`swap`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Swap.md#swap)
