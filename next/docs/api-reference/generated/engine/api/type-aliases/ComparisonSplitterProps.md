# Type Alias: ComparisonSplitterProps

> **ComparisonSplitterProps** = `object`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:6](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L6)

Configuration for an accessible, independently styled canvas comparison divider.

## Properties[​](#properties "Direct link to Properties")

### accentColor?[​](#accentcolor "Direct link to accentColor?")

> `optional` **accentColor?**: `string`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L20)

CSS color applied independently to this divider's line, handle, and glow.

***

### canvas[​](#canvas "Direct link to canvas")

> **canvas**: `HTMLCanvasElement`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:8](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L8)

Canvas whose client rectangle determines the divider's visible bounds.

***

### container?[​](#container "Direct link to container?")

> `optional` **container?**: `HTMLElement`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L24)

Optional positioned host; defaults to a fixed overlay in the canvas document body.

***

### handleColor?[​](#handlecolor "Direct link to handleColor?")

> `optional` **handleColor?**: `string`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L22)

CSS background color applied independently to this divider's handle.

***

### id?[​](#id "Direct link to id?")

> `optional` **id?**: `string`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:10](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L10)

Optional stable identifier for application styling, automation, or accessibility.

***

### label?[​](#label "Direct link to label?")

> `optional` **label?**: `string`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L18)

Accessible description announced for the focusable separator.

***

### onChange[​](#onchange "Direct link to onChange")

> **onChange**: (`value`) => `void`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L14)

Called immediately while a pointer or keyboard interaction moves the divider.

#### Parameters[​](#parameters "Direct link to Parameters")

##### value[​](#value "Direct link to value")

`number`

#### Returns[​](#returns "Direct link to Returns")

`void`

***

### onCommit?[​](#oncommit "Direct link to onCommit?")

> `optional` **onCommit?**: (`value`) => `void`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L16)

Called once when a pointer interaction ends or a keyboard move is applied.

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### value[​](#value-1 "Direct link to value")

`number`

#### Returns[​](#returns-1 "Direct link to Returns")

`void`

***

### value[​](#value-2 "Direct link to value")

> **value**: `number`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L12)

Initial horizontal divider position, expressed between zero and one.
