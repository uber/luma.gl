# Texture coordinates and transforms

Independent texture coordinate sets and transforms let each surface map use its own placement, rotation, and scale.

### Texture coordinates and transforms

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

| Field                  | Type                                | Default           | Description                                                   |
| ---------------------- | ----------------------------------- | ----------------- | ------------------------------------------------------------- |
| `baseColorUVSet`       | `number`                            | `0`               | Selects UV set 0 or 1 for the base-color texture.             |
| `baseColorUVTransform` | `Readonly<NumberArray9 \| Matrix3>` | `Identity matrix` | Column-major 3×3 transform of base-color texture coordinates. |

Each supported texture slot has its own `UVSet` and `UVTransform` fields, including `normalUVSet`, `normalUVTransform`, `metallicRoughnessUVSet`, and `metallicRoughnessUVTransform`. Transforms and coordinate-set selection are independent per slot.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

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

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF texture `texCoord` selects a coordinate set. `KHR_texture_transform` supplies offset, rotation, scale, and an optional coordinate-set override. Supported material slots retain independent transforms. `KHR_animation_pointer` can animate supported transform components.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
