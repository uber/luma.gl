# Type Alias: OpticalPointLight

> **OpticalPointLight** = `object`

Defined in: [modules/engine/src/materials/optical-point-lights.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-point-lights.ts#L12)

Local colored light emitted from a world-space position.

## Properties[​](#properties "Direct link to Properties")

### color[​](#color "Direct link to color")

> **color**: \[`number`, `number`, `number`]

Defined in: [modules/engine/src/materials/optical-point-lights.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-point-lights.ts#L16)

Linear RGB light color.

***

### intensity?[​](#intensity "Direct link to intensity?")

> `optional` **intensity?**: `number`

Defined in: [modules/engine/src/materials/optical-point-lights.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-point-lights.ts#L18)

Optional per-light intensity multiplier.

***

### position[​](#position "Direct link to position")

> **position**: \[`number`, `number`, `number`]

Defined in: [modules/engine/src/materials/optical-point-lights.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-point-lights.ts#L14)

Position in the same world-space coordinate system as the illuminated geometry.

***

### radius?[​](#radius "Direct link to radius?")

> `optional` **radius?**: `number`

Defined in: [modules/engine/src/materials/optical-point-lights.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-point-lights.ts#L20)

World-space distance at which illumination falls smoothly to zero.
