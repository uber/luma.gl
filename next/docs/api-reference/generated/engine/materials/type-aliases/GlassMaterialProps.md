# Type Alias: GlassMaterialProps

> **GlassMaterialProps** = `object`

Defined in: [modules/engine/src/materials/glass-material.ts:10](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L10)

Runtime properties for the portable refractive glass shader module.

## Properties[​](#properties "Direct link to Properties")

### clearcoatStrength?[​](#clearcoatstrength "Direct link to clearcoatStrength?")

> `optional` **clearcoatStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:30](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L30)

Strength of the secondary polished surface coating.

***

### dispersion?[​](#dispersion "Direct link to dispersion?")

> `optional` **dispersion?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L20)

Wavelength-dependent IOR spread using glTF's 20 / Abbe-number convention.

***

### fresnelStrength?[​](#fresnelstrength "Direct link to fresnelStrength?")

> `optional` **fresnelStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:28](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L28)

Multiplier applied to physically motivated grazing-angle reflection.

***

### indexOfRefraction?[​](#indexofrefraction "Direct link to indexOfRefraction?")

> `optional` **indexOfRefraction?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L16)

Optical index of refraction. Ordinary glass is approximately 1.5.

***

### internalReflectionStrength?[​](#internalreflectionstrength "Direct link to internalReflectionStrength?")

> `optional` **internalReflectionStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:34](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L34)

Strength of the curved internal shell reflection.

***

### iridescenceStrength?[​](#iridescencestrength "Direct link to iridescenceStrength?")

> `optional` **iridescenceStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:32](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L32)

Strength of the subtle wavelength-dependent edge interference.

***

### reflectionStrength?[​](#reflectionstrength "Direct link to reflectionStrength?")

> `optional` **reflectionStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:26](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L26)

Multiplier applied to environment reflections and specular highlights.

***

### refractionStrength?[​](#refractionstrength "Direct link to refractionStrength?")

> `optional` **refractionStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L24)

Multiplier applied to camera-aligned screen-space lens distortion.

***

### roughness?[​](#roughness "Direct link to roughness?")

> `optional` **roughness?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L18)

Surface roughness in the inclusive zero-to-one range.

***

### sceneColorTexture?[​](#scenecolortexture "Direct link to sceneColorTexture?")

> `optional` **sceneColorTexture?**: `Texture`

Defined in: [modules/engine/src/materials/glass-material.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L14)

Scene color rendered before translucent glass geometry.

***

### thickness?[​](#thickness "Direct link to thickness?")

> `optional` **thickness?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L22)

Optical distance used for refraction offset and absorption.

***

### transmissionStrength?[​](#transmissionstrength "Direct link to transmissionStrength?")

> `optional` **transmissionStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-material.ts:36](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L36)

Amount of the scene that remains visible through the glass body.

***

### viewportSize?[​](#viewportsize "Direct link to viewportSize?")

> `optional` **viewportSize?**: \[`number`, `number`]

Defined in: [modules/engine/src/materials/glass-material.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L12)

Size of the rendered scene texture in physical pixels.
