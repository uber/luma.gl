# Type Alias: AnimationProps

> **AnimationProps** = `object`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:10](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L10)

Properties passed to every render frame

## Properties[​](#properties "Direct link to Properties")

### \_mousePosition?[​](#_mouseposition "Direct link to _mousePosition?")

> `optional` **\_mousePosition?**: \[`number`, `number`] | `null`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:34](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L34)

***

### animationFrame[​](#animationframe "Direct link to animationFrame")

> **animationFrame**: `unknown` | `null`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:33](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L33)

Experimental v10 work-in-progress frame payload from a custom animation frame provider.

***

### animationLoop[​](#animationloop "Direct link to animationLoop")

> **animationLoop**: [`AnimationLoop`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/AnimationLoop.md)

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:11](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L11)

***

### aspect[​](#aspect "Direct link to aspect")

> **aspect**: `number`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:17](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L17)

***

### canvas[​](#canvas "Direct link to canvas")

> **canvas**: `HTMLCanvasElement` | `OffscreenCanvas`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L14)

***

### canvasContext[​](#canvascontext "Direct link to canvasContext")

> **canvasContext**: `CanvasContext`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:13](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L13)

***

### device[​](#device "Direct link to device")

> **device**: `Device`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L12)

***

### engineTime[​](#enginetime "Direct link to engineTime")

> **engineTime**: `number`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L22)

***

### height[​](#height "Direct link to height")

> **height**: `number`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L16)

***

### mobileQuality?[​](#mobilequality "Direct link to mobileQuality?")

> `optional` **mobileQuality?**: `Readonly`<`Record`<`string`, `boolean` | `number`>>

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:37](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L37)

Optional application-provided quality settings for adaptive renderers.

***

### needsRedraw?[​](#needsredraw "Direct link to needsRedraw?")

> `optional` **needsRedraw?**: `string` | `false`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:27](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L27)

***

### startTime[​](#starttime "Direct link to startTime")

> **startTime**: `number`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:21](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L21)

***

### tick[​](#tick "Direct link to tick")

> **tick**: `number`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:23](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L23)

***

### time[​](#time "Direct link to time")

> **time**: `number`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L20)

***

### timeline[​](#timeline "Direct link to timeline")

> **timeline**: [`Timeline`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Timeline.md) | `null`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:29](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L29)

***

### tock[​](#tock "Direct link to tock")

> **tock**: `number`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L24)

***

### width[​](#width "Direct link to width")

> **width**: `number`

Defined in: [modules/engine/src/api/animation-loop/animation-props.ts:15](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation-loop/animation-props.ts#L15)
