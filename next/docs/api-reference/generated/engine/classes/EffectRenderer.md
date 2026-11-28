# Class: EffectRenderer\<Options>

Defined in: [modules/engine/src/passes/effect-renderer.ts:314](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L314)

Runs a chain of reusable fullscreen effects for a single device.

Resize to the desired output size before rendering. Supply scene textures and per-frame uniforms to the render call. Reset history when the camera cuts or scene changes invalidate temporal data, and destroy the renderer when the chain is no longer needed.

## Type Parameters[​](#type-parameters "Direct link to Type Parameters")

### Options[​](#options "Direct link to Options")

`Options` *extends* readonly `unknown`\[] = readonly `unknown`\[]

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new EffectRenderer**<`Options`>(`device`, `__namedParameters`): `EffectRenderer`<`Options`>

Defined in: [modules/engine/src/passes/effect-renderer.ts:317](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L317)

#### Parameters[​](#parameters "Direct link to Parameters")

##### device[​](#device "Direct link to device")

`Device`

##### \_\_namedParameters[​](#__namedparameters "Direct link to __namedParameters")

[`EffectRendererProps`](https://luma.gl/next/docs/api-reference/generated/engine/type-aliases/EffectRendererProps.md)<`Options`>

#### Returns[​](#returns "Direct link to Returns")

`EffectRenderer`<`Options`>

## Properties[​](#properties "Direct link to Properties")

### device[​](#device-1 "Direct link to device")

> `readonly` **device**: `Device`

Defined in: [modules/engine/src/passes/effect-renderer.ts:315](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L315)

## Accessors[​](#accessors "Direct link to Accessors")

### shaderInputs[​](#shaderinputs "Direct link to shaderInputs")

#### Get Signature[​](#get-signature "Direct link to Get Signature")

> **get** **shaderInputs**(): [`ShaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/classes/ShaderInputs.md)

Defined in: [modules/engine/src/passes/effect-renderer.ts:344](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L344)

##### Returns[​](#returns-1 "Direct link to Returns")

[`ShaderInputs`](https://luma.gl/next/docs/api-reference/generated/engine/classes/ShaderInputs.md)

## Methods[​](#methods "Direct link to Methods")

### destroy()[​](#destroy "Direct link to destroy()")

> **destroy**(): `void`

Defined in: [modules/engine/src/passes/effect-renderer.ts:325](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L325)

#### Returns[​](#returns-2 "Direct link to Returns")

`void`

***

### encodeToScreen()[​](#encodetoscreen "Direct link to encodeToScreen()")

> **encodeToScreen**(`commandEncoder`, `options`): `boolean`

Defined in: [modules/engine/src/passes/effect-renderer.ts:360](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L360)

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### commandEncoder[​](#commandencoder "Direct link to commandEncoder")

`CommandEncoder`

##### options[​](#options-1 "Direct link to options")

`EffectFrameInputs`

#### Returns[​](#returns-3 "Direct link to Returns")

`boolean`

***

### encodeToTexture()[​](#encodetotexture "Direct link to encodeToTexture()")

> **encodeToTexture**(`commandEncoder`, `options`): `Texture` | `null`

Defined in: [modules/engine/src/passes/effect-renderer.ts:356](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L356)

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### commandEncoder[​](#commandencoder-1 "Direct link to commandEncoder")

`CommandEncoder`

##### options[​](#options-2 "Direct link to options")

`EffectFrameInputs`

#### Returns[​](#returns-4 "Direct link to Returns")

`Texture` | `null`

***

### render()[​](#render "Direct link to render()")

#### Call Signature[​](#call-signature "Direct link to Call Signature")

> **render**(`options`): `Texture` | `null`

Defined in: [modules/engine/src/passes/effect-renderer.ts:365](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L365)

Records a frame and returns a borrowed texture, or whether presentation was recorded.

##### Parameters[​](#parameters-3 "Direct link to Parameters")

###### options[​](#options-3 "Direct link to options")

[`EffectRenderOptions`](https://luma.gl/next/docs/api-reference/generated/engine/type-aliases/EffectRenderOptions.md) & `object`

##### Returns[​](#returns-5 "Direct link to Returns")

`Texture` | `null`

#### Call Signature[​](#call-signature-1 "Direct link to Call Signature")

> **render**(`options`): `boolean`

Defined in: [modules/engine/src/passes/effect-renderer.ts:366](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L366)

Records a frame and returns a borrowed texture, or whether presentation was recorded.

##### Parameters[​](#parameters-4 "Direct link to Parameters")

###### options[​](#options-4 "Direct link to options")

[`EffectRenderOptions`](https://luma.gl/next/docs/api-reference/generated/engine/type-aliases/EffectRenderOptions.md) & `object`

##### Returns[​](#returns-6 "Direct link to Returns")

`boolean`

#### Call Signature[​](#call-signature-2 "Direct link to Call Signature")

> **render**(`options`): `boolean` | `Texture` | `null`

Defined in: [modules/engine/src/passes/effect-renderer.ts:367](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L367)

Records a frame and returns a borrowed texture, or whether presentation was recorded.

##### Parameters[​](#parameters-5 "Direct link to Parameters")

###### options[​](#options-5 "Direct link to options")

[`EffectRenderOptions`](https://luma.gl/next/docs/api-reference/generated/engine/type-aliases/EffectRenderOptions.md)

##### Returns[​](#returns-7 "Direct link to Returns")

`boolean` | `Texture` | `null`

***

### renderToScreen()[​](#rendertoscreen "Direct link to renderToScreen()")

> **renderToScreen**(`options`): `boolean`

Defined in: [modules/engine/src/passes/effect-renderer.ts:352](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L352)

#### Parameters[​](#parameters-6 "Direct link to Parameters")

##### options[​](#options-6 "Direct link to options")

`EffectFrameInputs`

#### Returns[​](#returns-8 "Direct link to Returns")

`boolean`

***

### renderToTexture()[​](#rendertotexture "Direct link to renderToTexture()")

> **renderToTexture**(`options`): `Texture` | `null`

Defined in: [modules/engine/src/passes/effect-renderer.ts:348](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L348)

#### Parameters[​](#parameters-7 "Direct link to Parameters")

##### options[​](#options-7 "Direct link to options")

`EffectFrameInputs`

#### Returns[​](#returns-9 "Direct link to Returns")

`Texture` | `null`

***

### resetHistory()[​](#resethistory "Direct link to resetHistory()")

> **resetHistory**(): `void`

Defined in: [modules/engine/src/passes/effect-renderer.ts:333](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L333)

#### Returns[​](#returns-10 "Direct link to Returns")

`void`

***

### resize()[​](#resize "Direct link to resize()")

> **resize**(`size?`): `void`

Defined in: [modules/engine/src/passes/effect-renderer.ts:329](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L329)

#### Parameters[​](#parameters-8 "Direct link to Parameters")

##### size?[​](#size "Direct link to size?")

\[`number`, `number`]

#### Returns[​](#returns-11 "Direct link to Returns")

`void`

***

### setColorSampler()[​](#setcolorsampler "Direct link to setColorSampler()")

> **setColorSampler**(`sampler`): `void`

Defined in: [modules/engine/src/passes/effect-renderer.ts:338](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/passes/effect-renderer.ts#L338)

Uses a borrowed sampler for both color-chain textures. Set again after resizing.

#### Parameters[​](#parameters-9 "Direct link to Parameters")

##### sampler[​](#sampler "Direct link to sampler")

`Sampler`

#### Returns[​](#returns-12 "Direct link to Returns")

`void`
