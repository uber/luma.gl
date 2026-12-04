# Class: ComparisonSplitter

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:31](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L31)

Accessible, self-contained DOM divider for comparing two views of one canvas.

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new ComparisonSplitter**(`__namedParameters`): `ComparisonSplitter`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:46](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L46)

#### Parameters[​](#parameters "Direct link to Parameters")

##### \_\_namedParameters[​](#__namedparameters "Direct link to __namedParameters")

[`ComparisonSplitterProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/ComparisonSplitterProps.md)

#### Returns[​](#returns "Direct link to Returns")

`ComparisonSplitter`

## Properties[​](#properties "Direct link to Properties")

### element[​](#element "Direct link to element")

> `readonly` **element**: `HTMLDivElement`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:33](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L33)

Focusable DOM separator. Its children and inline styles are owned by this instance.

## Methods[​](#methods "Direct link to Methods")

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:132](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L132)

Releases pointer capture, removes interaction handlers, and detaches this divider.

#### Returns[​](#returns-1 "Direct link to Returns")

`void`

***

### setValue()[​](#setvalue "Direct link to setValue()")

> **setValue**(`value`): `void`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:151](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L151)

Updates the normalized divider position without firing interaction callbacks.

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### value[​](#value "Direct link to value")

`number`

#### Returns[​](#returns-2 "Direct link to Returns")

`void`

***

### setVisible()[​](#setvisible "Direct link to setVisible()")

> **setVisible**(`visible`): `void`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:156](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L156)

Hides or shows the divider while preserving its normalized position.

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### visible[​](#visible "Direct link to visible")

`boolean`

#### Returns[​](#returns-3 "Direct link to Returns")

`void`

***

### updateLayout()[​](#updatelayout "Direct link to updateLayout()")

> **updateLayout**(): `void`

Defined in: [modules/engine/src/api/controls/comparison-splitter.ts:162](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/controls/comparison-splitter.ts#L162)

Repositions the divider after the canvas or optional host moves, scrolls, or resizes.

#### Returns[​](#returns-4 "Direct link to Returns")

`void`
