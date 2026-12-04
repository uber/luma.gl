# Volume absorption

Volume thickness and absorption tint transmitted light according to the distance it travels through a material.

Sample model

<!-- -->

CompareVolume (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareVolume/glTF/CompareVolume.gltf)

Volume absorption

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareVolume%2FglTF%2FCompareVolume.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Compare the background through the thin and thick materials. A longer path through the volume absorbs more light.

## Configuration[​](#configuration "Direct link to Configuration")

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

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter             | Default     | Description                                                                              |
| --------------------- | ----------- | ---------------------------------------------------------------------------------------- |
| `transmissionFactor`  | `0`         | Fraction of light transmitted through the surface.                                       |
| `thicknessFactor`     | `0`         | Volume thickness in model-space units; 0 describes a thin surface.                       |
| `attenuationColor`    | `[1, 1, 1]` | Color transmitted after the attenuation distance.                                        |
| `attenuationDistance` | `1e9`       | Distance associated with attenuationColor; the large default approximates no absorption. |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                | Model define             | Description                                          |
| ---------------------- | ------------------------ | ---------------------------------------------------- |
| `pbr_thicknessSampler` | `HAS_THICKNESSMAP: true` | Linear green-channel multiplier for thicknessFactor. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_volume`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_volume) supplies thickness, a thickness texture (green channel), attenuation color, and attenuation distance. The importer represents infinite attenuation distance as `1e9`.
