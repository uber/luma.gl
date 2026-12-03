# Class: BackgroundTextureModel

Defined in: [modules/engine/src/api/models/billboard-texture-model.ts:88](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/models/billboard-texture-model.ts#L88)

Model that renders a bitmap into the "background", i.e covering the screen

## Extends[​](#extends "Direct link to Extends")

* [`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md)

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new BackgroundTextureModel**(`device`, `props`): `BackgroundTextureModel`

Defined in: [modules/engine/src/api/models/billboard-texture-model.ts:92](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/models/billboard-texture-model.ts#L92)

#### Parameters[​](#parameters "Direct link to Parameters")

##### device[​](#device "Direct link to device")

`Device`

##### props[​](#props "Direct link to props")

[`BackgroundTextureModelProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/BackgroundTextureModelProps.md)

#### Returns[​](#returns "Direct link to Returns")

`BackgroundTextureModel`

#### Overrides[​](#overrides "Direct link to Overrides")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`constructor`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#constructor)

## Properties[​](#properties "Direct link to Properties")

### \_attributeInfos[​](#_attributeinfos "Direct link to _attributeInfos")

> **\_attributeInfos**: `Record`<`string`, `AttributeInfo`> = `{}`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:362](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L362)

#### Inherited from[​](#inherited-from "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_attributeInfos`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_attributeinfos)

***

### \_gpuGeometry[​](#_gpugeometry "Direct link to _gpuGeometry")

> **\_gpuGeometry**: [`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md) | `null`

Defined in: [modules/engine/src/api/model/model.ts:36](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L36)

#### Inherited from[​](#inherited-from-1 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_gpuGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_gpugeometry)

***

### \_lastDrawTimestamp[​](#_lastdrawtimestamp "Direct link to _lastDrawTimestamp")

> **\_lastDrawTimestamp**: `number` = `-1`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:389](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L389)

"Time" of last draw. Monotonically increasing timestamp

#### Inherited from[​](#inherited-from-2 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_lastDrawTimestamp`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_lastdrawtimestamp)

***

### \_lastLogTime[​](#_lastlogtime "Direct link to _lastLogTime")

> **\_lastLogTime**: `number` = `0`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1746](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1746)

Throttle draw call logging

#### Inherited from[​](#inherited-from-3 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_lastLogTime`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_lastlogtime)

***

### \_logOpen[​](#_logopen "Direct link to _logOpen")

> **\_logOpen**: `boolean` = `false`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1747](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1747)

#### Inherited from[​](#inherited-from-4 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_logOpen`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_logopen)

***

### \_pipelineNeedsUpdate[​](#_pipelineneedsupdate "Direct link to _pipelineNeedsUpdate")

> **\_pipelineNeedsUpdate**: `string` | `false` = `'newly created'`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:382](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L382)

#### Inherited from[​](#inherited-from-5 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_pipelineNeedsUpdate`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_pipelineneedsupdate)

***

### \_uniformStore[​](#_uniformstore "Direct link to _uniformStore")

> **\_uniformStore**: `UniformStore`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:360](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L360)

#### Inherited from[​](#inherited-from-6 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_uniformStore`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_uniformstore)

***

### backgroundTexture[​](#backgroundtexture "Direct link to backgroundTexture")

> **backgroundTexture**: `Texture`

Defined in: [modules/engine/src/api/models/billboard-texture-model.ts:89](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/models/billboard-texture-model.ts#L89)

***

### bindings[​](#bindings "Direct link to bindings")

> **bindings**: `Record`<`string`, `ModelBinding`> = `{}`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:341](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L341)

Bindings (textures, samplers, uniform buffers)

#### Inherited from[​](#inherited-from-7 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`bindings`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#bindings)

***

### bufferAttributes[​](#bufferattributes "Direct link to bufferAttributes")

> **bufferAttributes**: `Record`<`string`, `Buffer`> = `{}`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:337](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L337)

Buffer-valued attributes

#### Inherited from[​](#inherited-from-8 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`bufferAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#bufferattributes)

***

### bufferLayout[​](#bufferlayout "Direct link to bufferLayout")

> **bufferLayout**: `BufferLayout`\[]

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:317](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L317)

Buffer layout

#### Inherited from[​](#inherited-from-9 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`bufferLayout`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#bufferlayout)

***

### constantAttributes[​](#constantattributes "Direct link to constantAttributes")

> **constantAttributes**: `Record`<`string`, `TypedArray`> = `{}`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:339](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L339)

Constant-valued attributes

#### Inherited from[​](#inherited-from-10 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`constantAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#constantattributes)

***

### device[​](#device-1 "Direct link to device")

> `readonly` **device**: `Device`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:290](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L290)

Device that created this model

#### Inherited from[​](#inherited-from-11 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`device`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#device)

***

### firstIndex[​](#firstindex "Direct link to firstIndex")

> **firstIndex**: `number`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:332](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L332)

First index element for WebGPU indexed draws.

#### Inherited from[​](#inherited-from-12 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`firstIndex`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#firstindex)

***

### firstVertex[​](#firstvertex "Direct link to firstVertex")

> **firstVertex**: `number`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:330](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L330)

