# Normal mapping

A normal map changes the direction used for lighting to reveal fine surface detail while preserving the mesh silhouette.

Sample model

<!-- -->

CompareNormal (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareNormal/glTF/CompareNormal.gltf)

Normal mapping

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareNormal%2FglTF%2FCompareNormal.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Compare the highlights on the smooth sphere and the normal-mapped sphere.

## Configuration[​](#configuration "Direct link to Configuration")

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

This constant normal illustrates texture binding. Replace it with a linear tangent-space normal map for a detailed surface. The model needs UVs and a compatible tangent basis; the glTF importer can use authored tangents. See [bump mapping](https://luma.gl/next/docs/api-reference/engine/materials/bump-mapping.md) for height-derived perturbations.

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter          | Default | Description                                         |
| ------------------ | ------- | --------------------------------------------------- |
| `normalScale`      | `1`     | Scales the tangent-space X and Y normal components. |
| `normalMapEnabled` | `false` | Enables normal-map sampling.                        |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding             | Model define          | Description                                     |
| ------------------- | --------------------- | ----------------------------------------------- |
| `pbr_normalSampler` | `HAS_NORMALMAP: true` | Linear tangent-space XYZ normal encoded in RGB. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* Core glTF `normalTexture` supplies tangent-space normals. Its `scale` maps to `normalScale`.
