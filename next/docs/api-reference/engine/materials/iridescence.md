# Iridescence

Thin-film interference produces view-dependent colors, useful for coated glass, soap films, and decorative finishes.

### Iridescence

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

| Field                       | Type                                | Default      | Description                                           |
| --------------------------- | ----------------------------------- | ------------ | ----------------------------------------------------- |
| `iridescenceFactor`         | `number`                            | `0`          | Strength of the thin-film response, in the range 0–1. |
| `iridescenceIor`            | `number`                            | `1.3`        | Index of refraction of the thin film.                 |
| `iridescenceThicknessRange` | `Readonly<Vector2 \| NumberArray2>` | `[100, 400]` | Minimum and maximum film thickness in nanometers.     |
| `iridescenceMapEnabled`     | `boolean`                           | `false`      | Enables iridescence-strength texture sampling.        |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                             | Model define                        | Description                                           |
| --------------------------------- | ----------------------------------- | ----------------------------------------------------- |
| `pbr_iridescenceSampler`          | `HAS_IRIDESCENCEMAP: true`          | Texture resource for the `iridescence` slot.          |
| `pbr_iridescenceThicknessSampler` | `HAS_IRIDESCENCETHICKNESSMAP: true` | Texture resource for the `iridescenceThickness` slot. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    iridescenceFactor: 1,

    iridescenceIor: 1.3,

    iridescenceThicknessRange: [100, 400]

  }

});



// modelProps contains your existing shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

The stock shader uses a view-dependent thin-film approximation rather than a complete spectral simulation.

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_iridescence` supplies film factors and optional intensity and thickness maps.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
