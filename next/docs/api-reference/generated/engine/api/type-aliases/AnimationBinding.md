# Type Alias: AnimationBinding

> **AnimationBinding** = `object`

Defined in: [modules/engine/src/api/animation/animation-track.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L16)

Read/write connection between an animation track and an application property.

## Properties[​](#properties "Direct link to Properties")

### getValue?[​](#getvalue "Direct link to getValue?")

> `optional` **getValue?**: () => readonly `number`\[]

Defined in: [modules/engine/src/api/animation/animation-track.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L22)

Reads the unanimated property value when an action has less than full influence.

#### Returns[​](#returns "Direct link to Returns")

readonly `number`\[]

***

### id?[​](#id "Direct link to id?")

> `optional` **id?**: `string`

Defined in: [modules/engine/src/api/animation/animation-track.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L18)

Stable identity used to blend tracks that address the same property.

***

### poseTarget?[​](#posetarget "Direct link to poseTarget?")

> `optional` **poseTarget?**: `object`

Defined in: [modules/engine/src/api/animation/animation-track.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L20)

Resolved pose property that can be sampled into a GPU animation atlas.

#### node[​](#node "Direct link to node")

> **node**: [`GroupNode`](https://luma.gl/next/docs/api-reference/generated/engine/scenegraph/classes/GroupNode.md)

#### property[​](#property "Direct link to property")

> **property**: `NodePoseProperty`

***

### setValue[​](#setvalue "Direct link to setValue")

> **setValue**: (`value`) => `void`

Defined in: [modules/engine/src/api/animation/animation-track.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/animation-track.ts#L24)

Applies an interpolated or blended property value.

#### Parameters[​](#parameters "Direct link to Parameters")

##### value[​](#value "Direct link to value")

`number`\[]

#### Returns[​](#returns-1 "Direct link to Returns")

`void`
