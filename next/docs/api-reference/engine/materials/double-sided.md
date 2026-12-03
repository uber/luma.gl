# Double-sided surfaces

Double-sided materials render both faces of thin surfaces and orient their shading normals for the visible face.

**TwoSidedPlane** shows a textured sheet from both sides; **AlphaBlendModeTest** includes double-sided transparent geometry.

Sample model

<!-- -->

TwoSidedPlane (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/TwoSidedPlane/glTF/TwoSidedPlane.gltf)

### Double-sided surfaces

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

## Model settings[​](#model-settings "Direct link to Model settings")

| Setting                | Type                          | Default  | Description                                                                                            |
| ---------------------- | ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `defines.DOUBLE_SIDED` | `boolean`                     | `false`  | Enables back-face normal correction in the PBR shader.                                                 |
| `parameters.cullMode`  | `'none' \| 'front' \| 'back'` | `'none'` | Device render-state default; the glTF importer explicitly chooses `'back'` for single-sided materials. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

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

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF `material.doubleSided` defaults to `false`. The material parser maps `true` to `cullMode: 'none'` and `DOUBLE_SIDED: true`. It can be combined with opaque, masked, or blended materials without an extension.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md) and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for import details.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
