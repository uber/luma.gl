# Dispersion

Dispersion separates transmitted wavelengths, producing colored fringes through refractive glass.

**CompareDispersion** compares authored dispersion settings; **DispersionTest** and **DragonDispersion** provide additional refractive assets.

Sample model

<!-- -->

CompareDispersion (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareDispersion/glTF/CompareDispersion.gltf)

### Dispersion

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

Look through the glass at a high-contrast edge. Dispersion samples the opaque background at different positions for red, green, and blue.

## Material properties[​](#material-properties "Direct link to Material properties")

| Field                | Type     | Default | Description                                                                  |
| -------------------- | -------- | ------- | ---------------------------------------------------------------------------- |
| `dispersion`         | `number` | `0`     | Chromatic spread, expressed as 20 divided by the Abbe number; 0 disables it. |
| `transmissionFactor` | `number` | `0`     | Transmitted light fraction; dispersion requires transmission.                |
| `ior`                | `number` | `1.5`   | Base dielectric index of refraction.                                         |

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

    ior: 1.5,

    dispersion: 0.5

  }

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

The inline viewer supplies the opaque scene-color texture used by the shader. See [transmission](https://luma.gl/next/docs/api-reference/engine/materials/transmission.md) and [volume absorption](https://luma.gl/next/docs/api-reference/engine/materials/volume.md).

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_dispersion.dispersion` maps to the shared dispersion scalar. The extension is used with `KHR_materials_transmission`, and commonly `KHR_materials_volume` and `KHR_materials_ior`. This property has no texture slot.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md) and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for import details.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
