# Dispersion

Dispersion separates transmitted wavelengths, producing colored fringes through refractive glass.

Sample model

<!-- -->

CompareDispersion (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareDispersion/glTF/CompareDispersion.gltf)

### Dispersion

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareDispersion%2FglTF%2FCompareDispersion.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Look through the glass at a high-contrast edge to see the colors separate.

## Configuration[​](#configuration "Direct link to Configuration")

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

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter            | Default | Description                                                                  |
| -------------------- | ------- | ---------------------------------------------------------------------------- |
| `dispersion`         | `0`     | Chromatic spread, expressed as 20 divided by the Abbe number; 0 disables it. |
| `transmissionFactor` | `0`     | Transmitted light fraction; dispersion requires transmission.                |
| `ior`                | `1.5`   | Base dielectric index of refraction.                                         |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_dispersion`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_dispersion) supplies the `dispersion` scalar for transmissive materials.
