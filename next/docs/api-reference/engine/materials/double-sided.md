# Double-sided surfaces

Double-sided materials render both faces of thin surfaces and orient their shading normals for the visible face.

Sample model

<!-- -->

TwoSidedPlane (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/TwoSidedPlane/glTF/TwoSidedPlane.gltf)

### Double-sided surfaces

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FTwoSidedPlane%2FglTF%2FTwoSidedPlane.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Orbit the sheet to see the texture from both sides.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    baseColorFactor: [0.3, 0.7, 0.2, 1],

    metallicRoughnessValues: [0, 0.8]

  }

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, DOUBLE_SIDED: true},

  parameters: {...modelProps.parameters, cullMode: 'none'}

});
```

Disabling culling keeps back faces visible. `DOUBLE_SIDED` also flips back-facing shading normals; use both settings together. This does not add thickness to the mesh.

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter              | Default  | Description                                                                                                                                   |
| ---------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `defines.DOUBLE_SIDED` | `false`  | Enables back-face normal correction in the PBR shader.                                                                                        |
| `parameters.cullMode`  | `'none'` | Device render-state default; the glTF importer explicitly chooses `'back'` for single-sided materials. Values: `'none' \| 'front' \| 'back'`. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* Core glTF `material.doubleSided` defaults to `false`. The importer maps `true` to `cullMode: 'none'` and `DOUBLE_SIDED: true`.
