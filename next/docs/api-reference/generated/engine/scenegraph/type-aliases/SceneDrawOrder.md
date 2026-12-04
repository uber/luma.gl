# Type Alias: SceneDrawOrder

> **SceneDrawOrder** = `object`

Defined in: [modules/engine/src/scenegraph/scene-draw-order.ts:6](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/scene-draw-order.ts#L6)

Ordering properties of a prepared draw, independent of its source material or renderer.

## Properties[​](#properties "Direct link to Properties")

### alphaMode[​](#alphamode "Direct link to alphaMode")

> **alphaMode**: `"OPAQUE"` | `"MASK"` | `"BLEND"`

Defined in: [modules/engine/src/scenegraph/scene-draw-order.ts:8](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/scene-draw-order.ts#L8)

Masked geometry writes depth alongside opaque geometry.

***

### depth[​](#depth "Direct link to depth")

> **depth**: `number`

Defined in: [modules/engine/src/scenegraph/scene-draw-order.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/scene-draw-order.ts#L12)

Positive camera-space depth, used to sort blended draws farthest first.

***

### transmissive[​](#transmissive "Direct link to transmissive")

> **transmissive**: `boolean`

Defined in: [modules/engine/src/scenegraph/scene-draw-order.ts:10](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/scene-draw-order.ts#L10)

Whether this surface samples the captured scene color.
