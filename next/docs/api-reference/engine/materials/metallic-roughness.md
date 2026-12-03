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

Scroll to move the page

Compare the exposed metal and painted surfaces of the helmet.

## Configuration[​](#configuration "Direct link to Configuration")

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

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter                     | Default        | Description                                                        |
| ----------------------------- | -------------- | ------------------------------------------------------------------ |
| `baseColorFactor`             | `[1, 1, 1, 1]` | RGBA base color multiplied by the base-color texture when enabled. |
| `metallicRoughnessValues`     | `[1, 1]`       | Metallic factor followed by roughness, each in the range 0–1.      |
| `baseColorMapEnabled`         | `false`        | Enables base-color texture sampling.                               |
| `metallicRoughnessMapEnabled` | `false`        | Enables metallic-roughness texture sampling.                       |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                          | Model define                  | Description                                        |
| ------------------------------ | ----------------------------- | -------------------------------------------------- |
| `pbr_baseColorSampler`         | `HAS_BASECOLORMAP: true`      | Texture resource for the `baseColor` slot.         |
| `pbr_metallicRoughnessSampler` | `HAS_METALROUGHNESSMAP: true` | Texture resource for the `metallicRoughness` slot. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* Core glTF supplies `metallicFactor`, `roughnessFactor`, and the optional `metallicRoughnessTexture` in `pbrMetallicRoughness`. The texture stores [roughness](https://luma.gl/next/docs/api-reference/engine/materials/roughness.md) in green and [metallic](https://luma.gl/next/docs/api-reference/engine/materials/metallic.md) in blue.
