# Bump mapping

A bump map stores surface heights. Shaders use differences between neighboring heights to change how light falls on surfaces. Bump maps are typically used to increase 3D detail in a scene without adding excessively detailed geometry.

Bump mapping

InfoSource

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Both spheres have the same shape and material color. The sphere on the right adds a bump map.

## Configuration[​](#configuration "Direct link to Configuration")

Bind a bump map when creating the material. This example takes single-channel height data in a `Uint8Array` and geometry with normals and UV coordinates.

```
import {createPBRModel} from '@luma.gl/engine/lighting';

import {createPBRMaterial} from '@luma.gl/engine/materials';



const bumpTexture = device.createTexture({

  width,

  height,

  format: 'r8unorm',

  data: heightPixels

});



const material = createPBRMaterial(device, {

  bindings: {pbr_bumpSampler: bumpTexture},

  uniforms: {bumpFactor: 0.8}

});



const model = createPBRModel(device, {geometry, material});
```

## Material props[​](#material-props "Direct link to Material props")

| Prop              | Default         | Description                                 |
| ----------------- | --------------- | ------------------------------------------- |
| `bumpMapEnabled`  | `false`         | Set automatically when a bump map is bound. |
| `bumpFactor`      | `1`             | Bump strength. Zero disables the effect.    |
| `bumpUVSet`       | `0`             | UV set index (`0` or `1`).                  |
| `bumpUVTransform` | Identity matrix | 3×3 transform for bump-map UVs.             |

## Texture binding[​](#texture-binding "Direct link to Texture binding")

| Binding           | Default  | Model define  | Description                                            |
| ----------------- | -------- | ------------- | ------------------------------------------------------ |
| `pbr_bumpSampler` | Required | `HAS_BUMPMAP` | Bump map with linear height values in the red channel. |

## Remarks[​](#remarks "Direct link to Remarks")

* When a material also has a [normal map](https://luma.gl/next/docs/api-reference/engine/materials/normal-mapping.md), the bump map perturbs the mapped normal.
* glTF bump maps are supported, see [`EXT_materials_bump`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#EXT_materials_bump).
