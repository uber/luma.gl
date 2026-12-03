# Clearcoat

Clearcoat adds a secondary glossy layer over a base surface, useful for varnish, lacquer, and automotive paint.

### Clearcoat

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

| Field                          | Type      | Default | Description                                                  |
| ------------------------------ | --------- | ------- | ------------------------------------------------------------ |
| `clearcoatFactor`              | `number`  | `0`     | Strength of the secondary clearcoat layer, in the range 0–1. |
| `clearcoatRoughnessFactor`     | `number`  | `0`     | Roughness of the clearcoat layer, in the range 0–1.          |
| `clearcoatMapEnabled`          | `boolean` | `false` | Enables clearcoat-strength texture sampling.                 |
| `clearcoatRoughnessMapEnabled` | `boolean` | `false` | Enables clearcoat-roughness texture sampling.                |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                           | Model define                      | Description                                         |
| ------------------------------- | --------------------------------- | --------------------------------------------------- |
| `pbr_clearcoatSampler`          | `HAS_CLEARCOATMAP: true`          | Texture resource for the `clearcoat` slot.          |
| `pbr_clearcoatRoughnessSampler` | `HAS_CLEARCOATROUGHNESSMAP: true` | Texture resource for the `clearcoatRoughness` slot. |
| `pbr_clearcoatNormalSampler`    | `HAS_CLEARCOATNORMALMAP: true`    | Texture resource for the `clearcoatNormal` slot.    |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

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

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_clearcoat` supplies layer strength, roughness, and optional layer normal textures. The stock shader adds a secondary clearcoat lobe.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
