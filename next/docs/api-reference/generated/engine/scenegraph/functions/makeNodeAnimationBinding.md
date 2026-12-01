# Function: makeNodeAnimationBinding()

> **makeNodeAnimationBinding**(`node`, `property`, `options?`): [`AnimationBinding`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/AnimationBinding.md)

Defined in: [modules/engine/src/scenegraph/node-animation-binding.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/node-animation-binding.ts#L14)

Bind a property once to a node reference; playback does not resolve asset IDs.

## Parameters[​](#parameters "Direct link to Parameters")

### node[​](#node "Direct link to node")

[`GroupNode`](https://luma.gl/next/docs/api-reference/generated/engine/scenegraph/classes/GroupNode.md)

### property[​](#property "Direct link to property")

[`NodeAnimationProperty`](https://luma.gl/next/docs/api-reference/generated/engine/scenegraph/type-aliases/NodeAnimationProperty.md)

### options?[​](#options "Direct link to options?")

#### id?[​](#id "Direct link to id?")

`string`

#### onVisibilityChange?[​](#onvisibilitychange "Direct link to onVisibilityChange?")

() => `void`

## Returns[​](#returns "Direct link to Returns")

[`AnimationBinding`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/AnimationBinding.md)
