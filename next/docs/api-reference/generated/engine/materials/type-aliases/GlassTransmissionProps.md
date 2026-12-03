# Type Alias: GlassTransmissionProps

> **GlassTransmissionProps** = `object`

Defined in: [modules/engine/src/materials/glass-transmission.ts:10](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L10)

Optional rasterized volume inputs layered on top of [glassMaterial](https://luma.gl/next/docs/api-reference/generated/engine/materials/variables/glassMaterial.md).

## Properties[​](#properties "Direct link to Properties")

### backfaceTexture?[​](#backfacetexture "Direct link to backfaceTexture?")

> `optional` **backfaceTexture?**: `Texture`

Defined in: [modules/engine/src/materials/glass-transmission.ts:18](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L18)

Encoded backface world normals and normalized framebuffer depth.

***

### contactShadowStrength?[​](#contactshadowstrength "Direct link to contactShadowStrength?")

> `optional` **contactShadowStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:40](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L40)

Strength of depth-aware localized darkening where opaque geometry touches the glass.

***

### depthBias?[​](#depthbias "Direct link to depthBias?")

> `optional` **depthBias?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:42](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L42)

Normalized-depth tolerance used to preserve foreground geometry.

***

### depthRange?[​](#depthrange "Direct link to depthRange?")

> `optional` **depthRange?**: \[`number`, `number`]

Defined in: [modules/engine/src/materials/glass-transmission.ts:14](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L14)

Near and far perspective clip planes used to recover linear optical thickness.

***

### dynamicReflectionStrength?[​](#dynamicreflectionstrength "Direct link to dynamicReflectionStrength?")

> `optional` **dynamicReflectionStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:44](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L44)

Strength of nearby opaque-scene reflections sampled from captured scene color.

***

### environmentIntensity?[​](#environmentintensity "Direct link to environmentIntensity?")

> `optional` **environmentIntensity?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:22](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L22)

Multiplier applied to sampled environment reflections.

***

### environmentMipLevels?[​](#environmentmiplevels "Direct link to environmentMipLevels?")

> `optional` **environmentMipLevels?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:24](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L24)

Number of initialized levels in the optional prefiltered environment texture.

***

### environmentPrefilterStrength?[​](#environmentprefilterstrength "Direct link to environmentPrefilterStrength?")

> `optional` **environmentPrefilterStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:26](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L26)

Strength of roughness-selected environment mip sampling; zero preserves legacy filtering.

***

### environmentTexture?[​](#environmenttexture "Direct link to environmentTexture?")

> `optional` **environmentTexture?**: `Texture`

Defined in: [modules/engine/src/materials/glass-transmission.ts:20](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L20)

Equirectangular studio or HDR environment map.

***

### faultDistortionStrength?[​](#faultdistortionstrength "Direct link to faultDistortionStrength?")

> `optional` **faultDistortionStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:48](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L48)

Strength of animated lens distortion on warm-tinted fault surfaces.

***

### roughTransmissionStrength?[​](#roughtransmissionstrength "Direct link to roughTransmissionStrength?")

> `optional` **roughTransmissionStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:30](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L30)

Strength of thickness-aware multisample transmission blur.

***

### sceneDepthTexture?[​](#scenedepthtexture "Direct link to sceneDepthTexture?")

> `optional` **sceneDepthTexture?**: `Texture`

Defined in: [modules/engine/src/materials/glass-transmission.ts:16](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L16)

Sampleable depth attachment from the opaque scene pass.

***

### secondaryBounceStrength?[​](#secondarybouncestrength "Direct link to secondaryBounceStrength?")

> `optional` **secondaryBounceStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:46](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L46)

Strength of an additional environment bounce inside the glass shell.

***

### spectralAbsorptionStrength?[​](#spectralabsorptionstrength "Direct link to spectralAbsorptionStrength?")

> `optional` **spectralAbsorptionStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:32](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L32)

Strength of wavelength-dependent absorption through the measured glass volume.

***

### thicknessStrength?[​](#thicknessstrength "Direct link to thicknessStrength?")

> `optional` **thicknessStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:28](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L28)

Multiplier applied to the measured front-to-back optical path.

***

### thinFilmStrength?[​](#thinfilmstrength "Direct link to thinFilmStrength?")

> `optional` **thinFilmStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:36](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L36)

Strength of angular spectral interference from the thin-film coating.

***

### thinFilmThickness?[​](#thinfilmthickness "Direct link to thinFilmThickness?")

> `optional` **thinFilmThickness?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:34](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L34)

Thickness in nanometers of an optional thin-film surface coating.

***

### time?[​](#time "Direct link to time?")

> `optional` **time?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:50](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L50)

Animation clock used by optional fault-driven surface distortion.

***

### viewportSize?[​](#viewportsize "Direct link to viewportSize?")

> `optional` **viewportSize?**: \[`number`, `number`]

Defined in: [modules/engine/src/materials/glass-transmission.ts:12](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L12)

Dimensions shared by opaque scene color, opaque depth, and glass backfaces.

***

### volumeScatteringStrength?[​](#volumescatteringstrength "Direct link to volumeScatteringStrength?")

> `optional` **volumeScatteringStrength?**: `number`

Defined in: [modules/engine/src/materials/glass-transmission.ts:38](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-transmission.ts#L38)

Strength of colored in-volume scattering around nearby optical point lights.
