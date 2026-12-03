# Metallic

Metallic controls the transition between a dielectric surface, such as plastic, and a conductor, such as bare metal.

### Metallic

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

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter                      | Default  | Description                                                      |
| ------------------------------ | -------- | ---------------------------------------------------------------- |
| `metallicRoughnessValues`      | `[1, 1]` | First component sets metallic from 0 to 1.                       |
| `pbr_metallicRoughnessSampler` | Unbound  | Optional linear texture. Its blue channel multiplies the factor. |

## Remarks[​](#remarks "Direct link to Remarks")

* Core glTF supplies `metallicFactor` and the optional `metallicRoughnessTexture` through `pbrMetallicRoughness`.
