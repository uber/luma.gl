# Normal mapping

A normal map changes the direction used for lighting to reveal fine surface detail while preserving the mesh silhouette.

**CompareNormal** contrasts a plain surface with normal mapping; the tangent tests exercise authored tangents and mirrored UVs.

Sample model

<!-- -->

CompareNormal (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareNormal/glTF/CompareNormal.gltf)

### Normal mapping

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

| Field              | Type      | Default | Description                                         |
| ------------------ | --------- | ------- | --------------------------------------------------- |
| `normalScale`      | `number`  | `1`     | Scales the tangent-space X and Y normal components. |
| `normalMapEnabled` | `boolean` | `false` | Enables normal-map sampling.                        |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding             | Model define          | Description                                     |
| ------------------- | --------------------- | ----------------------------------------------- |
| `pbr_normalSampler` | `HAS_NORMALMAP: true` | Linear tangent-space XYZ normal encoded in RGB. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const normalTexture = device.createTexture({

  width: 1,

  height: 1,

  format: 'rgba8unorm',

  data: new Uint8Array([180, 128, 240, 255])

});

const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    normalScale: 0.8

  },

  bindings: {pbr_normalSampler: normalTexture}

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, HAS_NORMALMAP: true}

});
```

This constant normal illustrates texture binding. Replace it with a linear tangent-space normal map for a detailed surface. The model needs UVs and a compatible tangent basis; the glTF importer can use authored tangents. See [normal and bump mapping](https://luma.gl/next/docs/api-reference/engine/materials/surface-detail.md) for height-derived perturbations.

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF `normalTexture` supplies linear tangent-space normal data. Its `scale` maps to `normalScale`. A neutral texel is approximately `[128, 128, 255]`. `KHR_texture_transform` and texture coordinate selection are preserved per slot. No normal-mapping material extension is required.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md) and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for import details.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
