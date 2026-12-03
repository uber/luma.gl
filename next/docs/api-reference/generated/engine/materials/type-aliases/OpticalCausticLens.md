# Type Alias: OpticalCausticLens

> **OpticalCausticLens** = `object`

Defined in: [modules/engine/src/materials/optical-caustics.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L12)

A colored glass lens that projects a compact rasterized caustic onto nearby surfaces.

## Properties[​](#properties "Direct link to Properties")

### color[​](#color "Direct link to color")

> **color**: \[`number`, `number`, `number`]

Defined in: [modules/engine/src/materials/optical-caustics.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L18)

Linear RGB color of light entering the lens.

***

### intensity?[​](#intensity "Direct link to intensity?")

> `optional` **intensity?**: `number`

Defined in: [modules/engine/src/materials/optical-caustics.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L20)

Optional per-lens concentration multiplier.

***

### position[​](#position "Direct link to position")

> **position**: \[`number`, `number`, `number`]

Defined in: [modules/engine/src/materials/optical-caustics.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L14)

World-space center of the focusing glass surface.

***

### radius?[​](#radius "Direct link to radius?")

> `optional` **radius?**: `number`

Defined in: [modules/engine/src/materials/optical-caustics.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/optical-caustics.ts#L16)

Approximate world-space radius of the glass surface.
