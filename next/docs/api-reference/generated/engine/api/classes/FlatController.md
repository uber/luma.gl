# Class: FlatController

Defined in: [modules/engine/src/api/controls/flat-controller.ts:50](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L50)

Pointer controller for flat timelines and other bounded two-dimensional data views.

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new FlatController**(`canvas`, `props`): `FlatController`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:63](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L63)

#### Parameters[​](#parameters "Direct link to Parameters")

##### canvas[​](#canvas "Direct link to canvas")

`HTMLCanvasElement`

##### props[​](#props "Direct link to props")

[`FlatControllerProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/FlatControllerProps.md)

#### Returns[​](#returns "Direct link to Returns")

`FlatController`

## Properties[​](#properties "Direct link to Properties")

### canvas[​](#canvas-1 "Direct link to canvas")

> `readonly` **canvas**: `HTMLCanvasElement`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:51](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L51)

***

### props[​](#props-1 "Direct link to props")

> `readonly` **props**: `Required`<`Pick`<[`FlatControllerProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/FlatControllerProps.md), `"zoomSpeed"` | `"minimumXRange"` | `"dragThreshold"`>> & `Omit`<[`FlatControllerProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/FlatControllerProps.md), `"zoomSpeed"` | `"minimumXRange"` | `"dragThreshold"`>

Defined in: [modules/engine/src/api/controls/flat-controller.ts:52](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L52)

## Methods[​](#methods "Direct link to Methods")

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:83](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L83)

#### Returns[​](#returns-1 "Direct link to Returns")

`void`
