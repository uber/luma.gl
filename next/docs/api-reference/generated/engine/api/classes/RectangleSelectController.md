# Class: RectangleSelectController

Defined in: [modules/engine/src/api/controls/flat-controller.ts:268](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L268)

Capture-phase rectangle selector that can coexist with an ordinary canvas controller.

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new RectangleSelectController**(`canvas`, `props`): `RectangleSelectController`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:281](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L281)

#### Parameters[​](#parameters "Direct link to Parameters")

##### canvas[​](#canvas "Direct link to canvas")

`HTMLCanvasElement`

##### props[​](#props "Direct link to props")

[`RectangleSelectControllerProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/RectangleSelectControllerProps.md)

#### Returns[​](#returns "Direct link to Returns")

`RectangleSelectController`

## Properties[​](#properties "Direct link to Properties")

### canvas[​](#canvas-1 "Direct link to canvas")

> `readonly` **canvas**: `HTMLCanvasElement`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:269](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L269)

***

### props[​](#props-1 "Direct link to props")

> `readonly` **props**: `Required`<`Pick`<[`RectangleSelectControllerProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/RectangleSelectControllerProps.md), `"isActivationEvent"` | `"minimumPixelSize"`>> & `Omit`<[`RectangleSelectControllerProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/RectangleSelectControllerProps.md), `"isActivationEvent"` | `"minimumPixelSize"`>

Defined in: [modules/engine/src/api/controls/flat-controller.ts:270](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L270)

## Methods[​](#methods "Direct link to Methods")

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:294](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L294)

#### Returns[​](#returns-1 "Direct link to Returns")

`void`
