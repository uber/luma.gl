# Sheen

Sheen adds a soft grazing-angle response for fabric, velvet, and other surfaces with fine fibers.

### Sheen

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareSheen%2FglTF%2FCompareSheen.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Look along the edges of the spheres for the soft fabric highlight.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    sheenColorFactor: [0.5, 0.1, 0.2],

    sheenRoughnessFactor: 0.7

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

| Parameter                  | Default     | Description                                     |
| -------------------------- | ----------- | ----------------------------------------------- |
| `sheenColorFactor`         | `[0, 0, 0]` | RGB contribution of the sheen layer.            |
| `sheenRoughnessFactor`     | `0`         | Roughness of the sheen layer, in the range 0–1. |
| `sheenColorMapEnabled`     | `false`     | Enables sheen-color texture sampling.           |
| `sheenRoughnessMapEnabled` | `false`     | Enables sheen-roughness texture sampling.       |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                       | Model define                  | Description                                     |
| --------------------------- | ----------------------------- | ----------------------------------------------- |
| `pbr_sheenColorSampler`     | `HAS_SHEENCOLORMAP: true`     | Texture resource for the `sheenColor` slot.     |
| `pbr_sheenRoughnessSampler` | `HAS_SHEENROUGHNESSMAP: true` | Texture resource for the `sheenRoughness` slot. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_sheen`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_sheen) maps color, roughness, and their optional textures into the shared sheen lobe.
