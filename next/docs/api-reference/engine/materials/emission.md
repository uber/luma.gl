# Emissive surfaces

Emission makes a surface contribute its own visible radiance, including values above the display white level.

**BoomBox** and **DamagedHelmet** use core emissive textures.

Sample model

<!-- -->

BoomBox (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/BoomBox/glTF/BoomBox.gltf)

### Emissive surfaces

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

| Field                | Type                                | Default     | Description                                                                   |
| -------------------- | ----------------------------------- | ----------- | ----------------------------------------------------------------------------- |
| `emissiveFactor`     | `Readonly<Vector3 \| NumberArray3>` | `[0, 0, 0]` | RGB color of the emitted radiance.                                            |
| `emissiveStrength`   | `number`                            | `1`         | Multiplier for emissive radiance; values above 1 support bright HDR emission. |
| `emissiveMapEnabled` | `boolean`                           | `false`     | Enables emissive texture sampling.                                            |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                 | Model define            | Description                               |
| --------------------- | ----------------------- | ----------------------------------------- |
| `pbr_emissiveSampler` | `HAS_EMISSIVEMAP: true` | Texture resource for the `emissive` slot. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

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

See [emissive strength](https://luma.gl/next/docs/api-reference/engine/materials/emissive-strength.md) for HDR extension comparison samples.

Emission alone does not create a scene light or illuminate nearby geometry. Bloom is a separate rendering effect.

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF supplies emissive color and texture. `KHR_materials_emissive_strength` scales emission beyond the core range.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
