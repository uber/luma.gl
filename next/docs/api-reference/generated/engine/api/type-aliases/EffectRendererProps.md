# Type Alias: EffectRendererProps\<Options>

> **EffectRendererProps**<`Options`> = `object`

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:274](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L274)

## Type Parameters[​](#type-parameters "Direct link to Type Parameters")

### Options[​](#options "Direct link to Options")

`Options` *extends* readonly `unknown`\[] = readonly `unknown`\[]

## Properties[​](#properties "Direct link to Properties")

### colorFormat?[​](#colorformat "Direct link to colorFormat?")

> `optional` **colorFormat?**: `TextureFormatColor`

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:276](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L276)

***

### effects[​](#effects "Direct link to effects")

> **effects**: `EffectEntries`<`Options`>

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:283](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L283)

Effects run in array order, with each color output feeding the next effect. Configure reusable effects inline by supplying their definition and options. Each configuration is checked against the options declared by its effect.

***

### flipY?[​](#flipy "Direct link to flipY?")

> `optional` **flipY?**: `boolean`

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:277](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L277)

***

### shaderInputs?[​](#shaderinputs "Direct link to shaderInputs?")

> `optional` **shaderInputs?**: [`ShaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ShaderInputs.md)

Defined in: [modules/engine/src/api/passes/effect-renderer.ts:275](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/effect-renderer.ts#L275)
