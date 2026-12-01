# Type Alias: EffectResource

> **EffectResource** = `object`

Defined in: [modules/engine/src/api/passes/fullscreen-effect-module.ts:8](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/fullscreen-effect-module.ts#L8)

## Properties[​](#properties "Direct link to Properties")

### aliasFor?[​](#aliasfor "Direct link to aliasFor?")

> `optional` **aliasFor?**: `string`

Defined in: [modules/engine/src/api/passes/fullscreen-effect-module.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/fullscreen-effect-module.ts#L16)

Reuse an earlier transient target with an identical size, format, and sampler.

***

### format?[​](#format "Direct link to format?")

> `optional` **format?**: `TextureFormat`

Defined in: [modules/engine/src/api/passes/fullscreen-effect-module.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/fullscreen-effect-module.ts#L12)

Render target format. Defaults to the color chain format.

***

### initialize?[​](#initialize "Direct link to initialize?")

> `optional` **initialize?**: `"original"` | { `clearColor`: \[`number`, `number`, `number`, `number`]; }

Defined in: [modules/engine/src/api/passes/fullscreen-effect-module.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/fullscreen-effect-module.ts#L22)

Initial value used after construction, resize, or an explicit history reset.

***

### lifetime?[​](#lifetime "Direct link to lifetime?")

> `optional` **lifetime?**: `"transient"` | `"history"`

Defined in: [modules/engine/src/api/passes/fullscreen-effect-module.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/fullscreen-effect-module.ts#L20)

Resource lifetime. History targets retain their last successfully rendered value.

***

### sampler?[​](#sampler "Direct link to sampler?")

> `optional` **sampler?**: `SamplerProps`

Defined in: [modules/engine/src/api/passes/fullscreen-effect-module.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/fullscreen-effect-module.ts#L14)

Optional sampling behavior when later passes read this target.

***

### scale?[​](#scale "Direct link to scale?")

> `optional` **scale?**: \[`number`, `number`]

Defined in: [modules/engine/src/api/passes/fullscreen-effect-module.ts:10](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/fullscreen-effect-module.ts#L10)

Width and height scale relative to the renderer output size.

***

### storage?[​](#storage "Direct link to storage?")

> `optional` **storage?**: `boolean`

Defined in: [modules/engine/src/api/passes/fullscreen-effect-module.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/passes/fullscreen-effect-module.ts#L18)

Allow WebGPU compute shaders to write this target as a storage texture.
