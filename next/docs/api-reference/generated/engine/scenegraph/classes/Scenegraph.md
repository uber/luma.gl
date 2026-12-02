# Class: Scenegraph

Defined in: [modules/engine/src/scenegraph/scenegraph.ts:43](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/scenegraph.ts#L43)

One runtime scene with independently movable, batched asset placements.

## Extends[​](#extends "Direct link to Extends")

* `Resource`

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new Scenegraph**(): `Scenegraph`

#### Returns[​](#returns "Direct link to Returns")

`Scenegraph`

#### Inherited from[​](#inherited-from "Direct link to Inherited from")

`Resource.constructor`

## Properties[​](#properties "Direct link to Properties")

### root[​](#root "Direct link to root")

> `readonly` **root**: [`GroupNode`](https://luma.gl/next/docs/api-reference/generated/engine/scenegraph/classes/GroupNode.md)

Defined in: [modules/engine/src/scenegraph/scenegraph.ts:45](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/scenegraph.ts#L45)

Transform parent of the scene's placements.

## Accessors[​](#accessors "Direct link to Accessors")

### destroyed[​](#destroyed "Direct link to destroyed")

#### Get Signature[​](#get-signature "Direct link to Get Signature")

> **get** **destroyed**(): `boolean`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:14

Whether destruction has completed, including when cleanup reported an error.

##### Returns[​](#returns-1 "Direct link to Returns")

`boolean`

#### Inherited from[​](#inherited-from-1 "Direct link to Inherited from")

`Resource.destroyed`

***

### ownedResources[​](#ownedresources "Direct link to ownedResources")

#### Get Signature[​](#get-signature-1 "Direct link to Get Signature")

> **get** **ownedResources**(): readonly `Resource`\[]

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:12

A snapshot of this resource's children. Mutating the snapshot cannot change ownership.

##### Returns[​](#returns-2 "Direct link to Returns")

readonly `Resource`\[]

#### Inherited from[​](#inherited-from-2 "Direct link to Inherited from")

`Resource.ownedResources`

***

### owner[​](#owner "Direct link to owner")

#### Get Signature[​](#get-signature-2 "Direct link to Get Signature")

> **get** **owner**(): `Resource` | `null`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:10

The resource responsible for destroying this resource, or null for caller-managed lifetime.

##### Returns[​](#returns-3 "Direct link to Returns")

`Resource` | `null`

#### Inherited from[​](#inherited-from-3 "Direct link to Inherited from")

`Resource.owner`

## Methods[​](#methods "Direct link to Methods")

### \[dispose]\()[​](#dispose "Direct link to \[dispose]()")

> **\[dispose]**(): `void`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:18

Destroy the resource when leaving a using scope.

#### Returns[​](#returns-4 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-4 "Direct link to Inherited from")

`Resource.[dispose]`

***

### ~~attachResource()~~[​](#attachresource "Direct link to attachresource")

> **attachResource**(`resource`): `void`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:24

#### Parameters[​](#parameters "Direct link to Parameters")

##### resource[​](#resource "Direct link to resource")

`Resource`

#### Returns[​](#returns-5 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated "Direct link to Deprecated")

Use resource.transferOwnershipTo(this).

#### Inherited from[​](#inherited-from-5 "Direct link to Inherited from")

`Resource.attachResource`

***

### ~~delete()~~[​](#delete "Direct link to delete")

> **delete**(): `this`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:22

#### Returns[​](#returns-6 "Direct link to Returns")

`this`

#### Deprecated[​](#deprecated-1 "Direct link to Deprecated")

Use destroy().

#### Inherited from[​](#inherited-from-6 "Direct link to Inherited from")

`Resource.delete`

***

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:20

Destroy children before this resource. Subclasses implement hooks instead of overriding.

#### Returns[​](#returns-7 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-7 "Direct link to Inherited from")

`Resource.destroy`

***

### ~~destroyAttachedResource()~~[​](#destroyattachedresource "Direct link to destroyattachedresource")

> **destroyAttachedResource**(`resource`): `void`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:28

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### resource[​](#resource-1 "Direct link to resource")

`Resource`

#### Returns[​](#returns-8 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated-2 "Direct link to Deprecated")

Check resource.owner and call resource.destroy().

#### Inherited from[​](#inherited-from-8 "Direct link to Inherited from")

`Resource.destroyAttachedResource`

***

### ~~destroyAttachedResources()~~[​](#destroyattachedresources "Direct link to destroyattachedresources")

> **destroyAttachedResources**(): `void`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:30

#### Returns[​](#returns-9 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated-3 "Direct link to Deprecated")

Destroy individually owned resources, or destroy the owner.

#### Inherited from[​](#inherited-from-9 "Direct link to Inherited from")

`Resource.destroyAttachedResources`

***

### ~~detachResource()~~[​](#detachresource "Direct link to detachresource")

> **detachResource**(`resource`): `void`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:26

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### resource[​](#resource-2 "Direct link to resource")

`Resource`

#### Returns[​](#returns-10 "Direct link to Returns")

`void`

#### Deprecated[​](#deprecated-4 "Direct link to Deprecated")

Use resource.transferOwnershipTo(null). Only detaches a child owned by this.

#### Inherited from[​](#inherited-from-10 "Direct link to Inherited from")

`Resource.detachResource`

***

### draw()[​](#draw "Direct link to draw()")

> **draw**(`pass`, `view`): `number`

Defined in: [modules/engine/src/scenegraph/scenegraph.ts:65](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/scenegraph.ts#L65)

Batch visible root placements by asset, composing the scene and placement transforms.

#### Parameters[​](#parameters-3 "Direct link to Parameters")

##### pass[​](#pass "Direct link to pass")

`RenderPass`

##### view[​](#view "Direct link to view")

[`ScenegraphView`](https://luma.gl/next/docs/api-reference/generated/engine/scenegraph/type-aliases/ScenegraphView.md)

#### Returns[​](#returns-11 "Direct link to Returns")

`number`

***

### instantiate()[​](#instantiate "Direct link to instantiate()")

> **instantiate**(`asset`): [`GroupNode`](https://luma.gl/next/docs/api-reference/generated/engine/scenegraph/classes/GroupNode.md)

Defined in: [modules/engine/src/scenegraph/scenegraph.ts:50](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/scenegraph.ts#L50)

Place a borrowed asset under the scene root. Destroy the returned group to remove it.

#### Parameters[​](#parameters-4 "Direct link to Parameters")

##### asset[​](#asset "Direct link to asset")

[`ScenegraphAsset`](https://luma.gl/next/docs/api-reference/generated/engine/scenegraph/classes/ScenegraphAsset.md)

#### Returns[​](#returns-12 "Direct link to Returns")

[`GroupNode`](https://luma.gl/next/docs/api-reference/generated/engine/scenegraph/classes/GroupNode.md)

***

### transferOwnershipTo()[​](#transferownershipto "Direct link to transferOwnershipTo()")

> **transferOwnershipTo**(`owner`): `this`

Defined in: modules/core/dist/api/adapter/resources/resource.d.ts:16

Transfer exclusive ownership, or return lifetime responsibility to the caller with null.

#### Parameters[​](#parameters-5 "Direct link to Parameters")

##### owner[​](#owner-1 "Direct link to owner")

`Resource` | `null`

#### Returns[​](#returns-13 "Direct link to Returns")

`this`

#### Inherited from[​](#inherited-from-11 "Direct link to Inherited from")

`Resource.transferOwnershipTo`
