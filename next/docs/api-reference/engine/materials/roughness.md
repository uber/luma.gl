# Roughness

Roughness controls the spread of microfacet reflections, from sharp polished highlights to broad matte reflections.

### Roughness

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FMetalRoughSpheres%2FglTF%2FMetalRoughSpheres.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Highlights spread across rough spheres and stay sharp on polished spheres.

## Configuration[​](#configuration "Direct link to Configuration")

The following fields update an existing PBR material; see [Materials guide](https://luma.gl/next/docs/api-guide/engine/materials.md).

```
material.setProps({

  pbrMaterial: {

    metallicRoughnessValues: [0, 0.6]

  }

});
```

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter                      | Default  | Description                                                       |
| ------------------------------ | -------- | ----------------------------------------------------------------- |
| `metallicRoughnessValues`      | `[1, 1]` | Second component sets roughness from 0 to 1.                      |
| `pbr_metallicRoughnessSampler` | Unbound  | Optional linear texture. Its green channel multiplies the factor. |

## Remarks[​](#remarks "Direct link to Remarks")

* Core glTF supplies `roughnessFactor` and the optional `metallicRoughnessTexture` through `pbrMetallicRoughness`.
