# Function: makeGeometryWithTangents()

> **makeGeometryWithTangents**(`geometry`): [`Geometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Geometry.md)

Defined in: [modules/engine/src/api/geometry/geometry-utils.ts:17](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/geometry-utils.ts#L17)

Add a packed glTF TANGENT to CPU triangle geometry before interleaving or GPU upload. Authored tangents take precedence. Source attributes, indices and custom shader layouts are preserved.

## Parameters[​](#parameters "Direct link to Parameters")

### geometry[​](#geometry "Direct link to geometry")

[`Geometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Geometry.md)

## Returns[​](#returns "Direct link to Returns")

[`Geometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/Geometry.md)
