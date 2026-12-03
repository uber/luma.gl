# Metallic and rough surfaces

Base color, metallic response, and roughness describe surfaces ranging from matte dielectrics to polished metals.

### Metallic and roughness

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

| Field                         | Type                                | Default        | Description                                                        |
| ----------------------------- | ----------------------------------- | -------------- | ------------------------------------------------------------------ |
| `baseColorFactor`             | `Readonly<Vector4 \| NumberArray4>` | `[1, 1, 1, 1]` | RGBA base color multiplied by the base-color texture when enabled. |
| `metallicRoughnessValues`     | `Readonly<Vector2 \| NumberArray2>` | `[1, 1]`       | Metallic factor followed by roughness, each in the range 0–1.      |
| `baseColorMapEnabled`         | `boolean`                           | `false`        | Enables base-color texture sampling.                               |
| `metallicRoughnessMapEnabled` | `boolean`                           | `false`        | Enables metallic-roughness texture sampling.                       |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                          | Model define                  | Description                                        |
| ------------------------------ | ----------------------------- | -------------------------------------------------- |
| `pbr_baseColorSampler`         | `HAS_BASECOLORMAP: true`      | Texture resource for the `baseColor` slot.         |
| `pbr_metallicRoughnessSampler` | `HAS_METALROUGHNESSMAP: true` | Texture resource for the `metallicRoughness` slot. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    baseColorFactor: [0.8, 0.5, 0.2, 1],

    metallicRoughnessValues: [0.7, 0.25]

  }

});



// Pass material to a compatible Model through its material prop.
```

See [base color](https://luma.gl/next/docs/api-reference/engine/materials/base-color.md), [ambient occlusion](https://luma.gl/next/docs/api-reference/engine/materials/occlusion.md), and [opacity and cutouts](https://luma.gl/next/docs/api-reference/engine/materials/opacity.md) for independent surface inputs.

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF `pbrMetallicRoughness` supplies these values without an extension. The adapter maps `metallicFactor` and `roughnessFactor` into the canonical pair. The metallic-roughness texture uses blue for metallic and green for roughness. Legacy `KHR_materials_pbrSpecularGlossiness` data is preserved by the loader but is not converted into this shader path.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)

## Focused capability pages[​](#focused-capability-pages "Direct link to Focused capability pages")

[Metallic](https://luma.gl/next/docs/api-reference/engine/materials/metallic.md) and [Roughness](https://luma.gl/next/docs/api-reference/engine/materials/roughness.md) provide dedicated explanations and examples.
