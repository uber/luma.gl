# Sheen

Sheen adds a soft grazing-angle response for fabric, velvet, and other surfaces with fine fibers.

### Sheen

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

| Field                      | Type                                | Default     | Description                                     |
| -------------------------- | ----------------------------------- | ----------- | ----------------------------------------------- |
| `sheenColorFactor`         | `Readonly<Vector3 \| NumberArray3>` | `[0, 0, 0]` | RGB contribution of the sheen layer.            |
| `sheenRoughnessFactor`     | `number`                            | `0`         | Roughness of the sheen layer, in the range 0–1. |
| `sheenColorMapEnabled`     | `boolean`                           | `false`     | Enables sheen-color texture sampling.           |
| `sheenRoughnessMapEnabled` | `boolean`                           | `false`     | Enables sheen-roughness texture sampling.       |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                       | Model define                  | Description                                     |
| --------------------------- | ----------------------------- | ----------------------------------------------- |
| `pbr_sheenColorSampler`     | `HAS_SHEENCOLORMAP: true`     | Texture resource for the `sheenColor` slot.     |
| `pbr_sheenRoughnessSampler` | `HAS_SHEENROUGHNESSMAP: true` | Texture resource for the `sheenRoughness` slot. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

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

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_sheen` maps color, roughness, and their optional textures into the shared sheen lobe.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