First vertex byte offset for WebGL indexed draws or first vertex for non-indexed draws.

#### Inherited from[​](#inherited-from-13 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`firstVertex`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#firstvertex)

***

### flipY[​](#flipy "Direct link to flipY")

> **flipY**: `boolean` = `false`

Defined in: [modules/engine/src/api/models/billboard-texture-model.ts:90](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/models/billboard-texture-model.ts#L90)

***

### fs[​](#fs "Direct link to fs")

> `readonly` **fs**: `string`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:301](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L301)

GLSL fragment shader source

#### Inherited from[​](#inherited-from-14 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`fs`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#fs)

***

### id[​](#id "Direct link to id")

> `readonly` **id**: `string`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:292](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L292)

Application provided identifier

#### Inherited from[​](#inherited-from-15 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`id`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#id)

***

### indexBuffer[​](#indexbuffer "Direct link to indexBuffer")

> **indexBuffer**: `Buffer` | `null` = `null`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:335](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L335)

Index buffer

#### Inherited from[​](#inherited-from-16 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`indexBuffer`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#indexbuffer)

***

### indexCount[​](#indexcount "Direct link to indexCount")

> **indexCount**: `number` | `undefined`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:328](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L328)

Indexed draw count override. Undefined uses vertexCount, then the full bound index buffer.

#### Inherited from[​](#inherited-from-17 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`indexCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#indexcount)

***

### instanceCount[​](#instancecount "Direct link to instanceCount")

> **instanceCount**: `number` = `0`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:324](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L324)

instance count. `undefined` means not instanced

#### Inherited from[​](#inherited-from-18 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`instanceCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#instancecount)

***

### isInstanced[​](#isinstanced "Direct link to isInstanced")

> **isInstanced**: `boolean` | `undefined` = `undefined`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:322](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L322)

Use instanced rendering

#### Inherited from[​](#inherited-from-19 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`isInstanced`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#isinstanced)

***

### material[​](#material "Direct link to material")

> **material**: [`Material`](https://luma.gl/next/docs/api-reference/generated/engine/materials/classes/Material.md)<`Partial`<`Record`<`string`, `Record`<`string`, `unknown`>>>, `MaterialBindings`> | `null`

Defined in: [modules/engine/src/api/model/model.ts:35](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L35)

#### Inherited from[​](#inherited-from-20 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`material`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#material)

***

### parameters[​](#parameters-1 "Direct link to parameters")

> **parameters**: `RenderPipelineParameters`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:312](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L312)

The render pipeline GPU parameters, depth testing etc

#### Inherited from[​](#inherited-from-21 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`parameters`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#parameters)

***

### pipeline[​](#pipeline "Direct link to pipeline")

> **pipeline**: `RenderPipeline`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:354](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L354)

The underlying GPU "program".

#### Note[​](#note "Direct link to Note")

May be recreated if parameters change

#### Inherited from[​](#inherited-from-22 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`pipeline`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#pipeline)

***

### pipelineFactory[​](#pipelinefactory "Direct link to pipelineFactory")

> `readonly` **pipelineFactory**: `PipelineFactory`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:303](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L303)

Factory used to create render pipelines

#### Inherited from[​](#inherited-from-23 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`pipelineFactory`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#pipelinefactory)

***

### shaderFactory[​](#shaderfactory "Direct link to shaderFactory")

> `readonly` **shaderFactory**: `ShaderFactory`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:305](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L305)

Factory used to create shaders

#### Inherited from[​](#inherited-from-24 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`shaderFactory`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#shaderfactory)

***

### shaderInputs[​](#shaderinputs "Direct link to shaderInputs")

> **shaderInputs**: [`ShaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ShaderInputs.md)

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:358](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L358)

ShaderInputs instance

#### Inherited from[​](#inherited-from-25 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`shaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#shaderinputs)

***

### source[​](#source "Direct link to source")

> `readonly` **source**: `string`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:295](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L295)

WGSL shader source when using unified shader

#### Inherited from[​](#inherited-from-26 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`source`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#source)

***

### topology[​](#topology "Direct link to topology")

> **topology**: `PrimitiveTopology`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:315](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L315)

The primitive topology

#### Inherited from[​](#inherited-from-27 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`topology`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#topology)

***

### transformFeedback[​](#transformfeedback "Direct link to transformFeedback")

> **transformFeedback**: `TransformFeedback` | `null` = `null`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:351](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L351)

TransformFeedback, WebGL 2 only.

#### Inherited from[​](#inherited-from-28 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`transformFeedback`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#transformfeedback)

***

### userData[​](#userdata "Direct link to userData")

> **userData**: `object` = `{}`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:307](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L307)

User-supplied per-model data

#### Index Signature[​](#index-signature "Direct link to Index Signature")

\[`key`: `string`]: `unknown`

#### Inherited from[​](#inherited-from-29 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`userData`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#userdata)

***

### vertexArray[​](#vertexarray "Direct link to vertexArray")

> **vertexArray**: `VertexArray`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:348](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L348)

VertexArray

#### Note[​](#note-1 "Direct link to Note")

not implemented: if bufferLayout is updated, vertex array has to be rebuilt!

