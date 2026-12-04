# Type Alias: HTMLTextureProps

> **HTMLTextureProps** = `Pick`<`TextureProps`, `"format"` | `"id"` | `"sampler"` | `"usage"`> & `object`

Defined in: [modules/engine/src/api/textures/html-texture.ts:19](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/html-texture.ts#L19)

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### autoUpdate?[​](#autoupdate "Direct link to autoUpdate?")

> `optional` **autoUpdate?**: `boolean`

Request a repaint when the subtree mutates.

### canvas[​](#canvas "Direct link to canvas")

> **canvas**: `HTMLCanvasElement`

Canvas participating in the HTML-in-Canvas paint cycle.

### element[​](#element "Direct link to element")

> **element**: `ElementTextureSource`

DOM subtree copied into this GPU texture.

### height[​](#height "Direct link to height")

> **height**: `number`

Texture height in pixels.

### observeResize?[​](#observeresize "Direct link to observeResize?")

> `optional` **observeResize?**: `boolean`

Request a repaint when the subtree size changes.

### sourceHeight?[​](#sourceheight "Direct link to sourceHeight?")

> `optional` **sourceHeight?**: `number`

Source DOM box height in CSS pixels. Defaults to the element border box height.

### sourceWidth?[​](#sourcewidth "Direct link to sourceWidth?")

> `optional` **sourceWidth?**: `number`

Source DOM box width in CSS pixels. Defaults to the element border box width.

### width[​](#width "Direct link to width")

> **width**: `number`

Texture width in pixels.
