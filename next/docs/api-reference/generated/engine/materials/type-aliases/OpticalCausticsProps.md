# Type Alias: OpticalCausticsProps

> **OpticalCausticsProps** = `object`

Defined in: [modules/engine/src/materials/optical-caustics.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L24)

Runtime properties for a bounded collection of local focusing lenses.

## Properties[​](#properties "Direct link to Properties")

### focus?[​](#focus "Direct link to focus?")

> `optional` **focus?**: `number`

Defined in: [modules/engine/src/materials/optical-caustics.ts:30](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L30)

Concentration of the focused center and surrounding caustic ring.

***

### intensity?[​](#intensity "Direct link to intensity?")

> `optional` **intensity?**: `number`

Defined in: [modules/engine/src/materials/optical-caustics.ts:28](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L28)

Multiplier applied to the complete set of projected caustics.

***

### lenses?[​](#lenses "Direct link to lenses?")

> `optional` **lenses?**: readonly [`OpticalCausticLens`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/OpticalCausticLens.md)\[]

Defined in: [modules/engine/src/materials/optical-caustics.ts:26](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L26)

Active glass lenses; entries beyond the fixed capacity are ignored.
