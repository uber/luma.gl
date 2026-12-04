# Class: HTMLTexture

Defined in: [modules/engine/src/api/textures/html-texture.ts:44](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L44)

Live copied texture binding source backed by an HTML-in-Canvas DOM subtree.

The browser owns layout, paint invalidation, accessibility, and pointer routing for the DOM subtree. luma.gl owns only the GPU texture lifetime and the DOM-to-texture copy issued on paint.

## Implements[​](#implements "Direct link to Implements")

* [`TextureBindingSource`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md)

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new HTMLTexture**(`device`, `props`): `HTMLTexture`

Defined in: [modules/engine/src/api/textures/html-texture.ts:70](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L70)

#### Parameters[​](#parameters "Direct link to Parameters")

##### device[​](#device "Direct link to device")

`Device`

##### props[​](#props "Direct link to props")

[`HTMLTextureProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/HTMLTextureProps.md)

#### Returns[​](#returns "Direct link to Returns")

`HTMLTexture`

## Properties[​](#properties "Direct link to Properties")

### autoUpdate[​](#autoupdate "Direct link to autoUpdate")

> `readonly` **autoUpdate**: `boolean`

Defined in: [modules/engine/src/api/textures/html-texture.ts:51](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L51)

***

### canvas[​](#canvas "Direct link to canvas")

> `readonly` **canvas**: `PaintableHTMLCanvasElement`

Defined in: [modules/engine/src/api/textures/html-texture.ts:49](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L49)

***

### destroyed[​](#destroyed "Direct link to destroyed")

> **destroyed**: `boolean` = `false`

Defined in: [modules/engine/src/api/textures/html-texture.ts:57](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L57)

Whether this HTML texture has been destroyed.

***

### device[​](#device-1 "Direct link to device")

> `readonly` **device**: `Device`

Defined in: [modules/engine/src/api/textures/html-texture.ts:46](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L46)

Device used to create copied texture bindings.

***

### element[​](#element "Direct link to element")

> `readonly` **element**: `Element`

Defined in: [modules/engine/src/api/textures/html-texture.ts:50](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L50)

***

### generation[​](#generation "Direct link to generation")

> **generation**: `number` = `0`

Defined in: [modules/engine/src/api/textures/html-texture.ts:59](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L59)

Monotonic binding generation advanced when concrete draw bindings may need recreation.

#### Implementation of[​](#implementation-of "Direct link to Implementation of")

[`TextureBindingSource`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md).[`generation`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md#generation)

***

### id[​](#id "Direct link to id")

> `readonly` **id**: `string`

Defined in: [modules/engine/src/api/textures/html-texture.ts:48](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L48)

Stable resource identifier used in loading and debug messages.

#### Implementation of[​](#implementation-of-1 "Direct link to Implementation of")

[`TextureBindingSource`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md).[`id`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md#id)

***

### observeResize[​](#observeresize "Direct link to observeResize")

> `readonly` **observeResize**: `boolean`

Defined in: [modules/engine/src/api/textures/html-texture.ts:52](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L52)

***

### sourceHeight[​](#sourceheight "Direct link to sourceHeight")

> `readonly` **sourceHeight**: `number` | `undefined`

Defined in: [modules/engine/src/api/textures/html-texture.ts:53](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L53)

***

### sourceWidth[​](#sourcewidth "Direct link to sourceWidth")

> `readonly` **sourceWidth**: `number` | `undefined`

Defined in: [modules/engine/src/api/textures/html-texture.ts:54](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L54)

## Accessors[​](#accessors "Direct link to Accessors")

### \[toStringTag][​](#tostringtag "Direct link to \[toStringTag]")

#### Get Signature[​](#get-signature "Direct link to Get Signature")

> **get** **\[toStringTag]**(): `string`

Defined in: [modules/engine/src/api/textures/html-texture.ts:123](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L123)

Resource label used by debug output.

##### Returns[​](#returns-1 "Direct link to Returns")

`string`

***

### isReady[​](#isready "Direct link to isReady")

#### Get Signature[​](#get-signature-1 "Direct link to Get Signature")

> **get** **isReady**(): `boolean`

Defined in: [modules/engine/src/api/textures/html-texture.ts:113](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L113)

Whether this source can resolve its copied texture binding.

##### Returns[​](#returns-2 "Direct link to Returns")

`boolean`

Whether the source can resolve a concrete binding for the current draw.

#### Implementation of[​](#implementation-of-2 "Direct link to Implementation of")

[`TextureBindingSource`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md).[`isReady`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md#isready)

***

### texture[​](#texture "Direct link to texture")

#### Get Signature[​](#get-signature-2 "Direct link to Get Signature")

> **get** **texture**(): `Texture`

Defined in: [modules/engine/src/api/textures/html-texture.ts:108](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L108)

Current copied texture binding.

##### Returns[​](#returns-3 "Direct link to Returns")

`Texture`

***

### updateTimestamp[​](#updatetimestamp "Direct link to updateTimestamp")

#### Get Signature[​](#get-signature-3 "Direct link to Get Signature")

> **get** **updateTimestamp**(): `number`

Defined in: [modules/engine/src/api/textures/html-texture.ts:118](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L118)

Device timestamp of the most recent source content or binding identity update.

##### Returns[​](#returns-4 "Direct link to Returns")

`number`

Device timestamp of the most recent source content or binding identity update.

#### Implementation of[​](#implementation-of-3 "Direct link to Implementation of")

[`TextureBindingSource`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md).[`updateTimestamp`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md#updatetimestamp)

## Methods[​](#methods "Direct link to Methods")

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/textures/html-texture.ts:195](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L195)

#### Returns[​](#returns-5 "Direct link to Returns")

`void`

***

### requestUpdate()[​](#requestupdate "Direct link to requestUpdate()")

> **requestUpdate**(): `void`

Defined in: [modules/engine/src/api/textures/html-texture.ts:150](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L150)

#### Returns[​](#returns-6 "Direct link to Returns")

`void`

***

### resize()[​](#resize "Direct link to resize()")

> **resize**(`size`): `boolean`

Defined in: [modules/engine/src/api/textures/html-texture.ts:161](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L161)

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### size[​](#size "Direct link to size")

###### height[​](#height "Direct link to height")

`number`

###### width[​](#width "Direct link to width")

`number`

#### Returns[​](#returns-7 "Direct link to Returns")

`boolean`

***

### resolveTextureBinding()[​](#resolvetexturebinding "Direct link to resolveTextureBinding()")

> **resolveTextureBinding**(`bindingLayout`): `Texture` | `null`

Defined in: [modules/engine/src/api/textures/html-texture.ts:177](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L177)

Resolves this source for one reflected texture binding declaration.

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### bindingLayout[​](#bindinglayout "Direct link to bindingLayout")

[`TextureBindingLayout`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/TextureBindingLayout.md)

Reflected `texture` or `external-texture` shader slot.

#### Returns[​](#returns-8 "Direct link to Returns")

`Texture` | `null`

A concrete core binding, or `null` while the source is not ready.

#### Implementation of[​](#implementation-of-4 "Direct link to Implementation of")

[`TextureBindingSource`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md).[`resolveTextureBinding`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md#resolvetexturebinding)

***

### setSampler()[​](#setsampler "Direct link to setSampler()")

> **setSampler**(`sampler`): `void`

Defined in: [modules/engine/src/api/textures/html-texture.ts:189](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L189)

#### Parameters[​](#parameters-3 "Direct link to Parameters")

##### sampler[​](#sampler "Direct link to sampler")

`Sampler` | `SamplerProps`

#### Returns[​](#returns-9 "Direct link to Returns")

`void`

***

### toString()[​](#tostring "Direct link to toString()")

> **toString**(): `string`

Defined in: [modules/engine/src/api/textures/html-texture.ts:128](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L128)

Formats the current copied texture dimensions and readiness for debug output.

#### Returns[​](#returns-10 "Direct link to Returns")

`string`

***

### configureCanvas()[​](#configurecanvas "Direct link to configureCanvas()")

> `static` **configureCanvas**(`canvas`): `void`

Defined in: [modules/engine/src/api/textures/html-texture.ts:132](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L132)

#### Parameters[​](#parameters-4 "Direct link to Parameters")

##### canvas[​](#canvas-1 "Direct link to canvas")

`HTMLCanvasElement`

#### Returns[​](#returns-11 "Direct link to Returns")

`void`

***

### isSupported()[​](#issupported "Direct link to isSupported()")

> `static` **isSupported**(`device`, `canvas?`): `boolean`

Defined in: [modules/engine/src/api/textures/html-texture.ts:139](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L139)

#### Parameters[​](#parameters-5 "Direct link to Parameters")

##### device[​](#device-2 "Direct link to device")

`Device`

##### canvas?[​](#canvas-2 "Direct link to canvas?")

`HTMLCanvasElement` | `null`

#### Returns[​](#returns-12 "Direct link to Returns")

`boolean`
