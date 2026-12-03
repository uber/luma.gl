# Unlit surfaces

Unlit surfaces preserve their surface color without evaluating scene lighting, useful for signs, diagrams, and baked artwork.

### Unlit surfaces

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

## Always-unlit shaders[​](#always-unlit-shaders "Direct link to Always-unlit shaders")

For raster imagery and custom shaders that never need lighting, use [`unlitMaterial`](https://luma.gl/next/docs/api-reference/shaders/shader-modules/unlit-material.md) from `@luma.gl/shaders`. It preserves RGBA without lighting dependencies or material uniforms. Texture sampling remains application-owned. The existing PBR unlit path below retains its material schema and texture processing for imported assets.

## Material properties[​](#material-properties "Direct link to Material properties")

| Field                 | Type                                | Default        | Description                                                                |
| --------------------- | ----------------------------------- | -------------- | -------------------------------------------------------------------------- |
| `unlit`               | `boolean`                           | `false`        | Bypasses the lighting response while retaining the material surface color. |
| `baseColorFactor`     | `Readonly<Vector4 \| NumberArray4>` | `[1, 1, 1, 1]` | RGBA base color multiplied by the base-color texture when enabled.         |
| `baseColorMapEnabled` | `boolean`                           | `false`        | Enables base-color texture sampling.                                       |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                  | Model define             | Description                                |
| ---------------------- | ------------------------ | ------------------------------------------ |
| `pbr_baseColorSampler` | `HAS_BASECOLORMAP: true` | Texture resource for the `baseColor` slot. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    unlit: true,

    baseColorFactor: [0.2, 0.6, 1, 1]

  }

});



// Pass material to a compatible Model through its material prop.
```

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_unlit` selects unlit shading on imported materials. It does not require a separate engine material family.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
