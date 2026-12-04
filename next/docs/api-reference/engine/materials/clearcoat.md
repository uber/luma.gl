# Clearcoat

Clearcoat adds a secondary glossy layer over a base surface, useful for varnish, lacquer, and automotive paint.

Clearcoat

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareClearcoat%2FglTF%2FCompareClearcoat.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

A second highlight reveals the clear layer over the base material.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    metallicRoughnessValues: [0.5, 0.4],

    clearcoatFactor: 1,

    clearcoatRoughnessFactor: 0.1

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

| Parameter                      | Default | Description                                                  |
| ------------------------------ | ------- | ------------------------------------------------------------ |
| `clearcoatFactor`              | `0`     | Strength of the secondary clearcoat layer, in the range 0–1. |
| `clearcoatRoughnessFactor`     | `0`     | Roughness of the clearcoat layer, in the range 0–1.          |
| `clearcoatMapEnabled`          | `false` | Enables clearcoat-strength texture sampling.                 |
| `clearcoatRoughnessMapEnabled` | `false` | Enables clearcoat-roughness texture sampling.                |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                         | Model define                      | Description                                            |
| ------------------------------- | --------------------------------- | ------------------------------------------------------ |
| `pbr_clearcoatSampler`          | `HAS_CLEARCOATMAP: true`          | Linear red scales clearcoat strength.                  |
| `pbr_clearcoatRoughnessSampler` | `HAS_CLEARCOATROUGHNESSMAP: true` | Linear green scales clearcoat roughness.               |
| `pbr_clearcoatNormalSampler`    | `HAS_CLEARCOATNORMALMAP: true`    | Linear RGB encodes the tangent-space clearcoat normal. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_clearcoat`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_clearcoat) supplies clearcoat strength, roughness, and an optional normal map for the coating.
