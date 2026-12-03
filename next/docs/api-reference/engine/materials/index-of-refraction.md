# Index of refraction

Index of refraction controls the optical contrast at a dielectric boundary and influences reflection and transmitted light.

### Index of Refraction

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareIor%2FglTF%2FCompareIor.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Follow a checkerboard edge through both spheres. The thin sphere is on the left. The right sphere has a refractive index of 2.42 and a thickness of 1.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    ior: 1.5,

    metallicRoughnessValues: [0, 0.1]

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

| Parameter | Default | Description                                     |
| --------- | ------- | ----------------------------------------------- |
| `ior`     | `1.5`   | Index of refraction of the dielectric material. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_ior`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_ior) supplies the `ior` scalar. Use [`KHR_materials_transmission`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_transmission) for glass that transmits light.
