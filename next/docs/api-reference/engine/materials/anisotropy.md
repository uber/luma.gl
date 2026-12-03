# Anisotropic reflection

Anisotropic reflection stretches highlights along a surface direction, useful for brushed metal and directional surface finishes.

### Anisotropy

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

| Field                  | Type                                | Default  | Description                                           |
| ---------------------- | ----------------------------------- | -------- | ----------------------------------------------------- |
| `anisotropyStrength`   | `number`                            | `0`      | Strength of directional reflection, in the range 0–1. |
| `anisotropyRotation`   | `number`                            | `0`      | Rotation of the anisotropy direction in radians.      |
| `anisotropyDirection`  | `Readonly<Vector2 \| NumberArray2>` | `[1, 0]` | Two-component direction in the surface tangent frame. |
| `anisotropyMapEnabled` | `boolean`                           | `false`  | Enables anisotropy texture sampling.                  |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                   | Model define              | Description                                 |
| ----------------------- | ------------------------- | ------------------------------------------- |
| `pbr_anisotropySampler` | `HAS_ANISOTROPYMAP: true` | Texture resource for the `anisotropy` slot. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    anisotropyStrength: 0.8,

    anisotropyRotation: 0.5,

    anisotropyDirection: [1, 0]

  }

});



// modelProps contains your existing shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

The shared shader approximates directional highlights and image-based lighting response; results depend on the surface tangent frame.

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_anisotropy` supplies strength, rotation, and an optional direction map.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
