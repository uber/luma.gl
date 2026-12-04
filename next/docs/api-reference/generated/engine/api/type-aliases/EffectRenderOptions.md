# Type Alias: EffectRenderOptions

> **EffectRenderOptions** = `object`

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:287](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L287)

Inputs and destination for a single effects frame.

## Properties[​](#properties "Direct link to Properties")

### bindings?[​](#bindings "Direct link to bindings?")

> `optional` **bindings?**: `Record`<`string`, `Binding` | [`TextureBindingSource`](https://luma.gl/next/docs/api-reference/generated/engine/api/interfaces/TextureBindingSource.md)>

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:290](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L290)

***

### commandEncoder?[​](#commandencoder "Direct link to commandEncoder?")

> `optional` **commandEncoder?**: `CommandEncoder`

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:295](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L295)

Defaults to the device encoder. The renderer records work without submitting it.

***

### resetHistory?[​](#resethistory "Direct link to resetHistory?")

> `optional` **resetHistory?**: `boolean`

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:291](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L291)

***

### sourceTexture[​](#sourcetexture "Direct link to sourceTexture")

> **sourceTexture**: `Texture` | [`DynamicTexture`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/DynamicTexture.md)

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:288](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L288)

***

### target?[​](#target "Direct link to target?")

> `optional` **target?**: `Framebuffer` | `null`

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:293](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L293)

Omit to return the texture, pass null to present, or supply a borrowed framebuffer.

***

### uniforms?[​](#uniforms "Direct link to uniforms?")

> `optional` **uniforms?**: `Record`<`string`, `Record`<`string`, `unknown`>>

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:289](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L289)
