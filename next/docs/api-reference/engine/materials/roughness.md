# Roughness

Roughness controls the spread of microfacet reflections, from sharp polished highlights to broad matte reflections.

Roughness

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FMetalRoughSpheres%2FglTF%2FMetalRoughSpheres.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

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

## Material props[​](#material-props "Direct link to Material props")

| Prop                      | Default  | Description                                  |
| ------------------------- | -------- | -------------------------------------------- |
| `metallicRoughnessValues` | `[1, 1]` | Second component sets roughness from 0 to 1. |

## Texture binding[​](#texture-binding "Direct link to Texture binding")

| Binding                        | Default | Description                                                                                        |
| ------------------------------ | ------- | -------------------------------------------------------------------------------------------------- |
| `pbr_metallicRoughnessSampler` | Unbound | Optional linear texture. Green scales roughness, blue scales metalness. Red and alpha are ignored. |

## Remarks[​](#remarks "Direct link to Remarks")

* [Occlusion](https://luma.gl/next/docs/api-reference/engine/materials/occlusion.md) and roughness–[metallic](https://luma.gl/next/docs/api-reference/engine/materials/metallic.md) bindings can both point to a single ORM (Occlusion, Roughness, Metallic) texture, reading different channels.
* glTF materials populate `roughnessFactor` and `metallicRoughnessTexture` from `pbrMetallicRoughness`.
