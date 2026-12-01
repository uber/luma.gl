# Type Alias: AnimationTrackProps

> **AnimationTrackProps** = `object`

Defined in: [modules/engine/src/api/animation/animation-track.ts:28](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L28)

Construction properties for a reusable keyframe track.

## Properties[​](#properties "Direct link to Properties")

### binding[​](#binding "Direct link to binding")

> **binding**: [`AnimationBinding`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/AnimationBinding.md)

Defined in: [modules/engine/src/api/animation/animation-track.ts:40](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L40)

Target property updated when the track is played.

***

### interpolation?[​](#interpolation "Direct link to interpolation?")

> `optional` **interpolation?**: [`AnimationInterpolation`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/AnimationInterpolation.md)

Defined in: [modules/engine/src/api/animation/animation-track.ts:36](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L36)

Interpolation between adjacent keyframes.

***

### name?[​](#name "Direct link to name?")

> `optional` **name?**: `string`

Defined in: [modules/engine/src/api/animation/animation-track.ts:30](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L30)

Application-visible track name.

***

### times[​](#times "Direct link to times")

> **times**: readonly `number`\[]

Defined in: [modules/engine/src/api/animation/animation-track.ts:32](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L32)

Keyframe times, in seconds.

***

### values[​](#values "Direct link to values")

> **values**: readonly readonly `number`\[]\[]

Defined in: [modules/engine/src/api/animation/animation-track.ts:34](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L34)

Keyframe values, including glTF-compatible cubic spline tangent triples.

***

### valueType?[​](#valuetype "Direct link to valueType?")

> `optional` **valueType?**: [`AnimationValueType`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/AnimationValueType.md)

Defined in: [modules/engine/src/api/animation/animation-track.ts:38](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L38)

Value interpretation used during interpolation and blending.
