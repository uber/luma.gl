# Variable: depthInterval

> `const` **depthInterval**: `object`

Defined in: [modules/engine/depth-interval/depth-interval.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/shaders/src/modules/engine/depth-interval/depth-interval.ts#L14)

WebGPU depth filter for a single-sample depth texture. Returns the surviving coverage bit.

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### bindingLayout[​](#bindinglayout "Direct link to bindingLayout")

> **bindingLayout**: readonly `ShaderModuleBindingLayout`\[]

Fragment bindings shared by the single-sample and multisampled depth filters.

### name[​](#name "Direct link to name")

> **name**: `string` = `'depthInterval'`

### source[​](#source "Direct link to source")

> **source**: `string`
