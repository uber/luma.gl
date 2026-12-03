# Variable: reflectiveMaterial

> `const` **reflectiveMaterial**: `object`

Defined in: [modules/engine/src/materials/reflective-material.ts:190](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/materials/reflective-material.ts#L190)

Portable glossy surface shading with Fresnel edges and key/fill specular highlights.

## Type Declaration[​](#type-declaration "Direct link to Type Declaration")

### defaultUniforms[​](#defaultuniforms "Direct link to defaultUniforms")

> `readonly` **defaultUniforms**: `object`

#### defaultUniforms.opacityScale[​](#defaultuniformsopacityscale "Direct link to defaultUniforms.opacityScale")

> `readonly` **opacityScale**: `1` = `1`

#### defaultUniforms.reflectionStrength[​](#defaultuniformsreflectionstrength "Direct link to defaultUniforms.reflectionStrength")

> `readonly` **reflectionStrength**: `0.32` = `0.32`

#### defaultUniforms.roughness[​](#defaultuniformsroughness "Direct link to defaultUniforms.roughness")

> `readonly` **roughness**: `0.62` = `0.62`

#### defaultUniforms.specularStrength[​](#defaultuniformsspecularstrength "Direct link to defaultUniforms.specularStrength")

> `readonly` **specularStrength**: `0.42` = `0.42`

### dependencies[​](#dependencies "Direct link to dependencies")

> `readonly` **dependencies**: \[{ `fs`: "vec3 opticalLighting\_faceNormal(vec3 normal, vec3 viewDirection) {\n return dot(normal, viewDirection) >= 0.0 ? normal : -normal;\n}\n\nfloat opticalLighting\_getFresnel(float viewAlignment, float baseReflectance, float exponent) {\n return baseReflectance + (1.0 - baseReflectance) \*\n pow(1.0 - clamp(viewAlignment, 0.0, 1.0), exponent);\n}\n\nfloat opticalLighting\_getFilteredRoughness(vec3 normal, float roughness) {\n vec3 normalDerivativeX = dFdx(normal);\n vec3 normalDerivativeY = dFdy(normal);\n float normalVariance = dot(normalDerivativeX, normalDerivativeX) +\n dot(normalDerivativeY, normalDerivativeY);\n float kernelRoughnessSquared = min(2.0 \* normalVariance, 1.0);\n return clamp(sqrt(roughness \* roughness + kernelRoughnessSquared), 0.04, 1.0);\n}\n\nfloat opticalLighting\_getMicrofacetSpecular(\n vec3 normal,\n vec3 viewDirection,\n vec3 lightDirection,\n float roughness\n) {\n vec3 halfDirection = normalize(viewDirection + lightDirection);\n float normalAlignment = max(dot(normal, viewDirection), 0.001);\n float lightAlignment = max(dot(normal, lightDirection), 0.0);\n float halfAlignment = max(dot(normal, halfDirection), 0.0);\n float alpha = max(roughness \* roughness, 0.045);\n float alphaSquared = alpha \* alpha;\n float distributionDenominator = halfAlignment \* halfAlignment \* (alphaSquared - 1.0) + 1.0;\n float distribution = alphaSquared /\n max(3.14159265 \* distributionDenominator \* distributionDenominator, 0.001);\n float visibilityFactor = pow(roughness + 1.0, 2.0) \* 0.125;\n float viewVisibility = normalAlignment /\n (normalAlignment \* (1.0 - visibilityFactor) + visibilityFactor);\n float lightVisibility = lightAlignment /\n (lightAlignment \* (1.0 - visibilityFactor) + visibilityFactor);\n return distribution \* viewVisibility \* lightVisibility \* lightAlignment /\n max(4.0 \* normalAlignment \* lightAlignment, 0.001);\n}\n\nvec3 opticalLighting\_getKeyLight() {\n return normalize(vec3(-0.45, 0.82, 0.34));\n}\n\nvec3 opticalLighting\_getFillLight() {\n return normalize(vec3(0.62, 0.35, -0.7));\n}\n\nvec3 opticalLighting\_sampleEnvironment(\n vec3 reflectionDirection,\n vec3 shadowColor,\n vec3 highlightColor,\n float horizonStrength\n) {\n float horizon = pow(1.0 - abs(reflectionDirection.y), 4.0);\n return mix(\n shadowColor,\n highlightColor,\n clamp(reflectionDirection.y \* 0.5 + 0.5 + horizon \* horizonStrength, 0.0, 1.0)\n );\n}\n"; `name`: `"opticalLighting"`; `source`: "fn opticalLighting\_faceNormal(normal: vec3\<f32>, viewDirection: vec3\<f32>) -> vec3\<f32> {\n return select(-normal, normal, dot(normal, viewDirection) >= 0.0);\n}\n\nfn opticalLighting\_getFresnel(\n viewAlignment: f32,\n baseReflectance: f32,\n exponent: f32\n) -> f32 {\n return baseReflectance + (1.0 - baseReflectance) \*\n pow(1.0 - clamp(viewAlignment, 0.0, 1.0), exponent);\n}\n\nfn opticalLighting\_getFilteredRoughness(normal: vec3\<f32>, roughness: f32) -> f32 {\n let normalDerivativeX = dpdx(normal);\n let normalDerivativeY = dpdy(normal);\n let normalVariance = dot(normalDerivativeX, normalDerivativeX) +\n dot(normalDerivativeY, normalDerivativeY);\n let kernelRoughnessSquared = min(2.0 \* normalVariance, 1.0);\n return clamp(sqrt(roughness \* roughness + kernelRoughnessSquared), 0.04, 1.0);\n}\n\nfn opticalLighting\_getMicrofacetSpecular(\n normal: vec3\<f32>,\n viewDirection: vec3\<f32>,\n lightDirection: vec3\<f32>,\n roughness: f32\n) -> f32 {\n let halfDirection = normalize(viewDirection + lightDirection);\n let normalAlignment = max(dot(normal, viewDirection), 0.001);\n let lightAlignment = max(dot(normal, lightDirection), 0.0);\n let halfAlignment = max(dot(normal, halfDirection), 0.0);\n let alpha = max(roughness \* roughness, 0.045);\n let alphaSquared = alpha \* alpha;\n let distributionDenominator = halfAlignment \* halfAlignment \* (alphaSquared - 1.0) + 1.0;\n let distribution = alphaSquared /\n max(3.14159265 \* distributionDenominator \* distributionDenominator, 0.001);\n let visibilityFactor = pow(roughness + 1.0, 2.0) \* 0.125;\n let viewVisibility = normalAlignment /\n (normalAlignment \* (1.0 - visibilityFactor) + visibilityFactor);\n let lightVisibility = lightAlignment /\n (lightAlignment \* (1.0 - visibilityFactor) + visibilityFactor);\n return distribution \* viewVisibility \* lightVisibility \* lightAlignment /\n max(4.0 \* normalAlignment \* lightAlignment, 0.001);\n}\n\nfn opticalLighting\_getKeyLight() -> vec3\<f32> {\n return normalize(vec3\<f32>(-0.45, 0.82, 0.34));\n}\n\nfn opticalLighting\_getFillLight() -> vec3\<f32> {\n return normalize(vec3\<f32>(0.62, 0.35, -0.7));\n}\n\nfn opticalLighting\_sampleEnvironment(\n reflectionDirection: vec3\<f32>,\n shadowColor: vec3\<f32>,\n highlightColor: vec3\<f32>,\n horizonStrength: f32\n) -> vec3\<f32> {\n let horizon = pow(1.0 - abs(reflectionDirection.y), 4.0);\n return mix(\n shadowColor,\n highlightColor,\n clamp(reflectionDirection.y \* 0.5 + 0.5 + horizon \* horizonStrength, 0.0, 1.0)\n );\n}\n"; }]

### fs[​](#fs "Direct link to fs")

> `readonly` **fs**: "layout(std140) uniform reflectiveMaterialUniforms {\n float roughness;\n float reflectionStrength;\n float specularStrength;\n float opacityScale;\n} reflectiveMaterial;\n\nvec4 reflectiveMaterial\_getColor(\n vec3 normal,\n vec3 worldPosition,\n vec4 baseColor,\n vec3 cameraPosition\n) {\n vec3 viewDirection = normalize(cameraPosition - worldPosition);\n vec3 normalFacingCamera = opticalLighting\_faceNormal(normalize(normal), viewDirection);\n float viewAlignment = clamp(dot(normalFacingCamera, viewDirection), 0.0, 1.0);\n float fresnel = opticalLighting\_getFresnel(viewAlignment, 0.08, 4.0);\n vec3 keyLight = opticalLighting\_getKeyLight();\n vec3 fillLight = opticalLighting\_getFillLight();\n vec3 keyHalfVector = normalize(keyLight + viewDirection);\n vec3 fillHalfVector = normalize(fillLight + viewDirection);\n float diffuse = 0.36 + 0.64 \* max(dot(normalFacingCamera, keyLight), 0.0);\n float filteredRoughness = opticalLighting\_getFilteredRoughness(\n normalFacingCamera,\n reflectiveMaterial.roughness\n );\n float specularExponent = mix(96.0, 12.0, filteredRoughness);\n float keySpecular = pow(max(dot(normalFacingCamera, keyHalfVector), 0.0), specularExponent);\n float fillSpecular = pow(\n max(dot(normalFacingCamera, fillHalfVector), 0.0),\n specularExponent \* 0.545\n );\n vec3 reflectionDirection = reflect(-viewDirection, normalFacingCamera);\n vec3 reflectedColor = opticalLighting\_sampleEnvironment(\n reflectionDirection,\n vec3(0.08, 0.14, 0.25),\n vec3(0.52, 0.7, 0.95),\n 0.0\n );\n vec3 color = baseColor.rgb \* diffuse +\n reflectedColor \* fresnel \* reflectiveMaterial.reflectionStrength +\n vec3(1.0, 0.94, 0.8) \* keySpecular \* reflectiveMaterial.specularStrength +\n vec3(0.4, 0.67, 1.0) \* fillSpecular \* reflectiveMaterial.specularStrength \* 0.524;\n float opacity = clamp(\n baseColor.a \* reflectiveMaterial.opacityScale \*\n (0.85 + fresnel \* 0.2 + (keySpecular + fillSpecular) \* 0.35),\n 0.0,\n 1.0\n );\n return vec4(color, opacity);\n}\n\n#ifdef LUMA\_OPTICAL\_POINT\_LIGHTS\nvec3 opticalPointLights\_getColor(vec3 normal, vec3 worldPosition, vec3 cameraPosition);\n\nvec4 reflectiveMaterial\_getIlluminatedColor(\n vec3 normal,\n vec3 worldPosition,\n vec4 baseColor,\n vec3 cameraPosition\n) {\n vec4 reflectedColor = reflectiveMaterial\_getColor(\n normal,\n worldPosition,\n baseColor,\n cameraPosition\n );\n vec3 pointLightColor = opticalPointLights\_getColor(normal, worldPosition, cameraPosition);\n return vec4(\n reflectedColor.rgb + pointLightColor \* reflectiveMaterial.specularStrength,\n reflectedColor.a\n );\n}\n#endif\n" = `REFLECTIVE_MATERIAL_GLSL`

### getUniforms[​](#getuniforms "Direct link to getUniforms")

> `readonly` **getUniforms**: (`props`, `previousUniforms?`) => [`ReflectiveMaterialUniforms`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/ReflectiveMaterialUniforms.md) = `getReflectiveMaterialUniforms`

#### Parameters[​](#parameters "Direct link to Parameters")

##### props?[​](#props "Direct link to props?")

`Partial`<[`ReflectiveMaterialProps`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/ReflectiveMaterialProps.md)> = `{}`

##### previousUniforms?[​](#previousuniforms "Direct link to previousUniforms?")

`Required`<[`ReflectiveMaterialProps`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/ReflectiveMaterialProps.md)>

#### Returns[​](#returns "Direct link to Returns")

[`ReflectiveMaterialUniforms`](https://luma.gl/next/docs/api-reference/generated/engine/materials/type-aliases/ReflectiveMaterialUniforms.md)

### name[​](#name "Direct link to name")

> `readonly` **name**: `"reflectiveMaterial"` = `'reflectiveMaterial'`

### source[​](#source "Direct link to source")

> `readonly` **source**: "struct ReflectiveMaterialUniforms {\n roughness: f32,\n reflectionStrength: f32,\n specularStrength: f32,\n opacityScale: f32,\n};\n\n\@group(0) @binding(auto) var\<uniform> reflectiveMaterial: ReflectiveMaterialUniforms;\n\nfn reflectiveMaterial\_getColor(\n normal: vec3\<f32>,\n worldPosition: vec3\<f32>,\n baseColor: vec4\<f32>,\n cameraPosition: vec3\<f32>\n) -> vec4\<f32> {\n let viewDirection = normalize(cameraPosition - worldPosition);\n let normalFacingCamera = opticalLighting\_faceNormal(normalize(normal), viewDirection);\n let viewAlignment = clamp(dot(normalFacingCamera, viewDirection), 0.0, 1.0);\n let fresnel = opticalLighting\_getFresnel(viewAlignment, 0.08, 4.0);\n let keyLight = opticalLighting\_getKeyLight();\n let fillLight = opticalLighting\_getFillLight();\n let keyHalfVector = normalize(keyLight + viewDirection);\n let fillHalfVector = normalize(fillLight + viewDirection);\n let diffuse = 0.36 + 0.64 \* max(dot(normalFacingCamera, keyLight), 0.0);\n let filteredRoughness = opticalLighting\_getFilteredRoughness(\n normalFacingCamera,\n reflectiveMaterial.roughness\n );\n let specularExponent = mix(96.0, 12.0, filteredRoughness);\n let keySpecular = pow(max(dot(normalFacingCamera, keyHalfVector), 0.0), specularExponent);\n let fillSpecular = pow(\n max(dot(normalFacingCamera, fillHalfVector), 0.0),\n specularExponent \* 0.545\n );\n let reflectionDirection = reflect(-viewDirection, normalFacingCamera);\n let reflectedColor = opticalLighting\_sampleEnvironment(\n reflectionDirection,\n vec3\<f32>(0.08, 0.14, 0.25),\n vec3\<f32>(0.52, 0.7, 0.95),\n 0.0\n );\n let color = baseColor.rgb \* diffuse +\n reflectedColor \* fresnel \* reflectiveMaterial.reflectionStrength +\n vec3\<f32>(1.0, 0.94, 0.8) \* keySpecular \* reflectiveMaterial.specularStrength +\n vec3\<f32>(0.4, 0.67, 1.0) \* fillSpecular \* reflectiveMaterial.specularStrength \* 0.524;\n let opacity = clamp(\n baseColor.a \* reflectiveMaterial.opacityScale \*\n (0.85 + fresnel \* 0.2 + (keySpecular + fillSpecular) \* 0.35),\n 0.0,\n 1.0\n );\n return vec4\<f32>(color, opacity);\n}\n\n#ifdef LUMA\_OPTICAL\_POINT\_LIGHTS\nfn reflectiveMaterial\_getIlluminatedColor(\n normal: vec3\<f32>,\n worldPosition: vec3\<f32>,\n baseColor: vec4\<f32>,\n cameraPosition: vec3\<f32>\n) -> vec4\<f32> {\n let reflectedColor = reflectiveMaterial\_getColor(\n normal,\n worldPosition,\n baseColor,\n cameraPosition\n );\n let pointLightColor = opticalPointLights\_getColor(normal, worldPosition, cameraPosition);\n return vec4\<f32>(\n reflectedColor.rgb + pointLightColor \* reflectiveMaterial.specularStrength,\n reflectedColor.a\n );\n}\n#endif\n" = `REFLECTIVE_MATERIAL_WGSL`

### uniformTypes[​](#uniformtypes "Direct link to uniformTypes")

> `readonly` **uniformTypes**: `object`

#### uniformTypes.opacityScale[​](#uniformtypesopacityscale "Direct link to uniformTypes.opacityScale")

> `readonly` **opacityScale**: `"f32"` = `'f32'`

#### uniformTypes.reflectionStrength[​](#uniformtypesreflectionstrength "Direct link to uniformTypes.reflectionStrength")

> `readonly` **reflectionStrength**: `"f32"` = `'f32'`

#### uniformTypes.roughness[​](#uniformtypesroughness "Direct link to uniformTypes.roughness")

> `readonly` **roughness**: `"f32"` = `'f32'`

#### uniformTypes.specularStrength[​](#uniformtypesspecularstrength "Direct link to uniformTypes.specularStrength")

> `readonly` **specularStrength**: `"f32"` = `'f32'`
