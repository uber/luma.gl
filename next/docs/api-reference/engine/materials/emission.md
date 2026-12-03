# Emissive surfaces

Emission makes a surface contribute its own visible radiance, including values above the display white level.

Sample model

<!-- -->

CompareEmissiveStrength (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareEmissiveStrength/glTF/CompareEmissiveStrength.gltf)

### Emissive surfaces

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareEmissiveStrength%2FglTF%2FCompareEmissiveStrength.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Compare emission levels across the row, or select the boom box or helmet to see an emissive texture.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    emissiveFactor: [1, 0.2, 0.05],

    emissiveStrength: 4

  }

});



// Pass material to a compatible Model through its material prop.
```

Emission alone does not create a scene light or illuminate nearby geometry. Bloom is a separate rendering effect.

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter            | Default     | Description                                                                   |
| -------------------- | ----------- | ----------------------------------------------------------------------------- |
| `emissiveFactor`     | `[0, 0, 0]` | RGB color of the emitted radiance.                                            |
| `emissiveStrength`   | `1`         | Multiplier for emissive radiance; values above 1 support bright HDR emission. |
| `emissiveMapEnabled` | `false`     | Enables emissive texture sampling.                                            |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                 | Model define            | Description                                                           |
| --------------------- | ----------------------- | --------------------------------------------------------------------- |
| `pbr_emissiveSampler` | `HAS_EMISSIVEMAP: true` | sRGB emissive texture, multiplied by the emissive color and strength. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* Core glTF supplies emissive color and texture. [`KHR_materials_emissive_strength`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_emissive_strength) adds the strength multiplier. Tone mapping and display brightness affect how HDR emission appears.
