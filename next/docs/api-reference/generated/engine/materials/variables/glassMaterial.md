# Variable: glassMaterial

> `const` **glassMaterial**: `object`

Defined in: [modules/engine/src/materials/glass-material.ts:563](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/glass-material.ts#L563)

Portable refractive glass with Fresnel reflection, dispersion, and Beer-Lambert absorption.

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### bindingLayout[​](#bindinglayout "Direct link to bindingLayout")

> `readonly` **bindingLayout**: readonly \[{ `group`: `0`; `name`: `"glassSceneColorTexture"`; `visibility`: `2`; }, { `group`: `0`; `name`: `"glassSceneColorTextureSampler"`; `visibility`: `2`; }]

### defaultUniforms[​](#defaultuniforms "Direct link to defaultUniforms")

> `readonly` **defaultUniforms**: `object`

#### defaultUniforms.clearcoatStrength[​](#defaultuniformsclearcoatstrength "Direct link to defaultUniforms.clearcoatStrength")

> `readonly` **clearcoatStrength**: `0.7` = `0.7`

#### defaultUniforms.dispersion[​](#defaultuniformsdispersion "Direct link to defaultUniforms.dispersion")

> `readonly` **dispersion**: `0.33` = `0.33`

#### defaultUniforms.fresnelStrength[​](#defaultuniformsfresnelstrength "Direct link to defaultUniforms.fresnelStrength")

> `readonly` **fresnelStrength**: `1` = `1`

#### defaultUniforms.indexOfRefraction[​](#defaultuniformsindexofrefraction "Direct link to defaultUniforms.indexOfRefraction")

> `readonly` **indexOfRefraction**: `1.48` = `1.48`

#### defaultUniforms.internalReflectionStrength[​](#defaultuniformsinternalreflectionstrength "Direct link to defaultUniforms.internalReflectionStrength")

> `readonly` **internalReflectionStrength**: `0.42` = `0.42`

#### defaultUniforms.iridescenceStrength[​](#defaultuniformsiridescencestrength "Direct link to defaultUniforms.iridescenceStrength")

> `readonly` **iridescenceStrength**: `0.1` = `0.1`

#### defaultUniforms.reflectionStrength[​](#defaultuniformsreflectionstrength "Direct link to defaultUniforms.reflectionStrength")

> `readonly` **reflectionStrength**: `1` = `1`

#### defaultUniforms.refractionStrength[​](#defaultuniformsrefractionstrength "Direct link to defaultUniforms.refractionStrength")

> `readonly` **refractionStrength**: `1` = `1`

#### defaultUniforms.roughness[​](#defaultuniformsroughness "Direct link to defaultUniforms.roughness")

> `readonly` **roughness**: `0.14` = `0.14`

#### defaultUniforms.thickness[​](#defaultuniformsthickness "Direct link to defaultUniforms.thickness")

> `readonly` **thickness**: `1.05` = `1.05`

#### defaultUniforms.transmissionStrength[​](#defaultuniformstransmissionstrength "Direct link to defaultUniforms.transmissionStrength")

> `readonly` **transmissionStrength**: `1` = `1`

#### defaultUniforms.viewportSize[​](#defaultuniformsviewportsize "Direct link to defaultUniforms.viewportSize")

> `readonly` **viewportSize**: \[`1`, `1`]

### dependencies[​](#dependencies "Direct link to dependencies")

> `readonly` **dependencies**: \[{ `fs`: "vec3 opticalLighting\_faceNormal(vec3 normal, vec3 viewDirection) {\n return dot(normal, viewDirection) >= 0.0 ? normal : -normal;\n}\n\nfloat opticalLighting\_getFresnel(float viewAlignment, float baseReflectance, float exponent) {\n return baseReflectance + (1.0 - baseReflectance) \*\n pow(1.0 - clamp(viewAlignment, 0.0, 1.0), exponent);\n}\n\nfloat opticalLighting\_getFilteredRoughness(vec3 normal, float roughness) {\n vec3 normalDerivativeX = dFdx(normal);\n vec3 normalDerivativeY = dFdy(normal);\n float normalVariance = dot(normalDerivativeX, normalDerivativeX) +\n dot(normalDerivativeY, normalDerivativeY);\n float kernelRoughnessSquared = min(2.0 \* normalVariance, 1.0);\n return clamp(sqrt(roughness \* roughness + kernelRoughnessSquared), 0.04, 1.0);\n}\n\nfloat opticalLighting\_getMicrofacetSpecular(\n vec3 normal,\n vec3 viewDirection,\n vec3 lightDirection,\n float roughness\n) {\n vec3 halfDirection = normalize(viewDirection + lightDirection);\n float normalAlignment = max(dot(normal, viewDirection), 0.001);\n float lightAlignment = max(dot(normal, lightDirection), 0.0);\n float halfAlignment = max(dot(normal, halfDirection), 0.0);\n float alpha = max(roughness \* roughness, 0.045);\n float alphaSquared = alpha \* alpha;\n float distributionDenominator = halfAlignment \* halfAlignment \* (alphaSquared - 1.0) + 1.0;\n float distribution = alphaSquared /\n max(3.14159265 \* distributionDenominator \* distributionDenominator, 0.001);\n float visibilityFactor = pow(roughness + 1.0, 2.0) \* 0.125;\n float viewVisibility = normalAlignment /\n (normalAlignment \* (1.0 - visibilityFactor) + visibilityFactor);\n float lightVisibility = lightAlignment /\n (lightAlignment \* (1.0 - visibilityFactor) + visibilityFactor);\n return distribution \* viewVisibility \* lightVisibility \* lightAlignment /\n max(4.0 \* normalAlignment \* lightAlignment, 0.001);\n}\n\nvec3 opticalLighting\_getKeyLight() {\n return normalize(vec3(-0.45, 0.82, 0.34));\n}\n\nvec3 opticalLighting\_getFillLight() {\n return normalize(vec3(0.62, 0.35, -0.7));\n}\n\nvec3 opticalLighting\_sampleEnvironment(\n vec3 reflectionDirection,\n vec3 shadowColor,\n vec3 highlightColor,\n float horizonStrength\n) {\n float horizon = pow(1.0 - abs(reflectionDirection.y), 4.0);\n return mix(\n shadowColor,\n highlightColor,\n clamp(reflectionDirection.y \* 0.5 + 0.5 + horizon \* horizonStrength, 0.0, 1.0)\n );\n}\n"; `name`: `"opticalLighting"`; `source`: "fn opticalLighting\_faceNormal(normal: vec3\<f32>, viewDirection: vec3\<f32>) -> vec3\<f32> {\n return select(-normal, normal, dot(normal, viewDirection) >= 0.0);\n}\n\nfn opticalLighting\_getFresnel(\n viewAlignment: f32,\n baseReflectance: f32,\n exponent: f32\n) -> f32 {\n return baseReflectance + (1.0 - baseReflectance) \*\n pow(1.0 - clamp(viewAlignment, 0.0, 1.0), exponent);\n}\n\nfn opticalLighting\_getFilteredRoughness(normal: vec3\<f32>, roughness: f32) -> f32 {\n let normalDerivativeX = dpdx(normal);\n let normalDerivativeY = dpdy(normal);\n let normalVariance = dot(normalDerivativeX, normalDerivativeX) +\n dot(normalDerivativeY, normalDerivativeY);\n let kernelRoughnessSquared = min(2.0 \* normalVariance, 1.0);\n return clamp(sqrt(roughness \* roughness + kernelRoughnessSquared), 0.04, 1.0);\n}\n\nfn opticalLighting\_getMicrofacetSpecular(\n normal: vec3\<f32>,\n viewDirection: vec3\<f32>,\n lightDirection: vec3\<f32>,\n roughness: f32\n) -> f32 {\n let halfDirection = normalize(viewDirection + lightDirection);\n let normalAlignment = max(dot(normal, viewDirection), 0.001);\n let lightAlignment = max(dot(normal, lightDirection), 0.0);\n let halfAlignment = max(dot(normal, halfDirection), 0.0);\n let alpha = max(roughness \* roughness, 0.045);\n let alphaSquared = alpha \* alpha;\n let distributionDenominator = halfAlignment \* halfAlignment \* (alphaSquared - 1.0) + 1.0;\n let distribution = alphaSquared /\n max(3.14159265 \* distributionDenominator \* distributionDenominator, 0.001);\n let visibilityFactor = pow(roughness + 1.0, 2.0) \* 0.125;\n let viewVisibility = normalAlignment /\n (normalAlignment \* (1.0 - visibilityFactor) + visibilityFactor);\n let lightVisibility = lightAlignment /\n (lightAlignment \* (1.0 - visibilityFactor) + visibilityFactor);\n return distribution \* viewVisibility \* lightVisibility \* lightAlignment /\n max(4.0 \* normalAlignment \* lightAlignment, 0.001);\n}\n\nfn opticalLighting\_getKeyLight() -> vec3\<f32> {\n return normalize(vec3\<f32>(-0.45, 0.82, 0.34));\n}\n\nfn opticalLighting\_getFillLight() -> vec3\<f32> {\n return normalize(vec3\<f32>(0.62, 0.35, -0.7));\n}\n\nfn opticalLighting\_sampleEnvironment(\n reflectionDirection: vec3\<f32>,\n shadowColor: vec3\<f32>,\n highlightColor: vec3\<f32>,\n horizonStrength: f32\n) -> vec3\<f32> {\n let horizon = pow(1.0 - abs(reflectionDirection.y), 4.0);\n return mix(\n shadowColor,\n highlightColor,\n clamp(reflectionDirection.y \* 0.5 + 0.5 + horizon \* horizonStrength, 0.0, 1.0)\n );\n}\n"; }]

### fs[​](#fs "Direct link to fs")

> `readonly` **fs**: "layout(std140) uniform glassMaterialUniforms {\n vec2 viewportSize;\n float indexOfRefraction;\n float roughness;\n float dispersion;\n float thickness;\n float refractionStrength;\n float reflectionStrength;\n float fresnelStrength;\n float clearcoatStrength;\n float iridescenceStrength;\n float internalReflectionStrength;\n float transmissionStrength;\n} glassMaterial;\n\nuniform sampler2D glassSceneColorTexture;\n\nvec3 glassMaterial\_sampleTransmission(\n vec2 screenCoordinate,\n vec2 refractionOffset,\n vec2 dispersionOffset\n) {\n float refractedRed = texture(\n glassSceneColorTexture,\n clamp(screenCoordinate + refractionOffset + dispersionOffset, vec2(0.001), vec2(0.999))\n ).r;\n float refractedGreen = texture(\n glassSceneColorTexture,\n clamp(screenCoordinate + refractionOffset, vec2(0.001), vec2(0.999))\n ).g;\n float refractedBlue = texture(\n glassSceneColorTexture,\n clamp(screenCoordinate + refractionOffset - dispersionOffset, vec2(0.001), vec2(0.999))\n ).b;\n return vec3(refractedRed, refractedGreen, refractedBlue);\n}\n\nvec4 glassMaterial\_getColor(\n vec3 normal,\n vec3 worldPosition,\n vec4 baseColor,\n vec3 cameraPosition,\n vec4 fragmentPosition\n) {\n vec3 viewDirection = normalize(cameraPosition - worldPosition);\n vec3 normalFacingCamera = opticalLighting\_faceNormal(normalize(normal), viewDirection);\n float viewAlignment = clamp(dot(normalFacingCamera, viewDirection), 0.0, 1.0);\n float indexOfRefraction = max(glassMaterial.indexOfRefraction, 1.001);\n float baseReflectance = pow((indexOfRefraction - 1.0) / (indexOfRefraction + 1.0), 2.0);\n float fresnel = clamp(\n opticalLighting\_getFresnel(viewAlignment, baseReflectance, 5.0) \* glassMaterial.fresnelStrength,\n 0.0,\n 0.98\n );\n float thickness = glassMaterial.thickness \* mix(0.18, 1.0, sqrt(viewAlignment));\n vec3 refractionDirection = refract(-viewDirection, normalFacingCamera, 1.0 / indexOfRefraction);\n vec2 screenCoordinate = fragmentPosition.xy / glassMaterial.viewportSize;\n vec3 cameraUpAxis = abs(viewDirection.y) > 0.96\n ? vec3(0.0, 0.0, 1.0)\n : vec3(0.0, 1.0, 0.0);\n vec3 cameraRight = normalize(cross(cameraUpAxis, viewDirection));\n vec3 cameraUp = normalize(cross(viewDirection, cameraRight));\n float viewportAspect = glassMaterial.viewportSize.x / max(glassMaterial.viewportSize.y, 1.0);\n vec3 rayDeflection = refractionDirection + viewDirection;\n vec2 screenDeflection = vec2(\n dot(rayDeflection, cameraRight) / viewportAspect,\n dot(rayDeflection, cameraUp)\n );\n vec2 screenNormal = vec2(\n dot(normalFacingCamera, cameraRight) / viewportAspect,\n dot(normalFacingCamera, cameraUp)\n );\n float surfaceCurvature = sqrt(max(1.0 - viewAlignment \* viewAlignment, 0.0));\n vec2 refractionOffset = screenDeflection \* glassMaterial.thickness \*\n glassMaterial.refractionStrength \* mix(0.085, 0.22, surfaceCurvature);\n float dispersionHalfSpread = (indexOfRefraction - 1.0) \* 0.025 \*\n max(glassMaterial.dispersion, 0.0);\n float redIndexOfRefraction = max(indexOfRefraction - dispersionHalfSpread, 1.001);\n float blueIndexOfRefraction = indexOfRefraction + dispersionHalfSpread;\n vec3 redRefractionDirection = refract(\n -viewDirection,\n normalFacingCamera,\n 1.0 / redIndexOfRefraction\n );\n vec3 blueRefractionDirection = refract(\n -viewDirection,\n normalFacingCamera,\n 1.0 / blueIndexOfRefraction\n );\n vec3 spectralDeflection = (redRefractionDirection - blueRefractionDirection) \* 0.5;\n vec2 dispersionOffset = vec2(\n dot(spectralDeflection, cameraRight) / viewportAspect,\n dot(spectralDeflection, cameraUp)\n ) \* glassMaterial.thickness \* glassMaterial.refractionStrength \*\n mix(0.085, 0.22, surfaceCurvature);\n vec2 blurOffset = vec2(-screenNormal.y, screenNormal.x) \*\n glassMaterial.roughness \* glassMaterial.thickness \* 0.018;\n vec3 centralTransmission = glassMaterial\_sampleTransmission(\n screenCoordinate,\n refractionOffset,\n dispersionOffset\n );\n float roughnessBlend = smoothstep(0.04, 0.72, glassMaterial.roughness);\n vec3 softenedTransmission = centralTransmission;\n if (glassMaterial.roughness > 0.16) {\n vec3 blurredForward = texture(\n glassSceneColorTexture,\n clamp(screenCoordinate + refractionOffset + blurOffset, vec2(0.001), vec2(0.999))\n ).rgb;\n vec3 blurredBackward = texture(\n glassSceneColorTexture,\n clamp(screenCoordinate + refractionOffset - blurOffset, vec2(0.001), vec2(0.999))\n ).rgb;\n softenedTransmission = (blurredForward + blurredBackward) \* 0.5;\n }\n vec3 absorption = exp(-(vec3(0.075, 0.045, 0.022) +\n (1.0 - baseColor.rgb) \* 0.24) \* thickness);\n float transmissionFactor = clamp(glassMaterial.transmissionStrength, 0.0, 1.0);\n vec3 transmittedColor = mix(centralTransmission, softenedTransmission, roughnessBlend) \*\n absorption \* transmissionFactor;\n vec3 reflectionDirection = reflect(-viewDirection, normalFacingCamera);\n vec3 environmentColor = opticalLighting\_sampleEnvironment(\n reflectionDirection,\n vec3(0.035, 0.065, 0.12),\n vec3(0.38, 0.57, 0.82),\n 0.28\n );\n float filteredRoughness = opticalLighting\_getFilteredRoughness(\n normalFacingCamera,\n glassMaterial.roughness\n );\n float keySpecular = opticalLighting\_getMicrofacetSpecular(\n normalFacingCamera,\n viewDirection,\n opticalLighting\_getKeyLight(),\n filteredRoughness\n );\n float fillSpecular = opticalLighting\_getMicrofacetSpecular(\n normalFacingCamera,\n viewDirection,\n opticalLighting\_getFillLight(),\n min(filteredRoughness + 0.14, 1.0)\n );\n float clearcoat = opticalLighting\_getMicrofacetSpecular(\n normalFacingCamera,\n viewDirection,\n normalize(vec3(-0.24, 0.92, 0.31)),\n opticalLighting\_getFilteredRoughness(normalFacingCamera, 0.075)\n ) \* glassMaterial.clearcoatStrength;\n float clearcoatFresnel = opticalLighting\_getFresnel(viewAlignment, 0.04, 5.0) \*\n clamp(glassMaterial.clearcoatStrength, 0.0, 1.0);\n float baseLayerEnergy = 1.0 - clearcoatFresnel;\n float rim = pow(1.0 - viewAlignment, 2.25);\n float innerRim = pow(1.0 - viewAlignment, 2.8) \* pow(viewAlignment, 0.35);\n vec3 internalDirection = reflect(refractionDirection, -normalFacingCamera);\n vec3 internalReflection = opticalLighting\_sampleEnvironment(\n internalDirection,\n vec3(0.045, 0.07, 0.12),\n vec3(0.24, 0.48, 0.78),\n 0.42\n ) \* innerRim \* glassMaterial.internalReflectionStrength;\n float interferencePhase = glassMaterial.thickness \* (1.0 - viewAlignment) \* 12.0;\n vec3 iridescence = (vec3(0.5) + vec3(0.5) \* cos(\n vec3(interferencePhase) + vec3(0.0, 2.094, 4.189)\n )) \* rim \* glassMaterial.iridescenceStrength;\n float studioRibbon = pow(\n max(dot(reflectionDirection, normalize(vec3(-0.3, 0.86, 0.42))), 0.0),\n mix(52.0, 16.0, glassMaterial.roughness)\n );\n vec3 glassBody = baseColor.rgb \* (0.022 + viewAlignment \* 0.065) +\n environmentColor \* viewAlignment \* 0.055;\n vec3 reflection = (\n environmentColor \* (fresnel + rim \* 0.65) + baseColor.rgb \* rim \* 0.32 +\n vec3(1.0, 0.96, 0.88) \* min(keySpecular, 3.0) \* 0.34 +\n vec3(0.34, 0.66, 1.0) \* min(fillSpecular, 2.0) \* 0.24 +\n vec3(0.82, 0.9, 1.0) \* studioRibbon \* 0.32 +\n internalReflection + iridescence + glassBody\n ) \* glassMaterial.reflectionStrength \* baseLayerEnergy;\n vec3 clearcoatEnvironment = environmentColor \* clearcoatFresnel;\n vec3 clearcoatSpecular = vec3(1.0, 0.97, 0.9) \* min(clearcoat, 3.0) \* 0.26;\n vec3 clearcoatReflection = (clearcoatEnvironment + clearcoatSpecular) \*\n glassMaterial.reflectionStrength;\n vec3 color = transmittedColor \* (1.0 - fresnel) \* baseLayerEnergy +\n reflection + clearcoatReflection;\n float transmissionCoverage = mix(\n 0.32,\n 0.66,\n smoothstep(0.12, 0.95, glassMaterial.refractionStrength)\n );\n float opacity = clamp(\n transmissionCoverage + fresnel \* 0.28 + rim \* 0.19 +\n min(keySpecular + fillSpecular + clearcoat, 2.0) \* 0.07,\n 0.16,\n 0.94\n );\n return vec4(color, opacity);\n}\n\n#ifdef LUMA\_OPTICAL\_POINT\_LIGHTS\nvec3 opticalPointLights\_getColor(vec3 normal, vec3 worldPosition, vec3 cameraPosition);\nvec3 opticalPointLights\_getSpecularColor(\n vec3 normal,\n vec3 worldPosition,\n vec3 cameraPosition,\n float roughness\n);\n\nvec4 glassMaterial\_getIlluminatedColor(\n vec3 normal,\n vec3 worldPosition,\n vec4 baseColor,\n vec3 cameraPosition,\n vec4 fragmentPosition\n) {\n vec4 glassColor = glassMaterial\_getColor(\n normal,\n worldPosition,\n baseColor,\n cameraPosition,\n fragmentPosition\n );\n vec3 pointLightColor = opticalPointLights\_getSpecularColor(\n normal,\n worldPosition,\n cameraPosition,\n glassMaterial.roughness\n );\n return vec4(\n glassColor.rgb + pointLightColor \* glassMaterial.reflectionStrength,\n glassColor.a\n );\n}\n#endif\n" = `GLASS_MATERIAL_GLSL`

### getUniforms[​](#getuniforms "Direct link to getUniforms")

> `readonly` **getUniforms**: (`props`, `previousUniforms?`) => `Partial`<[`GlassMaterialUniforms`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/GlassMaterialUniforms.md) & [`GlassMaterialBindings`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/GlassMaterialBindings.md)> = `getGlassMaterialUniforms`

#### Parameters[​](#parameters "Direct link to Parameters")

##### props?[​](#props "Direct link to props?")

`Partial`<[`GlassMaterialProps`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/GlassMaterialProps.md)> = `{}`

##### previousUniforms?[​](#previousuniforms "Direct link to previousUniforms?")

[`GlassMaterialUniforms`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/GlassMaterialUniforms.md)

#### Returns[​](#returns "Direct link to Returns")

`Partial`<[`GlassMaterialUniforms`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/GlassMaterialUniforms.md) & [`GlassMaterialBindings`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/GlassMaterialBindings.md)>

### name[​](#name "Direct link to name")

> `readonly` **name**: `"glassMaterial"` = `'glassMaterial'`

### source[​](#source "Direct link to source")

> `readonly` **source**: "struct GlassMaterialUniforms {\n viewportSize: vec2\<f32>,\n indexOfRefraction: f32,\n roughness: f32,\n dispersion: f32,\n thickness: f32,\n refractionStrength: f32,\n reflectionStrength: f32,\n fresnelStrength: f32,\n clearcoatStrength: f32,\n iridescenceStrength: f32,\n internalReflectionStrength: f32,\n transmissionStrength: f32,\n};\n\n\@group(0) @binding(auto) var\<uniform> glassMaterial: GlassMaterialUniforms;\n\@group(0) @binding(auto) var glassSceneColorTexture: texture\_2d\<f32>;\n\@group(0) @binding(auto) var glassSceneColorTextureSampler: sampler;\n\nfn glassMaterial\_sampleTransmission(\n screenCoordinate: vec2\<f32>,\n refractionOffset: vec2\<f32>,\n dispersionOffset: vec2\<f32>\n) -> vec3\<f32> {\n let refractedRed = textureSampleLevel(\n glassSceneColorTexture,\n glassSceneColorTextureSampler,\n clamp(screenCoordinate + refractionOffset + dispersionOffset, vec2\<f32>(0.001), vec2\<f32>(0.999)),\n 0.0\n ).r;\n let refractedGreen = textureSampleLevel(\n glassSceneColorTexture,\n glassSceneColorTextureSampler,\n clamp(screenCoordinate + refractionOffset, vec2\<f32>(0.001), vec2\<f32>(0.999)),\n 0.0\n ).g;\n let refractedBlue = textureSampleLevel(\n glassSceneColorTexture,\n glassSceneColorTextureSampler,\n clamp(screenCoordinate + refractionOffset - dispersionOffset, vec2\<f32>(0.001), vec2\<f32>(0.999)),\n 0.0\n ).b;\n return vec3\<f32>(refractedRed, refractedGreen, refractedBlue);\n}\n\nfn glassMaterial\_getColor(\n normal: vec3\<f32>,\n worldPosition: vec3\<f32>,\n baseColor: vec4\<f32>,\n cameraPosition: vec3\<f32>,\n fragmentPosition: vec4\<f32>\n) -> vec4\<f32> {\n let viewDirection = normalize(cameraPosition - worldPosition);\n let normalFacingCamera = opticalLighting\_faceNormal(normalize(normal), viewDirection);\n let viewAlignment = clamp(dot(normalFacingCamera, viewDirection), 0.0, 1.0);\n let indexOfRefraction = max(glassMaterial.indexOfRefraction, 1.001);\n let baseReflectance = pow((indexOfRefraction - 1.0) / (indexOfRefraction + 1.0), 2.0);\n let fresnel = clamp(\n opticalLighting\_getFresnel(viewAlignment, baseReflectance, 5.0) \* glassMaterial.fresnelStrength,\n 0.0,\n 0.98\n );\n let thickness = glassMaterial.thickness \* mix(0.18, 1.0, sqrt(viewAlignment));\n let refractionDirection = refract(-viewDirection, normalFacingCamera, 1.0 / indexOfRefraction);\n let screenCoordinate = fragmentPosition.xy / glassMaterial.viewportSize;\n let cameraUpAxis = select(\n vec3\<f32>(0.0, 1.0, 0.0),\n vec3\<f32>(0.0, 0.0, 1.0),\n abs(viewDirection.y) > 0.96\n );\n let cameraRight = normalize(cross(cameraUpAxis, viewDirection));\n let cameraUp = normalize(cross(viewDirection, cameraRight));\n let viewportAspect = glassMaterial.viewportSize.x / max(glassMaterial.viewportSize.y, 1.0);\n let rayDeflection = refractionDirection + viewDirection;\n let screenDeflection = vec2\<f32>(\n dot(rayDeflection, cameraRight) / viewportAspect,\n -dot(rayDeflection, cameraUp)\n );\n let screenNormal = vec2\<f32>(\n dot(normalFacingCamera, cameraRight) / viewportAspect,\n -dot(normalFacingCamera, cameraUp)\n );\n let surfaceCurvature = sqrt(max(1.0 - viewAlignment \* viewAlignment, 0.0));\n let refractionOffset = screenDeflection \* glassMaterial.thickness \*\n glassMaterial.refractionStrength \* mix(0.085, 0.22, surfaceCurvature);\n let dispersionHalfSpread = (indexOfRefraction - 1.0) \* 0.025 \*\n max(glassMaterial.dispersion, 0.0);\n let redIndexOfRefraction = max(indexOfRefraction - dispersionHalfSpread, 1.001);\n let blueIndexOfRefraction = indexOfRefraction + dispersionHalfSpread;\n let redRefractionDirection = refract(\n -viewDirection,\n normalFacingCamera,\n 1.0 / redIndexOfRefraction\n );\n let blueRefractionDirection = refract(\n -viewDirection,\n normalFacingCamera,\n 1.0 / blueIndexOfRefraction\n );\n let spectralDeflection = (redRefractionDirection - blueRefractionDirection) \* 0.5;\n let dispersionOffset = vec2\<f32>(\n dot(spectralDeflection, cameraRight) / viewportAspect,\n -dot(spectralDeflection, cameraUp)\n ) \* glassMaterial.thickness \* glassMaterial.refractionStrength \*\n mix(0.085, 0.22, surfaceCurvature);\n let blurOffset = vec2\<f32>(-screenNormal.y, screenNormal.x) \*\n glassMaterial.roughness \* glassMaterial.thickness \* 0.018;\n let centralTransmission = glassMaterial\_sampleTransmission(\n screenCoordinate,\n refractionOffset,\n dispersionOffset\n );\n let roughnessBlend = smoothstep(0.04, 0.72, glassMaterial.roughness);\n var softenedTransmission = centralTransmission;\n if (glassMaterial.roughness > 0.16) {\n let blurredForward = textureSampleLevel(\n glassSceneColorTexture,\n glassSceneColorTextureSampler,\n clamp(screenCoordinate + refractionOffset + blurOffset, vec2\<f32>(0.001), vec2\<f32>(0.999)),\n 0.0\n ).rgb;\n let blurredBackward = textureSampleLevel(\n glassSceneColorTexture,\n glassSceneColorTextureSampler,\n clamp(screenCoordinate + refractionOffset - blurOffset, vec2\<f32>(0.001), vec2\<f32>(0.999)),\n 0.0\n ).rgb;\n softenedTransmission = (blurredForward + blurredBackward) \* 0.5;\n }\n let absorption = exp(-(vec3\<f32>(0.075, 0.045, 0.022) +\n (1.0 - baseColor.rgb) \* 0.24) \* thickness);\n let transmissionFactor = clamp(glassMaterial.transmissionStrength, 0.0, 1.0);\n let transmittedColor = mix(centralTransmission, softenedTransmission, roughnessBlend) \*\n absorption \* transmissionFactor;\n let reflectionDirection = reflect(-viewDirection, normalFacingCamera);\n let environmentColor = opticalLighting\_sampleEnvironment(\n reflectionDirection,\n vec3\<f32>(0.035, 0.065, 0.12),\n vec3\<f32>(0.38, 0.57, 0.82),\n 0.28\n );\n let filteredRoughness = opticalLighting\_getFilteredRoughness(\n normalFacingCamera,\n glassMaterial.roughness\n );\n let keySpecular = opticalLighting\_getMicrofacetSpecular(\n normalFacingCamera,\n viewDirection,\n opticalLighting\_getKeyLight(),\n filteredRoughness\n );\n let fillSpecular = opticalLighting\_getMicrofacetSpecular(\n normalFacingCamera,\n viewDirection,\n opticalLighting\_getFillLight(),\n min(filteredRoughness + 0.14, 1.0)\n );\n let clearcoat = opticalLighting\_getMicrofacetSpecular(\n normalFacingCamera,\n viewDirection,\n normalize(vec3\<f32>(-0.24, 0.92, 0.31)),\n opticalLighting\_getFilteredRoughness(normalFacingCamera, 0.075)\n ) \* glassMaterial.clearcoatStrength;\n let clearcoatFresnel = opticalLighting\_getFresnel(viewAlignment, 0.04, 5.0) \*\n clamp(glassMaterial.clearcoatStrength, 0.0, 1.0);\n let baseLayerEnergy = 1.0 - clearcoatFresnel;\n let rim = pow(1.0 - viewAlignment, 2.25);\n let innerRim = pow(1.0 - viewAlignment, 2.8) \* pow(viewAlignment, 0.35);\n let internalDirection = reflect(refractionDirection, -normalFacingCamera);\n let internalReflection = opticalLighting\_sampleEnvironment(\n internalDirection,\n vec3\<f32>(0.045, 0.07, 0.12),\n vec3\<f32>(0.24, 0.48, 0.78),\n 0.42\n ) \* innerRim \* glassMaterial.internalReflectionStrength;\n let interferencePhase = glassMaterial.thickness \* (1.0 - viewAlignment) \* 12.0;\n let iridescence = (vec3\<f32>(0.5) + vec3\<f32>(0.5) \* cos(\n vec3\<f32>(interferencePhase) + vec3\<f32>(0.0, 2.094, 4.189)\n )) \* rim \* glassMaterial.iridescenceStrength;\n let studioRibbon = pow(\n max(dot(reflectionDirection, normalize(vec3\<f32>(-0.3, 0.86, 0.42))), 0.0),\n mix(52.0, 16.0, glassMaterial.roughness)\n );\n let glassBody = baseColor.rgb \* (0.022 + viewAlignment \* 0.065) +\n environmentColor \* viewAlignment \* 0.055;\n let reflection = (\n environmentColor \* (fresnel + rim \* 0.65) + baseColor.rgb \* rim \* 0.32 +\n vec3\<f32>(1.0, 0.96, 0.88) \* min(keySpecular, 3.0) \* 0.34 +\n vec3\<f32>(0.34, 0.66, 1.0) \* min(fillSpecular, 2.0) \* 0.24 +\n vec3\<f32>(0.82, 0.9, 1.0) \* studioRibbon \* 0.32 +\n internalReflection + iridescence + glassBody\n ) \* glassMaterial.reflectionStrength \* baseLayerEnergy;\n let clearcoatEnvironment = environmentColor \* clearcoatFresnel;\n let clearcoatSpecular = vec3\<f32>(1.0, 0.97, 0.9) \* min(clearcoat, 3.0) \* 0.26;\n let clearcoatReflection = (clearcoatEnvironment + clearcoatSpecular) \*\n glassMaterial.reflectionStrength;\n let color = transmittedColor \* (1.0 - fresnel) \* baseLayerEnergy +\n reflection + clearcoatReflection;\n let transmissionCoverage = mix(\n 0.32,\n 0.66,\n smoothstep(0.12, 0.95, glassMaterial.refractionStrength)\n );\n let opacity = clamp(\n transmissionCoverage + fresnel \* 0.28 + rim \* 0.19 +\n min(keySpecular + fillSpecular + clearcoat, 2.0) \* 0.07,\n 0.16,\n 0.94\n );\n return vec4\<f32>(color, opacity);\n}\n\n#ifdef LUMA\_OPTICAL\_POINT\_LIGHTS\nfn glassMaterial\_getIlluminatedColor(\n normal: vec3\<f32>,\n worldPosition: vec3\<f32>,\n baseColor: vec4\<f32>,\n cameraPosition: vec3\<f32>,\n fragmentPosition: vec4\<f32>\n) -> vec4\<f32> {\n let glassColor = glassMaterial\_getColor(\n normal,\n worldPosition,\n baseColor,\n cameraPosition,\n fragmentPosition\n );\n let pointLightColor = opticalPointLights\_getSpecularColor(\n normal,\n worldPosition,\n cameraPosition,\n glassMaterial.roughness\n );\n return vec4\<f32>(\n glassColor.rgb + pointLightColor \* glassMaterial.reflectionStrength,\n glassColor.a\n );\n}\n#endif\n" = `GLASS_MATERIAL_WGSL`

### uniformTypes[​](#uniformtypes "Direct link to uniformTypes")

> `readonly` **uniformTypes**: `object`

#### uniformTypes.clearcoatStrength[​](#uniformtypesclearcoatstrength "Direct link to uniformTypes.clearcoatStrength")

> `readonly` **clearcoatStrength**: `"f32"` = `'f32'`

#### uniformTypes.dispersion[​](#uniformtypesdispersion "Direct link to uniformTypes.dispersion")

> `readonly` **dispersion**: `"f32"` = `'f32'`

#### uniformTypes.fresnelStrength[​](#uniformtypesfresnelstrength "Direct link to uniformTypes.fresnelStrength")

> `readonly` **fresnelStrength**: `"f32"` = `'f32'`

#### uniformTypes.indexOfRefraction[​](#uniformtypesindexofrefraction "Direct link to uniformTypes.indexOfRefraction")

> `readonly` **indexOfRefraction**: `"f32"` = `'f32'`

#### uniformTypes.internalReflectionStrength[​](#uniformtypesinternalreflectionstrength "Direct link to uniformTypes.internalReflectionStrength")

> `readonly` **internalReflectionStrength**: `"f32"` = `'f32'`

#### uniformTypes.iridescenceStrength[​](#uniformtypesiridescencestrength "Direct link to uniformTypes.iridescenceStrength")

> `readonly` **iridescenceStrength**: `"f32"` = `'f32'`

#### uniformTypes.reflectionStrength[​](#uniformtypesreflectionstrength "Direct link to uniformTypes.reflectionStrength")

> `readonly` **reflectionStrength**: `"f32"` = `'f32'`

#### uniformTypes.refractionStrength[​](#uniformtypesrefractionstrength "Direct link to uniformTypes.refractionStrength")

> `readonly` **refractionStrength**: `"f32"` = `'f32'`

#### uniformTypes.roughness[​](#uniformtypesroughness "Direct link to uniformTypes.roughness")

> `readonly` **roughness**: `"f32"` = `'f32'`

#### uniformTypes.thickness[​](#uniformtypesthickness "Direct link to uniformTypes.thickness")

> `readonly` **thickness**: `"f32"` = `'f32'`

#### uniformTypes.transmissionStrength[​](#uniformtypestransmissionstrength "Direct link to uniformTypes.transmissionStrength")

> `readonly` **transmissionStrength**: `"f32"` = `'f32'`

#### uniformTypes.viewportSize[​](#uniformtypesviewportsize "Direct link to uniformTypes.viewportSize")

> `readonly` **viewportSize**: `"vec2<f32>"` = `'vec2<f32>'`
