# Type Alias: ScenegraphGPUAnimationStats

> **ScenegraphGPUAnimationStats** = `object`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L20)

Runtime diagnostics for baked skeletal and morph playback.

## Properties[​](#properties "Direct link to Properties")

### clipCount[​](#clipcount "Direct link to clipCount")

> **clipCount**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L24)

***

### estimatedByteLength[​](#estimatedbytelength "Direct link to estimatedByteLength")

> **estimatedByteLength**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:27](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L27)

Conservative GPU atlas byte estimate; CPU staging requires the same amount again.

***

### fallbackReason?[​](#fallbackreason "Direct link to fallbackReason?")

> `optional` **fallbackReason?**: `ScenegraphGPUAnimationFallbackReason`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:29](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L29)

Present only when an explicitly requested GPU path retained CPU playback.

***

### frameCount[​](#framecount "Direct link to frameCount")

> **frameCount**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:23](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L23)

***

### mode[​](#mode "Direct link to mode")

> **mode**: `"cpu"` | `"gpu"`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:21](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L21)

***

### morphGroupCount[​](#morphgroupcount "Direct link to morphGroupCount")

> **morphGroupCount**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:25](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L25)

***

### sampleRate?[​](#samplerate "Direct link to sampleRate?")

> `optional` **sampleRate?**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L22)
