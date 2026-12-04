# Function: makeTextureTransformAnimationBinding()

> **makeTextureTransformAnimationBinding**(`materials`, `target`, `state?`, `id?`): [`AnimationBinding`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/AnimationBinding.md)

Defined in: [modules/engine/src/api/animation/property-animation-binding.ts:46](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/property-animation-binding.ts#L46)

Animates a texture transform. Each update writes the matrix of the whole current transform, the same matrix that the glTF material parser writes for a static transform.

## Parameters[​](#parameters "Direct link to Parameters")

### materials[​](#materials "Direct link to materials")

readonly [`Material`](https://luma.gl/next/docs/api-reference/generated/engine/materials/classes/Material.md)<`Partial`<`Record`<`string`, `Record`<`string`, `unknown`>>>, `MaterialBindings`>\[]

### target[​](#target "Direct link to target")

[`TextureTransformAnimationTarget`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/TextureTransformAnimationTarget.md)

### state?[​](#state "Direct link to state?")

[`MaterialTextureTransformState`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/MaterialTextureTransformState.md) = `...`

### id?[​](#id "Direct link to id?")

`string`

## Returns[​](#returns "Direct link to Returns")

[`AnimationBinding`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/AnimationBinding.md)