#### Todo[​](#todo "Direct link to Todo")

* allow application to define multiple vertex arrays?

#### Inherited from[​](#inherited-from-30 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`vertexArray`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#vertexarray)

***

### vertexCount[​](#vertexcount "Direct link to vertexCount")

> **vertexCount**: `number`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:326](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L326)

Vertex count

#### Inherited from[​](#inherited-from-31 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`vertexCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#vertexcount)

***

### vs[​](#vs "Direct link to vs")

> `readonly` **vs**: `string`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:298](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L298)

GLSL vertex shader source

#### Inherited from[​](#inherited-from-32 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`vs`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#vs)

***

### defaultProps[​](#defaultprops "Direct link to defaultProps")

> `static` **defaultProps**: `Required`<[`GPUVectorModelProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelProps.md)> & `object`

Defined in: [modules/engine/src/api/model/model.ts:30](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L30)

#### Type Declaration[​](#type-declaration "Direct link to Type Declaration")

##### material[​](#material-1 "Direct link to material")

> **material**: [`Material`](https://luma.gl/next/docs/api-reference/generated/engine/materials/classes/Material.md)

#### Inherited from[​](#inherited-from-33 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`defaultProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#defaultprops)

## Accessors[​](#accessors "Direct link to Accessors")

### \[toStringTag][​](#tostringtag "Direct link to \[toStringTag]")

#### Get Signature[​](#get-signature "Direct link to Get Signature")

> **get** **\[toStringTag]**(): `string`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:393](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L393)

##### Returns[​](#returns-1 "Direct link to Returns")

`string`

#### Inherited from[​](#inherited-from-34 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`[toStringTag]`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#tostringtag)

***

### sourceGeometry[​](#sourcegeometry "Direct link to sourceGeometry")

#### Get Signature[​](#get-signature-1 "Direct link to Get Signature")

> **get** **sourceGeometry**(): `Geometry` | [`GPUVectorGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUVectorGeometry.md) | [`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md) | `null` | `undefined`

Defined in: [modules/engine/src/api/model/model.ts:41](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L41)

Borrowed source geometry, retained for scene adapters such as physics cooking.

##### Returns[​](#returns-2 "Direct link to Returns")

`Geometry` | [`GPUVectorGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUVectorGeometry.md) | [`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md) | `null` | `undefined`

#### Inherited from[​](#inherited-from-35 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`sourceGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#sourcegeometry)

## Methods[​](#methods "Direct link to Methods")

### \_areBindingsLoading()[​](#_arebindingsloading "Direct link to _areBindingsLoading()")

> **\_areBindingsLoading**(): `string` | `false`

Defined in: [modules/engine/src/api/model/model.ts:138](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L138)

Check that bindings are loaded. Returns id of first binding that is still loading.

#### Returns[​](#returns-3 "Direct link to Returns")

`string` | `false`

#### Inherited from[​](#inherited-from-36 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_areBindingsLoading`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_arebindingsloading)

***

### \_getAttributeDebugTable()[​](#_getattributedebugtable "Direct link to _getAttributeDebugTable()")

> **\_getAttributeDebugTable**(): `Record`<`string`, `Record`<`string`, `unknown`>>

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1798](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1798)

#### Returns[​](#returns-4 "Direct link to Returns")

`Record`<`string`, `Record`<`string`, `unknown`>>

#### Inherited from[​](#inherited-from-37 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_getAttributeDebugTable`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_getattributedebugtable)

***

### \_getBindGroupCacheKeys()[​](#_getbindgroupcachekeys "Direct link to _getBindGroupCacheKeys()")

> **\_getBindGroupCacheKeys**(): `Partial`<`Record`<`number`, `object`>>

Defined in: [modules/engine/src/api/model/model.ts:161](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L161)

#### Returns[​](#returns-5 "Direct link to Returns")

`Partial`<`Record`<`number`, `object`>>

#### Inherited from[​](#inherited-from-38 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_getBindGroupCacheKeys`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_getbindgroupcachekeys)

***

### \_getBindGroups()[​](#_getbindgroups "Direct link to _getBindGroups()")

> **\_getBindGroups**(`shaderLayout?`, `bindings?`): `BindingsByGroup`

Defined in: [modules/engine/src/api/model/model.ts:147](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L147)

Groups resolved resource bindings for the current shader layout.

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### shaderLayout?[​](#shaderlayout "Direct link to shaderLayout?")

`AnyShaderLayout` = `...`

Reflected bindings used to group logical binding names.

##### bindings?[​](#bindings-1 "Direct link to bindings?")

`Record`<`string`, `Binding`> = `...`

GPUVectorModel bindings already resolved for this draw preparation.

#### Returns[​](#returns-6 "Direct link to Returns")

`BindingsByGroup`

#### Inherited from[​](#inherited-from-39 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_getBindGroups`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_getbindgroups)

***

### \_getBindings()[​](#_getbindings "Direct link to _getBindings()")

> **\_getBindings**(`shaderLayout?`): `Record`<`string`, `Binding`>

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1553](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1553)

Resolves ready model bindings for the current shader layout.

#### Parameters[​](#parameters-3 "Direct link to Parameters")

