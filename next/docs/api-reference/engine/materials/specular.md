# Specular reflection

Specular reflection controls the strength and tint of dielectric highlights independently of the base diffuse color.

### Specular reflection

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareSpecular%2FglTF%2FCompareSpecular.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Compare the strength and tint of the highlights across the samples.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    metallicRoughnessValues: [0, 0.25],

    specularIntensityFactor: 0.8,

    specularColorFactor: [1, 0.9, 0.8]

  }

});



// modelProps contains your existing shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter                     | Default     | Description                                     |
| ----------------------------- | ----------- | ----------------------------------------------- |
| `specularIntensityFactor`     | `1`         | Scales dielectric specular reflection strength. |
| `specularColorFactor`         | `[1, 1, 1]` | RGB tint of dielectric specular reflection.     |
| `specularIntensityMapEnabled` | `false`     | Enables specular-intensity texture sampling.    |
| `specularColorMapEnabled`     | `false`     | Enables specular-color texture sampling.        |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                          | Model define                     | Description                                        |
| ------------------------------ | -------------------------------- | -------------------------------------------------- |
| `pbr_specularIntensitySampler` | `HAS_SPECULARINTENSITYMAP: true` | Texture resource for the `specularIntensity` slot. |
| `pbr_specularColorSampler`     | `HAS_SPECULARCOLORMAP: true`     | Texture resource for the `specularColor` slot.     |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_specular`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_specular) supplies the intensity and color factors and their optional textures.
