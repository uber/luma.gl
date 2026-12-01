# Type Alias: ScenegraphGPUAnimationOptions

> **ScenegraphGPUAnimationOptions** = `object`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:8](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L8)

Optional one-time animation baking followed by GPU vertex-stage sampling.

## Properties[​](#properties "Direct link to Properties")

### enabled?[​](#enabled "Direct link to enabled?")

> `optional` **enabled?**: `boolean`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:10](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L10)

Enables GPU sampling without changing the established CPU-animation default.

***

### maxBytes?[​](#maxbytes "Direct link to maxBytes?")

> `optional` **maxBytes?**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L16)

Maximum estimated GPU atlas bytes across primitives. Defaults to 64 MiB.

***

### maxFrames?[​](#maxframes "Direct link to maxFrames?")

> `optional` **maxFrames?**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L14)

Maximum combined baked frames before gracefully retaining CPU animation. Defaults to 8192.

***

### sampleRate?[​](#samplerate "Direct link to sampleRate?")

> `optional` **sampleRate?**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation-layout.ts#L12)

Number of baked poses per second. Defaults to 30.
