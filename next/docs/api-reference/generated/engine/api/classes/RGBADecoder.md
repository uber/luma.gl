# Class: RGBADecoder

Defined in: [modules/engine/src/api/textures/rgba-decoder.ts:36](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/rgba-decoder.ts#L36)

RGBADecoder encodes and decodes packed pixel format Supports installable texture format definitions to keep core small

## Constructors[​](#constructors "Direct link to Constructors")

### Constructor[​](#constructor "Direct link to Constructor")

> **new RGBADecoder**(`props?`): `RGBADecoder`

Defined in: [modules/engine/src/api/textures/rgba-decoder.ts:39](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/rgba-decoder.ts#L39)

#### Parameters[​](#parameters "Direct link to Parameters")

##### props?[​](#props "Direct link to props?")

`RBGADecoderProps`

#### Returns[​](#returns "Direct link to Returns")

`RGBADecoder`

## Properties[​](#properties "Direct link to Properties")

### tables[​](#tables "Direct link to tables")

> **tables**: `TextureFormatEncoders`\[] = `[]`

Defined in: [modules/engine/src/api/textures/rgba-decoder.ts:37](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/rgba-decoder.ts#L37)

## Methods[​](#methods "Direct link to Methods")

### addTable()[​](#addtable "Direct link to addTable()")

> **addTable**(`newTable`): `void`

Defined in: [modules/engine/src/api/textures/rgba-decoder.ts:43](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/rgba-decoder.ts#L43)

#### Parameters[​](#parameters-1 "Direct link to Parameters")

##### newTable[​](#newtable "Direct link to newTable")

`TextureFormatEncoders`

#### Returns[​](#returns-1 "Direct link to Returns")

`void`

***

### decodeRGBA()[​](#decodergba "Direct link to decodeRGBA()")

> **decodeRGBA**(`bits`, `format`, `target?`): \[`number`, `number`, `number`, `number`]

Defined in: [modules/engine/src/api/textures/rgba-decoder.ts:52](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/rgba-decoder.ts#L52)

Generic decode: looks up the decoder in the provided table and calls it.

#### Parameters[​](#parameters-2 "Direct link to Parameters")

##### bits[​](#bits "Direct link to bits")

`number`

##### format[​](#format "Direct link to format")

[`TextureFormatPacked`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/TextureFormatPacked.md)

##### target?[​](#target "Direct link to target?")

\[`number`, `number`, `number`, `number`]

#### Returns[​](#returns-2 "Direct link to Returns")

\[`number`, `number`, `number`, `number`]

***

### encodeRGBA()[​](#encodergba "Direct link to encodeRGBA()")

> **encodeRGBA**(`rgba`, `format`): `number`

Defined in: [modules/engine/src/api/textures/rgba-decoder.ts:69](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/api/textures/rgba-decoder.ts#L69)

Generic encode: looks up the encoder in the provided table and calls it.

#### Parameters[​](#parameters-3 "Direct link to Parameters")

##### rgba[​](#rgba "Direct link to rgba")

\[`number`, `number`, `number`, `number`]

##### format[​](#format-1 "Direct link to format")

[`TextureFormatPacked`](https://luma.gl/next/docs/api-reference/generated/engine/api/type-aliases/TextureFormatPacked.md)

#### Returns[​](#returns-3 "Direct link to Returns")

`number`
