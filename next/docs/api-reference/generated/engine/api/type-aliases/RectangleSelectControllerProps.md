# Type Alias: RectangleSelectControllerProps

> **RectangleSelectControllerProps** = `object`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:39](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L39)

## Properties[​](#properties "Direct link to Properties")

### getView[​](#getview "Direct link to getView")

> **getView**: () => [`FlatViewState`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/FlatViewState.md)

Defined in: [modules/engine/src/api/controls/flat-controller.ts:40](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L40)

#### Returns[​](#returns "Direct link to Returns")

[`FlatViewState`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/FlatViewState.md)

***

### isActivationEvent?[​](#isactivationevent "Direct link to isActivationEvent?")

> `optional` **isActivationEvent?**: (`event`) => `boolean`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:45](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L45)

Defaults to primary-button Shift+drag so ordinary canvas interaction remains available.

#### Parameters[​](#parameters "Direct link to Parameters")

##### event[​](#event "Direct link to event")

`PointerEvent`

#### Returns[​](#returns-1 "Direct link to Returns")

`boolean`

***

### minimumPixelSize?[​](#minimumpixelsize "Direct link to minimumPixelSize?")

> `optional` **minimumPixelSize?**: `number`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:46](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L46)

***

### onInteractionStart?[​](#oninteractionstart "Direct link to onInteractionStart?")

> `optional` **onInteractionStart?**: () => `void`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:43](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L43)

#### Returns[​](#returns-2 "Direct link to Returns")

`void`

***

### onSelect[​](#onselect "Direct link to onSelect")

> **onSelect**: (`selection`) => `void`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:41](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L41)

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### selection[​](#selection "Direct link to selection")

[`RectangleSelection`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/RectangleSelection.md)

#### Returns[​](#returns-3 "Direct link to Returns")

`void`

***

### onSelectionChange?[​](#onselectionchange "Direct link to onSelectionChange?")

> `optional` **onSelectionChange?**: (`selection`) => `void`

Defined in: [modules/engine/src/api/controls/flat-controller.ts:42](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/flat-controller.ts#L42)

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### selection[​](#selection-1 "Direct link to selection")

[`RectangleSelection`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/RectangleSelection.md) | `null`

#### Returns[​](#returns-4 "Direct link to Returns")

`void`
