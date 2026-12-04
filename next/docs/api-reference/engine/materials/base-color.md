# Base color

Base color sets the diffuse color of a dielectric and the reflected color of a metal, combining a factor, a texture, and vertex colors.

Base color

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

The spheres share the same geometry, roughness, and lighting. Only their base color changes.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    baseColorFactor: [0.8, 0.3, 0.1, 1],

    metallicRoughnessValues: [0, 0.7]

  }

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material

});
```

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter             | Default        | Description                                         |
| --------------------- | -------------- | --------------------------------------------------- |
| `baseColorFactor`     | `[1, 1, 1, 1]` | Linear RGBA multiplier, including opacity in alpha. |
| `baseColorMapEnabled` | `false`        | Enables the base-color texture slot.                |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                | Model define             | Description                      |
| ---------------------- | ------------------------ | -------------------------------- |
| `pbr_baseColorSampler` | `HAS_BASECOLORMAP: true` | sRGB RGB color and linear alpha. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* The base-color texture’s alpha channel contributes to [opacity](https://luma.gl/next/docs/api-reference/engine/materials/opacity.md).
* Core glTF supplies `pbrMetallicRoughness.baseColorFactor` and `baseColorTexture`. Vertex colors from `COLOR_0` multiply both.
