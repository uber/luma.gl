# Metallic

Metallic controls how the surface reflects light. At 0 it behaves like a dielectric such as plastic. At 1 it behaves like bare metal.

Metallic

InfoSource

Mobile

GitHub

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Compare the color of the reflections on the metallic and dielectric spheres.

## Configuration[​](#configuration "Direct link to Configuration")

The following fields update an existing PBR material; see [Materials guide](https://luma.gl/next/docs/api-guide/engine/materials.md).

```
material.setProps({

  pbrMaterial: {

    metallicRoughnessValues: [1, 0.3]

  }

});
```

## Material props[​](#material-props "Direct link to Material props")

| Prop                      | Default  | Description                                |
| ------------------------- | -------- | ------------------------------------------ |
| `metallicRoughnessValues` | `[1, 1]` | First component sets metallic from 0 to 1. |

## Texture binding[​](#texture-binding "Direct link to Texture binding")

| Binding                        | Default | Description                                                                                        |
| ------------------------------ | ------- | -------------------------------------------------------------------------------------------------- |
| `pbr_metallicRoughnessSampler` | Unbound | Optional linear texture. Blue scales metalness, green scales roughness. Red and alpha are ignored. |

## Remarks[​](#remarks "Direct link to Remarks")

* A dielectric is an electrical insulator, such as plastic, glass, or ceramic. Its base color mainly sets the diffuse color. For bare metal, base color tints the reflection.
* [Occlusion](https://luma.gl/next/docs/api-reference/engine/materials/occlusion.md) and metallic–[roughness](https://luma.gl/next/docs/api-reference/engine/materials/roughness.md) bindings can share one ORM (Occlusion, Roughness, Metallic) texture.
* Core glTF supplies `metallicFactor` and the optional `metallicRoughnessTexture` through `pbrMetallicRoughness`.