##### shaderLayout?[​](#shaderlayout-1 "Direct link to shaderLayout?")

`AnyShaderLayout` = `...`

Reflected bindings used to select copied or external texture resolution.

#### Returns[​](#returns-7 "Direct link to Returns")

`Record`<`string`, `Binding`>

#### Inherited from[​](#inherited-from-40 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_getBindings`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_getbindings)

***

### \_getBindingsUpdateTimestamp()[​](#_getbindingsupdatetimestamp "Direct link to _getBindingsUpdateTimestamp()")

> **\_getBindingsUpdateTimestamp**(): `number`

Defined in: [modules/engine/src/api/model/model.ts:166](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L166)

Get the timestamp of the latest updated bound GPU memory resource (buffer/texture).

#### Returns[​](#returns-8 "Direct link to Returns")

`number`

#### Inherited from[​](#inherited-from-41 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_getBindingsUpdateTimestamp`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_getbindingsupdatetimestamp)

***

### \_getBufferOrConstantValues()[​](#_getbufferorconstantvalues "Direct link to _getBufferOrConstantValues()")

> **\_getBufferOrConstantValues**(`attribute`, `dataType`): `string`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1826](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1826)

#### Parameters[​](#parameters-4 "Direct link to Parameters")

##### attribute[​](#attribute "Direct link to attribute")

`TypedArray` | `Buffer`

##### dataType[​](#datatype "Direct link to dataType")

`any`

#### Returns[​](#returns-9 "Direct link to Returns")

`string`

#### Inherited from[​](#inherited-from-42 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_getBufferOrConstantValues`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_getbufferorconstantvalues)

***

### \_logDrawCallEnd()[​](#_logdrawcallend "Direct link to _logDrawCallEnd()")

> **\_logDrawCallEnd**(): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1762](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1762)

#### Returns[​](#returns-10 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-43 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_logDrawCallEnd`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_logdrawcallend)

***

### \_logDrawCallStart()[​](#_logdrawcallstart "Direct link to _logDrawCallStart()")

> **\_logDrawCallStart**(): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1749](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1749)

#### Returns[​](#returns-11 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-44 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_logDrawCallStart`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_logdrawcallstart)

***

### \_logFramebuffer()[​](#_logframebuffer "Direct link to _logFramebuffer()")

> **\_logFramebuffer**(`renderPass`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1783](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1783)

#### Parameters[​](#parameters-5 "Direct link to Parameters")

##### renderPass[​](#renderpass "Direct link to renderPass")

`RenderPass`

#### Returns[​](#returns-12 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-45 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_logFramebuffer`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_logframebuffer)

***

### \_setPipelineNeedsUpdate()[​](#_setpipelineneedsupdate "Direct link to _setPipelineNeedsUpdate()")

> **\_setPipelineNeedsUpdate**(`reason`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1624](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1624)

Mark pipeline as needing update

#### Parameters[​](#parameters-6 "Direct link to Parameters")

##### reason[​](#reason "Direct link to reason")

`string`

#### Returns[​](#returns-13 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-46 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_setPipelineNeedsUpdate`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_setpipelineneedsupdate)

***

### \_updatePipeline()[​](#_updatepipeline "Direct link to _updatePipeline()")

> **\_updatePipeline**(): `RenderPipeline`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1631](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1631)

Update pipeline if needed

#### Returns[​](#returns-14 "Direct link to Returns")

`RenderPipeline`

#### Inherited from[​](#inherited-from-47 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_updatePipeline`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_updatepipeline)

***

### \_updatePipelineAsync()[​](#_updatepipelineasync "Direct link to _updatePipelineAsync()")

> **\_updatePipelineAsync**(): `Promise`<`RenderPipeline`>

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1647](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1647)

Creates or replaces the render pipeline through the backend's asynchronous compilation path.

#### Returns[​](#returns-15 "Direct link to Returns")

`Promise`<`RenderPipeline`>

#### Inherited from[​](#inherited-from-48 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`_updatePipelineAsync`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#_updatepipelineasync)

***

### \[dispose]\()[​](#dispose "Direct link to \[dispose]()")

> **\[dispose]**(): `void`

Defined in: [modules/engine/src/api/model/model.ts:84](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L84)

Releases the model when leaving a using scope.

#### Returns[​](#returns-16 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-49 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`[dispose]`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#dispose)

***

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/model/model.ts:88](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L88)

#### Returns[​](#returns-17 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-50 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`destroy`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#destroy)

***

### draw()[​](#draw "Direct link to draw()")

> **draw**(`renderPass`, `options?`): `boolean`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:686](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L686)

Issue one draw call.

#### Parameters[​](#parameters-7 "Direct link to Parameters")

##### renderPass[​](#renderpass-1 "Direct link to renderPass")

`RenderPass`

render pass to draw into

##### options?[​](#options "Direct link to options?")

[`ModelDrawOptions`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/ModelDrawOptions.md)

Optional dynamic parameters restored after drawing, including on errors.

#### Returns[​](#returns-18 "Direct link to Returns")

`boolean`

`true` if the draw call was executed, `false` if resources were not ready.

#### Inherited from[​](#inherited-from-51 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`draw`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#draw)

***

