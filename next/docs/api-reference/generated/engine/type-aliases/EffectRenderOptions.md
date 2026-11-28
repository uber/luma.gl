# Type Alias: EffectRenderOptions

> **EffectRenderOptions** = `object`

Defined in: [modules/engine/src/passes/effect-renderer.ts:277](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L277)

Inputs and destination for a single effects frame.

## Properties[​](#properties "Direct link to Properties")

### bindings?[​](#bindings "Direct link to bindings?")

> `optional` **bindings?**: `Record`<`string`, `Binding` | [`TextureBindingSource`](https://luma.gl/next/docs/api-reference/generated/engine/interfaces/TextureBindingSource.md)>

Defined in: [modules/engine/src/passes/effect-renderer.ts:280](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L280)

***

### commandEncoder?[​](#commandencoder "Direct link to commandEncoder?")

> `optional` **commandEncoder?**: `CommandEncoder`

Defined in: [modules/engine/src/passes/effect-renderer.ts:285](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L285)

Defaults to the device encoder. The renderer records work without submitting it.

***

### resetHistory?[​](#resethistory "Direct link to resetHistory?")

> `optional` **resetHistory?**: `boolean`

Defined in: [modules/engine/src/passes/effect-renderer.ts:281](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L281)

***

### sourceTexture[​](#sourcetexture "Direct link to sourceTexture")

> **sourceTexture**: `Texture` | [`DynamicTexture`](https://luma.gl/next/docs/api-reference/generated/engine/classes/DynamicTexture.md)

Defined in: [modules/engine/src/passes/effect-renderer.ts:278](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L278)

***

### target?[​](#target "Direct link to target?")

> `optional` **target?**: `Framebuffer` | `null`

Defined in: [modules/engine/src/passes/effect-renderer.ts:283](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L283)

Omit to return the texture, pass null to present, or supply a borrowed framebuffer.

***

### uniforms?[​](#uniforms "Direct link to uniforms?")

> `optional` **uniforms?**: `Record`<`string`, `Record`<`string`, `unknown`>>

Defined in: [modules/engine/src/passes/effect-renderer.ts:279](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L279)
