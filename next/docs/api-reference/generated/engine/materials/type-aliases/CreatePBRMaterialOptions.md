# Type Alias: CreatePBRMaterialOptions

> **CreatePBRMaterialOptions** = `object`

Defined in: [modules/engine/src/materials/pbr-material.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/pbr-material.ts#L18)

Options used to create a reusable physically based material.

## Properties[​](#properties "Direct link to Properties")

### bindings?[​](#bindings "Direct link to bindings?")

> `optional` **bindings?**: `Partial`<`PBRMaterialBindings`<`Texture`>> | [`PBRMaterialResources`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/PBRMaterialResources.md)

Defined in: [modules/engine/src/materials/pbr-material.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/pbr-material.ts#L24)

Material-scoped borrowed texture bindings; absent maps do not allocate fallback resources.

***

### factory?[​](#factory "Direct link to factory?")

> `optional` **factory?**: [`MaterialFactory`](https://luma.gl/next/docs/api-reference/generated/engine/materials/classes/MaterialFactory.md)<{ `pbrMaterial`: `PBRMaterialUniforms`; }, [`PBRMaterialResources`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/PBRMaterialResources.md)>

Defined in: [modules/engine/src/materials/pbr-material.ts:26](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/pbr-material.ts#L26)

Existing compatible factory reused across materials in the same scene.

***

### id?[​](#id "Direct link to id?")

> `optional` **id?**: `string`

Defined in: [modules/engine/src/materials/pbr-material.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/pbr-material.ts#L20)

Optional application-provided material identifier.

***

### uniforms?[​](#uniforms "Direct link to uniforms?")

> `optional` **uniforms?**: `PBRMaterialUniforms`

Defined in: [modules/engine/src/materials/pbr-material.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/pbr-material.ts#L22)

Canonical glTF-compatible physically based material uniforms.
