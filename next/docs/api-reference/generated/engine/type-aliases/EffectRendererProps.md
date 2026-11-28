# Type Alias: EffectRendererProps\<Options>

> **EffectRendererProps**<`Options`> = `object`

Defined in: [modules/engine/src/passes/effect-renderer.ts:264](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L264)

## Type Parameters[​](#type-parameters "Direct link to Type Parameters")

### Options[​](#options "Direct link to Options")

`Options` *extends* readonly `unknown`\[] = readonly `unknown`\[]

## Properties[​](#properties "Direct link to Properties")

### colorFormat?[​](#colorformat "Direct link to colorFormat?")

> `optional` **colorFormat?**: `TextureFormatColor`

Defined in: [modules/engine/src/passes/effect-renderer.ts:266](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L266)

***

### effects[​](#effects "Direct link to effects")

> **effects**: `EffectEntries`<`Options`>

Defined in: [modules/engine/src/passes/effect-renderer.ts:273](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L273)

Effects run in array order, with each color output feeding the next effect. Configure reusable effects inline by supplying their definition and options. Each configuration is checked against the options declared by its effect.

***

### flipY?[​](#flipy "Direct link to flipY?")

> `optional` **flipY?**: `boolean`

Defined in: [modules/engine/src/passes/effect-renderer.ts:267](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L267)

***

### shaderInputs?[​](#shaderinputs "Direct link to shaderInputs?")

> `optional` **shaderInputs?**: [`ShaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/classes/ShaderInputs.md)

Defined in: [modules/engine/src/passes/effect-renderer.ts:265](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L265)
