# Function: getTextureTransformDeltaMatrix()

> **getTextureTransformDeltaMatrix**(`baseTransform`, `currentTransform`): `number`\[]

Defined in: [modules/engine/src/api/animation/texture-transform.ts:60](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/texture-transform.ts#L60)

Returns the matrix that takes UVs that already carry `baseTransform` to `currentTransform`. Texture transform animation does not use it, because luma.gl applies the whole transform to UVs that do not carry it.

## Parameters[​](#parameters "Direct link to Parameters")

### baseTransform[​](#basetransform "Direct link to baseTransform")

[`PBRTextureTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/PBRTextureTransform.md)

### currentTransform[​](#currenttransform "Direct link to currentTransform")

[`PBRTextureTransform`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/PBRTextureTransform.md)

## Returns[​](#returns "Direct link to Returns")

`number`\[]