### drawBatches()[​](#drawbatches "Direct link to drawBatches()")

> **drawBatches**<`Inputs`>(`renderPass`, `__namedParameters`): `boolean`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1111](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1111)

Draws each aligned physical chunk without taking ownership of input vectors. Each batch uses a separate aligned slot for managed shader-input uniforms set by `onBatch`. Slots are reused on each call: submit previous draws before changing their values or growing the allocation. Explicit buffers remain caller-managed. Vector lengths and physical chunk boundaries must match.

#### Type Parameters[​](#type-parameters "Direct link to Type Parameters")

##### Inputs[​](#inputs "Direct link to Inputs")

`Inputs` *extends* [`GPUVectorModelInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelInputs.md) = [`GPUVectorModelInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelInputs.md)

#### Parameters[​](#parameters-8 "Direct link to Parameters")

##### renderPass[​](#renderpass-2 "Direct link to renderPass")

`RenderPass`

##### \_\_namedParameters[​](#__namedparameters "Direct link to __namedParameters")

[`GPUVectorModelDrawBatchesOptions`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelDrawBatchesOptions.md)<`Inputs`>

#### Returns[​](#returns-19 "Direct link to Returns")

`boolean`

#### Inherited from[​](#inherited-from-52 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`drawBatches`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#drawbatches)

***

### drawIndirect()[​](#drawindirect "Direct link to drawIndirect()")

> **drawIndirect**(`renderPass`, `buffer`, `byteOffset?`): `boolean`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:715](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L715)

Draws one caller-owned WebGPU indirect record in the open pass. The active index buffer selects the indexed (20-byte) or non-indexed (16-byte) layout. The record supplies all counts and offsets for this call. Subsequent direct draws use the model's own counts.

#### Parameters[​](#parameters-9 "Direct link to Parameters")

##### renderPass[​](#renderpass-3 "Direct link to renderPass")

`RenderPass`

##### buffer[​](#buffer "Direct link to buffer")

`Buffer`

##### byteOffset?[​](#byteoffset "Direct link to byteOffset?")

`number` = `0`

Four-byte-aligned start of the record in a buffer with INDIRECT usage.

#### Returns[​](#returns-20 "Direct link to Returns")

`boolean`

Whether the draw completed using the same readiness rules as draw().

#### Inherited from[​](#inherited-from-53 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`drawIndirect`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#drawindirect)

***

### getBindingDebugTable()[​](#getbindingdebugtable "Direct link to getBindingDebugTable()")

> **getBindingDebugTable**(): readonly `ShaderBindingDebugRow`\[]

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:662](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L662)

Returns WGSL binding debug rows for the assembled shader. Returns an empty array for GLSL models.

#### Returns[​](#returns-21 "Direct link to Returns")

readonly `ShaderBindingDebugRow`\[]

#### Inherited from[​](#inherited-from-54 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`getBindingDebugTable`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#getbindingdebugtable)

***

### needsRedraw()[​](#needsredraw "Direct link to needsRedraw()")

> **needsRedraw**(): `string` | `false`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:646](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L646)

Query redraw status. Clears the status.

#### Returns[​](#returns-22 "Direct link to Returns")

`string` | `false`

#### Inherited from[​](#inherited-from-55 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`needsRedraw`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#needsredraw)

***

### predraw()[​](#predraw "Direct link to predraw()")

> **predraw**(`commandEncoder`): `void`

