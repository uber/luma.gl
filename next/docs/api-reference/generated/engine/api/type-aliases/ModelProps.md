# Type Alias: ModelProps

> **ModelProps** = `Omit`<[`GPUVectorModelProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelProps.md), `"geometry"`> & `object`

Defined in: [modules/engine/src/api/model/model.ts:21](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L21)

Properties for the high-level rendering model.

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### geometry?[​](#geometry "Direct link to geometry?")

> `optional` **geometry?**: [`GPUVectorGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUVectorGeometry.md) | [`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md) | `Geometry` | `null`

Geometry adapted into GPU attributes, buffer layouts, topology, and draw counts.

### material?[​](#material "Direct link to material?")

> `optional` **material?**: [`Material`](https://luma.gl/next/docs/api-reference/generated/engine/materials/classes/Material.md)

Material-owned group-3 bindings and uniforms.
