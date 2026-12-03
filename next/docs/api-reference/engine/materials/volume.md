# Volume absorption

Volume thickness and absorption tint transmitted light according to the distance it travels through a material.

**CompareVolume** contrasts thin transmission with volume; **DragonAttenuation** supplies colored absorbing volumes.

Sample model

<!-- -->

CompareVolume (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareVolume/glTF/CompareVolume.gltf)

### Volume absorption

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

Compare the background through the thin and thick materials. The thick material displaces the background and absorbs light along the transmitted ray.

## Material properties[​](#material-properties "Direct link to Material properties")

| Field                 | Type                                | Default     | Description                                                                              |
| --------------------- | ----------------------------------- | ----------- | ---------------------------------------------------------------------------------------- |
| `transmissionFactor`  | `number`                            | `0`         | Fraction of light transmitted through the surface.                                       |
| `thicknessFactor`     | `number`                            | `0`         | Volume thickness in model-space units; 0 describes a thin surface.                       |
| `attenuationColor`    | `Readonly<Vector3 \| NumberArray3>` | `[1, 1, 1]` | Color transmitted after the attenuation distance.                                        |
| `attenuationDistance` | `number`                            | `1e9`       | Distance associated with attenuationColor; the large default approximates no absorption. |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                | Model define             | Description                                          |
| ---------------------- | ------------------------ | ---------------------------------------------------- |
| `pbr_thicknessSampler` | `HAS_THICKNESSMAP: true` | Linear green-channel multiplier for thicknessFactor. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    metallicRoughnessValues: [0, 0.05],

    transmissionFactor: 1,

    thicknessFactor: 0.5,

    attenuationColor: [0.8, 0.95, 1],

    attenuationDistance: 2

  }

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

See [transmission](https://luma.gl/next/docs/api-reference/engine/materials/transmission.md) for the scene-color capture used by this viewer.

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_volume` supplies thickness, attenuation color, attenuation distance, and an optional thickness texture (green channel). It complements `KHR_materials_transmission`. The adapter converts glTF’s infinite attenuation-distance default into the shader’s large finite default.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md) and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for import details.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
