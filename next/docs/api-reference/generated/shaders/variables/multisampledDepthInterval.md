# Variable: multisampledDepthInterval

> `const` **multisampledDepthInterval**: `object`

Defined in: [modules/engine/depth-interval/depth-interval.ts:30](https://github.com/visgl/luma.gl/blob/master/modules/shaders/src/modules/engine/depth-interval/depth-interval.ts#L30)

WebGPU depth filter for an MSAA depth texture. Writes surviving samples into the returned coverage mask.

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### bindingLayout[​](#bindinglayout "Direct link to bindingLayout")

> **bindingLayout**: readonly `ShaderModuleBindingLayout`\[]

Fragment bindings shared by the single-sample and multisampled depth filters.

### name[​](#name "Direct link to name")

> **name**: `string` = `'multisampledDepthInterval'`

### source[​](#source "Direct link to source")

> **source**: `string`
