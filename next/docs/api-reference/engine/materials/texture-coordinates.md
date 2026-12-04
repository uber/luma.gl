# Texture transforms

Independent texture coordinate sets and transforms let each surface map use its own placement, rotation, and scale.

\[x]

<!-- -->

Environment lighting

### Texture transforms

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FTextureTransformMultiTest%2FglTF%2FTextureTransformMultiTest.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

The transformed UV 0 and UV 1 columns should show the same checkmarks as the Sample column.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    baseColorUVSet: 0,

    baseColorUVTransform: [2, 0, 0, 0, 2, 0, 0.25, 0, 1]

  }

});



// Pass material to a compatible Model through its material prop.
```

The example matrix doubles texture tiling and offsets U by 0.25. Runtime transforms must not be combined with duplicate loader-side UV baking. Animated texture-set switches and `TEXCOORD_2+` slots are unsupported.

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter              | Default           | Description                                                   |
| ---------------------- | ----------------- | ------------------------------------------------------------- |
| `baseColorUVSet`       | `0`               | Selects UV set 0 or 1 for the base-color texture.             |
| `baseColorUVTransform` | `Identity matrix` | Column-major 3×3 transform of base-color texture coordinates. |

Each supported texture slot has its own `UVSet` and `UVTransform` fields, including `normalUVSet`, `normalUVTransform`, `metallicRoughnessUVSet`, and `metallicRoughnessUVTransform`. Transforms and coordinate-set selection are independent per slot.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* Core glTF `texCoord` selects a UV set for each texture. [`KHR_texture_transform`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_texture_transform) adds offset, rotation, scale, and an optional UV set override.
