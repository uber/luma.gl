# Type Alias: MakeInterleavedGeometryOptions

> **MakeInterleavedGeometryOptions** = `object`

Defined in: [modules/engine/src/api/geometry/geometry-utils.ts:68](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/geometry-utils.ts#L68)

Options for [makeInterleavedGeometry](https://luma.gl/next/docs/api-reference/generated/engine/api/functions/makeInterleavedGeometry.md).

## Properties[​](#properties "Direct link to Properties")

### attributes?[​](#attributes "Direct link to attributes?")

> `optional` **attributes?**: `string`\[]

Defined in: [modules/engine/src/api/geometry/geometry-utils.ts:73](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/geometry-utils.ts#L73)

Attribute names to pack. Defaults to all non-index geometry attributes.

***

### bufferName?[​](#buffername "Direct link to bufferName?")

> `optional` **bufferName?**: `string`

Defined in: [modules/engine/src/api/geometry/geometry-utils.ts:70](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/geometry-utils.ts#L70)

Name of the packed geometry buffer. Defaults to `geometry`.

***

### minAttributeAlignment?[​](#minattributealignment "Direct link to minAttributeAlignment?")

> `optional` **minAttributeAlignment?**: `number`

Defined in: [modules/engine/src/api/geometry/geometry-utils.ts:80](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/geometry/geometry-utils.ts#L80)

Minimum byte alignment for each packed attribute and for the final byte stride.

Defaults to 4 bytes, matching WebGPU and WebGL vertex-buffer alignment constraints.
