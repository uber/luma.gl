# Class: ScenegraphGPUAnimationResources

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L22)

Storage and instance attributes for one primitive using the GPU animation shader module.

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new ScenegraphGPUAnimationResources**(`device`, `layout`, `animationJointCount`, `morphTargetCount`, `capacity?`, `id?`): `ScenegraphGPUAnimationResources`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:31](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L31)

#### Parameters[​](#parameters "Direct link to Parameters")

##### device[​](#device "Direct link to device")

`Device`

##### layout[​](#layout "Direct link to layout")

[`ScenegraphGPUAnimationLayout`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/ScenegraphGPUAnimationLayout.md)

##### animationJointCount[​](#animationjointcount "Direct link to animationJointCount")

`number`

##### morphTargetCount[​](#morphtargetcount "Direct link to morphTargetCount")

`number`

##### capacity?[​](#capacity "Direct link to capacity?")

`number` = `1`

##### id?[​](#id "Direct link to id?")

`string` = `'scenegraph-animation'`

#### Returns[​](#returns "Direct link to Returns")

`ScenegraphGPUAnimationResources`

## Properties[​](#properties "Direct link to Properties")

### animationBlend[​](#animationblend "Direct link to animationBlend")

> `readonly` **animationBlend**: `Float32Array`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:28](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L28)

***

### animationBlendBuffer[​](#animationblendbuffer "Direct link to animationBlendBuffer")

> `readonly` **animationBlendBuffer**: `Buffer`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:29](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L29)

***

### animationFrames[​](#animationframes "Direct link to animationFrames")

> `readonly` **animationFrames**: `Texture` | `Buffer`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:23](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L23)

***

### animationFrameStride[​](#animationframestride "Direct link to animationFrameStride")

> `readonly` **animationFrameStride**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:25](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L25)

***

### animationFrameValues[​](#animationframevalues "Direct link to animationFrameValues")

> `readonly` **animationFrameValues**: `Float32Array`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L24)

***

### animationJointCount[​](#animationjointcount-1 "Direct link to animationJointCount")

> `readonly` **animationJointCount**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:34](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L34)

***

### animationParameterBuffer[​](#animationparameterbuffer "Direct link to animationParameterBuffer")

> `readonly` **animationParameterBuffer**: `Buffer`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:27](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L27)

***

### animationParameters[​](#animationparameters "Direct link to animationParameters")

> `readonly` **animationParameters**: `Float32Array`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:26](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L26)

***

### layout[​](#layout-1 "Direct link to layout")

> `readonly` **layout**: [`ScenegraphGPUAnimationLayout`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/ScenegraphGPUAnimationLayout.md)

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:33](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L33)

***

### morphTargetCount[​](#morphtargetcount-1 "Direct link to morphTargetCount")

> `readonly` **morphTargetCount**: `number`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:35](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L35)

## Accessors[​](#accessors "Direct link to Accessors")

### attributes[​](#attributes "Direct link to attributes")

#### Get Signature[​](#get-signature "Direct link to Get Signature")

> **get** **attributes**(): `Record`<`string`, `Buffer`>

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:88](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L88)

Vertex attributes consumed by the GPU animation shader module.

##### Returns[​](#returns-1 "Direct link to Returns")

`Record`<`string`, `Buffer`>

***

### bindings[​](#bindings "Direct link to bindings")

#### Get Signature[​](#get-signature-1 "Direct link to Get Signature")

> **get** **bindings**(): `object`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:83](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L83)

##### Returns[​](#returns-2 "Direct link to Returns")

`object`

###### gpuAnimationFrames[​](#gpuanimationframes "Direct link to gpuAnimationFrames")

> **gpuAnimationFrames**: `Texture` | `Buffer`

***

### bufferLayout[​](#bufferlayout "Direct link to bufferLayout")

#### Get Signature[​](#get-signature-2 "Direct link to Get Signature")

> **get** **bufferLayout**(): `BufferLayout`\[]

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:95](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L95)

##### Returns[​](#returns-3 "Direct link to Returns")

`BufferLayout`\[]

***

### defines[​](#defines "Direct link to defines")

#### Get Signature[​](#get-signature-3 "Direct link to Get Signature")

> **get** **defines**(): `Record`<`string`, `boolean` | `number`>

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:76](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L76)

Shader options for the shared GPU animation module.

##### Returns[​](#returns-4 "Direct link to Returns")

`Record`<`string`, `boolean` | `number`>

## Methods[​](#methods "Direct link to Methods")

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:114](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L114)

#### Returns[​](#returns-5 "Direct link to Returns")

`void`

***

### upload()[​](#upload "Direct link to upload()")

> **upload**(): `void`

Defined in: [modules/engine/src/api/animation/scenegraph-gpu-animation.ts:103](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/animation/scenegraph-gpu-animation.ts#L103)

Uploads the baked atlas after sampling has finished.

#### Returns[​](#returns-6 "Direct link to Returns")

`void`