Defined in: [modules/engine/src/api/models/billboard-texture-model.ts:151](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/models/billboard-texture-model.ts#L151)

Updates uniforms and pipeline state before opening a render pass.

#### Parameters[​](#parameters-10 "Direct link to Parameters")

##### commandEncoder[​](#commandencoder "Direct link to commandEncoder")

`CommandEncoder`

Encoder that should own any GPU uploads emitted during draw preparation.

#### Returns[​](#returns-23 "Direct link to Returns")

`void`

#### Overrides[​](#overrides-1 "Direct link to Overrides")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`predraw`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#predraw)

***

### setAttributes()[​](#setattributes "Direct link to setAttributes()")

> **setAttributes**(`buffers`, `options?`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1434](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1434)

Sets attributes (buffers)

#### Parameters[​](#parameters-11 "Direct link to Parameters")

##### buffers[​](#buffers "Direct link to buffers")

`Record`<`string`, `ModelBuffer`>

##### options?[​](#options-1 "Direct link to options?")

###### byteOffsets?[​](#byteoffsets "Direct link to byteOffsets?")

`Record`<`string`, `number`>

Optional byte offsets, keyed by buffer name, where each buffer's vertex data starts. Buffers without an entry are bound at offset 0.

###### disableWarnings?[​](#disablewarnings "Direct link to disableWarnings?")

`boolean`

#### Returns[​](#returns-24 "Direct link to Returns")

`void`

#### Note[​](#note-2 "Direct link to Note")

Overrides any attributes previously set with the same name

#### Inherited from[​](#inherited-from-56 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setattributes)

***

### setAttributeVectors()[​](#setattributevectors "Direct link to setAttributeVectors()")

> **setAttributeVectors**(`vectors`, `bufferLayouts?`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:905](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L905)

Replaces supplemental vectors; instanced models default these inputs to instance step mode.

#### Parameters[​](#parameters-12 "Direct link to Parameters")

##### vectors[​](#vectors "Direct link to vectors")

[`GPUVectorModelAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelAttributes.md)

##### bufferLayouts?[​](#bufferlayouts "Direct link to bufferLayouts?")

`BufferLayout`\[]

#### Returns[​](#returns-25 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-57 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setAttributeVectors`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setattributevectors)

***

### setBindings()[​](#setbindings "Direct link to setBindings()")

> **setBindings**(`bindings`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1393](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1393)

Sets bindings (textures, samplers, uniform buffers)

#### Parameters[​](#parameters-13 "Direct link to Parameters")

##### bindings[​](#bindings-2 "Direct link to bindings")

`Record`<`string`, `ModelBinding`>

#### Returns[​](#returns-26 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-58 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setBindings`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setbindings)

***

### setBufferLayout()[​](#setbufferlayout "Direct link to setBufferLayout()")

> **setBufferLayout**(`bufferLayout`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1239](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1239)

Updates the buffer layout.

#### Parameters[​](#parameters-14 "Direct link to Parameters")

##### bufferLayout[​](#bufferlayout-1 "Direct link to bufferLayout")

`BufferLayout`\[]

#### Returns[​](#returns-27 "Direct link to Returns")

`void`

#### Note[​](#note-3 "Direct link to Note")

Triggers a pipeline rebuild / pipeline cache fetch

#### Inherited from[​](#inherited-from-59 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setBufferLayout`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setbufferlayout)

***

### setConstantAttributes()[​](#setconstantattributes "Direct link to setConstantAttributes()")

> **setConstantAttributes**(`attributes`, `options?`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1520](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1520)

Sets constant attributes

#### Parameters[​](#parameters-15 "Direct link to Parameters")

##### attributes[​](#attributes "Direct link to attributes")

`Record`<`string`, `TypedArray`>

##### options?[​](#options-2 "Direct link to options?")

###### disableWarnings?[​](#disablewarnings-1 "Direct link to disableWarnings?")

`boolean`

#### Returns[​](#returns-28 "Direct link to Returns")

`void`

#### Note[​](#note-4 "Direct link to Note")

Overrides any attributes previously set with the same name Constant attributes are only supported in WebGL, not in WebGPU Any attribute that is disabled in the current vertex array object is read from the context's global constant value for that attribute location.

#### Inherited from[​](#inherited-from-60 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setConstantAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setconstantattributes)

***

### setDrawOffsets()[​](#setdrawoffsets "Direct link to setDrawOffsets()")

> **setDrawOffsets**(`__namedParameters`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1350](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1350)

Updates the first indexed/non-indexed draw offsets.

#### Parameters[​](#parameters-16 "Direct link to Parameters")

##### \_\_namedParameters[​](#__namedparameters-1 "Direct link to __namedParameters")

###### firstIndex[​](#firstindex-1 "Direct link to firstIndex")

`number`

###### firstVertex[​](#firstvertex-1 "Direct link to firstVertex")

`number`

#### Returns[​](#returns-29 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-61 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setDrawOffsets`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setdrawoffsets)

***

### setGeometry()[​](#setgeometry "Direct link to setGeometry()")

> **setGeometry**(`geometry`): `void`

Defined in: [modules/engine/src/api/model/model.ts:96](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L96)

Adapts CPU and legacy buffer geometry into the GPU vector geometry API.

#### Parameters[​](#parameters-17 "Direct link to Parameters")

##### geometry[​](#geometry "Direct link to geometry")

`Geometry` | [`GPUVectorGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUVectorGeometry.md) | [`GPUGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUGeometry.md) | `null`

#### Returns[​](#returns-30 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-62 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setGeometry`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setgeometry)

***

### setGeometryVectors()[​](#setgeometryvectors "Direct link to setGeometryVectors()")

> **setGeometryVectors**(`vectors`, `bufferLayouts?`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:872](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L872)

Replaces per-vertex mesh vectors while preserving supplemental attributes.

#### Parameters[​](#parameters-18 "Direct link to Parameters")

##### vectors[​](#vectors-1 "Direct link to vectors")

[`GPUVectorModelAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelAttributes.md)

##### bufferLayouts?[​](#bufferlayouts-1 "Direct link to bufferLayouts?")

`BufferLayout`\[]

#### Returns[​](#returns-31 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-63 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setGeometryVectors`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setgeometryvectors)

***

### setGPUAttributes()[​](#setgpuattributes "Direct link to setGPUAttributes()")

> **setGPUAttributes**(`vectors`, `bufferLayouts`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:958](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L958)

Binds typed columns using caller-resolved layouts, including packed groups.

#### Parameters[​](#parameters-19 "Direct link to Parameters")

##### vectors[​](#vectors-2 "Direct link to vectors")

[`GPUVectorModelAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelAttributes.md)

##### bufferLayouts[​](#bufferlayouts-2 "Direct link to bufferLayouts")

`BufferLayout`\[]

#### Returns[​](#returns-32 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-64 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setGPUAttributes`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setgpuattributes)

***

### setGPUVectors()[​](#setgpuvectors "Direct link to setGPUVectors()")

> **setGPUVectors**(`vectors`, `options?`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1071](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1071)

Binds contiguous borrowed vectors; use drawBatches() for multi-chunk inputs.

#### Parameters[​](#parameters-20 "Direct link to Parameters")

##### vectors[​](#vectors-3 "Direct link to vectors")

[`GPUVectorModelInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelInputs.md)

##### options?[​](#options-3 "Direct link to options?")

###### count?[​](#count "Direct link to count?")

[`GPUVectorModelCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelCount.md)

#### Returns[​](#returns-33 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-65 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setGPUVectors`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setgpuvectors)

***

### setIndexBuffer()[​](#setindexbuffer "Direct link to setIndexBuffer()")

> **setIndexBuffer**(`indexBuffer`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1410](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1410)

Sets the index buffer

#### Parameters[​](#parameters-21 "Direct link to Parameters")

##### indexBuffer[​](#indexbuffer-1 "Direct link to indexBuffer")

`ModelBuffer` | `null`

#### Returns[​](#returns-34 "Direct link to Returns")

`void`

#### Todo[​](#todo-1 "Direct link to Todo")

* how to unset it if we change geometry?

#### Inherited from[​](#inherited-from-66 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setIndexBuffer`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setindexbuffer)

***

### setIndexCount()[​](#setindexcount "Direct link to setIndexCount()")

> **setIndexCount**(`indexCount`): `void`

Defined in: [modules/engine/src/api/model/model.ts:110](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L110)

Updates the indexed draw count override.

#### Parameters[​](#parameters-22 "Direct link to Parameters")

##### indexCount[​](#indexcount-1 "Direct link to indexCount")

`number` | `undefined`

#### Returns[​](#returns-35 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-67 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setIndexCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setindexcount)

***

### setIndexVector()[​](#setindexvector "Direct link to setIndexVector()")

> **setIndexVector**(`vector`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:963](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L963)

Replaces the borrowed contiguous uint16/uint32 index vector.

#### Parameters[​](#parameters-23 "Direct link to Parameters")

##### vector[​](#vector "Direct link to vector")

[`GPUVectorModelInput`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelInput.md) | `null`

#### Returns[​](#returns-36 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-68 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setIndexVector`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setindexvector)

***

### setInstanceCount()[​](#setinstancecount "Direct link to setInstanceCount()")

> **setInstanceCount**(`instanceCount`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1323](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1323)

Updates the instance count (used in draw calls)

#### Parameters[​](#parameters-24 "Direct link to Parameters")

##### instanceCount[​](#instancecount-1 "Direct link to instanceCount")

`number`

#### Returns[​](#returns-37 "Direct link to Returns")

`void`

#### Note[​](#note-5 "Direct link to Note")

Any attributes with stepMode=instance need to be at least this big

#### Inherited from[​](#inherited-from-69 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setInstanceCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setinstancecount)

***

### setMaterial()[​](#setmaterial "Direct link to setMaterial()")

> **setMaterial**(`material`): `void`

Defined in: [modules/engine/src/api/model/model.ts:115](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L115)

#### Parameters[​](#parameters-25 "Direct link to Parameters")

##### material[​](#material-2 "Direct link to material")

[`Material`](https://luma.gl/next/docs/api-reference/generated/engine/materials/classes/Material.md)<`Partial`<`Record`<`string`, `Record`<`string`, `unknown`>>>, `MaterialBindings`> | `null`

#### Returns[​](#returns-38 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-70 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setMaterial`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setmaterial)

***

### setNeedsRedraw()[​](#setneedsredraw "Direct link to setNeedsRedraw()")

> **setNeedsRedraw**(`reason`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:657](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L657)

Mark the model as needing a redraw

#### Parameters[​](#parameters-26 "Direct link to Parameters")

##### reason[​](#reason-1 "Direct link to reason")

`string`

#### Returns[​](#returns-39 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-71 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setNeedsRedraw`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setneedsredraw)

***

### setParameters()[​](#setparameters "Direct link to setParameters()")

> **setParameters**(`parameters`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1306](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1306)

Set GPU parameters.

#### Parameters[​](#parameters-27 "Direct link to Parameters")

##### parameters[​](#parameters-28 "Direct link to parameters")

`RenderPipelineParameters`

#### Returns[​](#returns-40 "Direct link to Returns")

`void`

#### Note[​](#note-6 "Direct link to Note")

Can trigger a pipeline rebuild / pipeline cache fetch on WebGPU. On WebGL, parameters are applied at each draw call, so the pipeline is kept.

#### Inherited from[​](#inherited-from-72 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setParameters`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setparameters)

***

### setProps()[​](#setprops "Direct link to setProps()")

> **setProps**(`props`): `void`

Defined in: [modules/engine/src/api/models/billboard-texture-model.ts:123](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/models/billboard-texture-model.ts#L123)

Update the background texture

#### Parameters[​](#parameters-29 "Direct link to Parameters")

##### props[​](#props-1 "Direct link to props")

`Partial`<[`BackgroundTextureModelProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/BackgroundTextureModelProps.md)>

#### Returns[​](#returns-41 "Direct link to Returns")

`void`

***

### setShaderInputs()[​](#setshaderinputs "Direct link to setShaderInputs()")

> **setShaderInputs**(`shaderInputs`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1357](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1357)

Set the shader inputs

#### Parameters[​](#parameters-30 "Direct link to Parameters")

##### shaderInputs[​](#shaderinputs-1 "Direct link to shaderInputs")

[`ShaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ShaderInputs.md)

#### Returns[​](#returns-42 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-73 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setShaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setshaderinputs)

***

### setTopology()[​](#settopology "Direct link to setTopology()")

> **setTopology**(`topology`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1228](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1228)

Updates the primitive topology ('triangle-list', 'triangle-strip' etc).

#### Parameters[​](#parameters-31 "Direct link to Parameters")

##### topology[​](#topology-1 "Direct link to topology")

`PrimitiveTopology`

#### Returns[​](#returns-43 "Direct link to Returns")

`void`

#### Note[​](#note-7 "Direct link to Note")

Triggers a pipeline rebuild / pipeline cache fetch on WebGPU

#### Inherited from[​](#inherited-from-74 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setTopology`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#settopology)

***

### setTransformFeedback()[​](#settransformfeedback "Direct link to setTransformFeedback()")

> **setTransformFeedback**(`transformFeedback`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1401](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1401)

Updates optional transform feedback. WebGL only.

#### Parameters[​](#parameters-32 "Direct link to Parameters")

##### transformFeedback[​](#transformfeedback-1 "Direct link to transformFeedback")

`TransformFeedback` | `null`

#### Returns[​](#returns-44 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-75 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setTransformFeedback`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#settransformfeedback)

***

### setVertexCount()[​](#setvertexcount "Direct link to setVertexCount()")

> **setVertexCount**(`vertexCount`): `void`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:1337](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L1337)

Updates the vertex count (used in draw calls)

#### Parameters[​](#parameters-33 "Direct link to Parameters")

##### vertexCount[​](#vertexcount-1 "Direct link to vertexCount")

`number`

#### Returns[​](#returns-45 "Direct link to Returns")

`void`

#### Note[​](#note-8 "Direct link to Note")

Any attributes with stepMode=vertex need to be at least this big

#### Inherited from[​](#inherited-from-76 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`setVertexCount`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#setvertexcount)

***

### toString()[​](#tostring "Direct link to toString()")

> **toString**(): `string`

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:397](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L397)

#### Returns[​](#returns-46 "Direct link to Returns")

`string`

#### Inherited from[​](#inherited-from-77 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`toString`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#tostring)

***

### updateScale()[​](#updatescale "Direct link to updateScale()")

> **updateScale**(`texture`): `void`

Defined in: [modules/engine/src/api/models/billboard-texture-model.ts:156](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/models/billboard-texture-model.ts#L156)

#### Parameters[​](#parameters-34 "Direct link to Parameters")

##### texture[​](#texture "Direct link to texture")

`Texture`

#### Returns[​](#returns-47 "Direct link to Returns")

`void`

***

### updateShaderInputs()[​](#updateshaderinputs "Direct link to updateShaderInputs()")

> **updateShaderInputs**(`commandEncoder?`): `void`

Defined in: [modules/engine/src/api/model/model.ts:124](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/model.ts#L124)

Flushes current shader-input values into managed uniform buffers and resource bindings.

#### Parameters[​](#parameters-35 "Direct link to Parameters")

##### commandEncoder?[​](#commandencoder-1 "Direct link to commandEncoder?")

`CommandEncoder`

Optional encoder used to order uniform uploads with subsequent draw commands.

#### Returns[​](#returns-48 "Direct link to Returns")

`void`

#### Inherited from[​](#inherited-from-78 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`updateShaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#updateshaderinputs)

***

### createAsync()[​](#createasync "Direct link to createAsync()")

> `static` **createAsync**<`ModelType`, `Props`>(`this`, `device`, `props`): `Promise`<`ModelType`>

Defined in: [modules/engine/src/api/model/gpu-vector-model.ts:218](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/model/gpu-vector-model.ts#L218)

Creates a model while allowing the backend to compile its render pipeline asynchronously.

#### Type Parameters[​](#type-parameters-1 "Direct link to Type Parameters")

##### ModelType[​](#modeltype "Direct link to ModelType")

`ModelType` *extends* [`GPUVectorModel`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/GPUVectorModel.md)

##### Props[​](#props-2 "Direct link to Props")

`Props` = [`GPUVectorModelProps`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/GPUVectorModelProps.md)

#### Parameters[​](#parameters-36 "Direct link to Parameters")

##### this[​](#this "Direct link to this")

(`device`, `props`) => `ModelType`

##### device[​](#device-2 "Direct link to device")

`Device`

##### props[​](#props-3 "Direct link to props")

`Props`

#### Returns[​](#returns-49 "Direct link to Returns")

`Promise`<`ModelType`>

#### Inherited from[​](#inherited-from-79 "Direct link to Inherited from")

[`ClipSpace`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md).[`createAsync`](https://luma.gl/next/docs/api-reference/generated/engine/api/classes/ClipSpace.md#createasync)
