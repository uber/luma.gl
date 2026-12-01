# Function: planScenegraphGPUAnimation()

> **planScenegraphGPUAnimation**(`timings`, `primitives`, `options?`, `device?`): `ScenegraphGPUAnimationPlan`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:83](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L83)

Bounds GPU atlases and their CPU staging arrays before any allocation.

## Parameters[​](#parameters "Direct link to Parameters")

### timings[​](#timings "Direct link to timings")

readonly `ScenegraphGPUAnimationClipTiming`\[]

### primitives[​](#primitives "Direct link to primitives")

readonly `ScenegraphGPUAnimationPrimitiveLayout`\[]

### options?[​](#options "Direct link to options?")

[`ScenegraphGPUAnimationOptions`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/ScenegraphGPUAnimationOptions.md) = `{}`

### device?[​](#device "Direct link to device?")

`ScenegraphGPUAnimationDevice`

## Returns[​](#returns "Direct link to Returns")

`ScenegraphGPUAnimationPlan`
