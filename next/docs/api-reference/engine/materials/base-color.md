# Base color

Base color sets the diffuse color of a dielectric and the reflected color of a metal, combining a factor, a texture, and vertex colors.

Sample model

<!-- -->

CompareBaseColor (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareBaseColor/glTF/CompareBaseColor.gltf)

### Base color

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

Compare the base color supplied by a factor, a texture, and vertex colors.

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

* Core glTF supplies `pbrMetallicRoughness.baseColorFactor` and `baseColorTexture`. Vertex colors from `COLOR_0` multiply both.
