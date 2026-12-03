# Type Alias: OpticalPointLightsProps

> **OpticalPointLightsProps** = `object`

Defined in: [modules/engine/src/materials/optical-point-lights.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-point-lights.ts#L24)

Runtime properties for a bounded set of local optical lights.

## Properties[​](#properties "Direct link to Properties")

### intensity?[​](#intensity "Direct link to intensity?")

> `optional` **intensity?**: `number`

Defined in: [modules/engine/src/materials/optical-point-lights.ts:28](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-point-lights.ts#L28)

Multiplier applied to the complete set of lights.

***

### lights?[​](#lights "Direct link to lights?")

> `optional` **lights?**: readonly [`OpticalPointLight`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/OpticalPointLight.md)\[]

Defined in: [modules/engine/src/materials/optical-point-lights.ts:26](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-point-lights.ts#L26)

Active local lights; additional lights beyond the fixed capacity are ignored.
