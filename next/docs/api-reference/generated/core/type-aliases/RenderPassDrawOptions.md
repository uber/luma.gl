# Type Alias: RenderPassDrawOptions

> **RenderPassDrawOptions** = `object`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L22)

Draw arguments consumed by the active state on a [RenderPass](https://luma.gl/next/docs/api-reference/generated/core/classes/RenderPass.md).

## Properties[​](#properties "Direct link to Properties")

### baseVertex?[​](#basevertex "Direct link to baseVertex?")

> `optional` **baseVertex?**: `number`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:38](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L38)

Base vertex added to indexed draws.

***

### firstIndex?[​](#firstindex "Direct link to firstIndex?")

> `optional` **firstIndex?**: `number`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:34](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L34)

First index to draw from.

***

### firstInstance?[​](#firstinstance "Direct link to firstInstance?")

> `optional` **firstInstance?**: `number`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:36](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L36)

First instance to draw from.

***

### firstVertex?[​](#firstvertex "Direct link to firstVertex?")

> `optional` **firstVertex?**: `number`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:32](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L32)

First vertex to draw from.

***

### indexCount?[​](#indexcount "Direct link to indexCount?")

> `optional` **indexCount?**: `number`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:28](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L28)

Number of indices to draw.

***

### instanceCount?[​](#instancecount "Direct link to instanceCount?")

> `optional` **instanceCount?**: `number`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:30](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L30)

Number of instances to draw.

***

### isInstanced?[​](#isinstanced "Direct link to isInstanced?")

> `optional` **isInstanced?**: `boolean`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L24)

Use instanced rendering? WebGL compatibility only; WebGPU infers this from instanceCount.

***

### ~~parameters?~~[​](#parameters "Direct link to parameters")

> `optional` **parameters?**: [`RenderPipelineParameters`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/RenderPipelineParameters.md)

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:40](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L40)

#### Deprecated[​](#deprecated "Direct link to Deprecated")

WebGL-only compatibility override. Prefer fixed pipeline parameters.

***

### ~~topology?~~[​](#topology "Direct link to topology")

> `optional` **topology?**: [`PrimitiveTopology`](https://luma.gl/next/docs/api-reference/generated/core/type-aliases/PrimitiveTopology.md)

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:42](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L42)

#### Deprecated[​](#deprecated-1 "Direct link to Deprecated")

WebGL-only compatibility override. Prefer fixed pipeline topology.

***

### ~~transformFeedback?~~[​](#transformfeedback "Direct link to transformfeedback")

> `optional` **transformFeedback?**: [`TransformFeedback`](https://luma.gl/next/docs/api-reference/generated/core/classes/TransformFeedback.md)

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:44](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L44)

#### Deprecated[​](#deprecated-2 "Direct link to Deprecated")

WebGL-only compatibility state.

***

### ~~uniforms?~~[​](#uniforms "Direct link to uniforms")

> `optional` **uniforms?**: `Record`<`string`, `unknown`>

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:46](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L46)

#### Deprecated[​](#deprecated-3 "Direct link to Deprecated")

WebGL-only compatibility uniforms. Prefer buffer bindings.

***

### vertexCount?[​](#vertexcount "Direct link to vertexCount?")

> `optional` **vertexCount?**: `number`

Defined in: [modules/core/src/api/adapter/resources/render-pass.ts:26](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/resources/render-pass.ts#L26)

Number of vertices to draw.
