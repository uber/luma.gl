# Emissive strength

Emissive strength scales a surface’s emitted radiance beyond the core emissive color range for HDR highlights and bright displays.

**CompareEmissiveStrength** compares emission levels; **EmissiveStrengthTest** increases the multiplier across a row of cubes.

Sample model

<!-- -->

CompareEmissiveStrength (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareEmissiveStrength/glTF/CompareEmissiveStrength.gltf)

### Emissive strength

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll page · Ctrl/⌘ + scroll to interact

## Material properties[​](#material-properties "Direct link to Material properties")

| Field                | Type                                | Default     | Description                                                |
| -------------------- | ----------------------------------- | ----------- | ---------------------------------------------------------- |
| `emissiveFactor`     | `Readonly<Vector3 \| NumberArray3>` | `[0, 0, 0]` | Linear RGB emissive color.                                 |
| `emissiveStrength`   | `number`                            | `1`         | Nonnegative multiplier; values above 1 allow HDR emission. |
| `emissiveMapEnabled` | `boolean`                           | `false`     | Enables emissive texture sampling.                         |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding               | Model define            | Description                                           |
| --------------------- | ----------------------- | ----------------------------------------------------- |
| `pbr_emissiveSampler` | `HAS_EMISSIVEMAP: true` | sRGB emissive RGB, multiplied by factor and strength. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    emissiveFactor: [0.1, 0.5, 0.9],

    emissiveStrength: 8

  }

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material

});
```

Emission is visible without a scene light, but does not illuminate nearby objects in this raster viewer. Bloom is a separate effect; tone mapping and display headroom affect the apparent difference between high strengths. See [emissive surfaces](https://luma.gl/next/docs/api-reference/engine/materials/emission.md) for core emissive textures.

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_emissive_strength.emissiveStrength` multiplies core `emissiveFactor` and `emissiveTexture`. When the extension or its scalar is absent, the multiplier is 1. A value of 0 disables the emissive contribution; values above 1 preserve HDR emission until output color management. The emissive texture is interpreted in sRGB and multiplied in linear space. The glTF specification excludes this extension on materials using `KHR_materials_unlit`. The importer passes the scalar to the shared `PBRMaterial` shader; it does not require `USE_MATERIAL_EXTENSIONS`. A `KHR_animation_pointer` targeting the scalar updates the material and its instances.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md) and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for import details.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
