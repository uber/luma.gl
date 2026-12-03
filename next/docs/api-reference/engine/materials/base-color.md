# Base color

Base color sets the diffuse color of a dielectric and the reflected color of a metal, combining a factor, a texture, and vertex colors.

**CompareBaseColor** contrasts authored colors, **BoxTextured** supplies a color texture, and **BoxVertexColors** supplies vertex colors.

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

Scroll page · Ctrl/⌘ + scroll to interact

## Material properties[​](#material-properties "Direct link to Material properties")

| Field                 | Type                                | Default        | Description                                         |
| --------------------- | ----------------------------------- | -------------- | --------------------------------------------------- |
| `baseColorFactor`     | `Readonly<Vector4 \| NumberArray4>` | `[1, 1, 1, 1]` | Linear RGBA multiplier, including opacity in alpha. |
| `baseColorMapEnabled` | `boolean`                           | `false`        | Enables the base-color texture slot.                |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                | Model define             | Description                      |
| ---------------------- | ------------------------ | -------------------------------- |
| `pbr_baseColorSampler` | `HAS_BASECOLORMAP: true` | sRGB RGB color and linear alpha. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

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

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF `pbrMetallicRoughness.baseColorFactor` and `baseColorTexture` map directly to these inputs. Base-color texture RGB is decoded from sRGB; alpha is linear. `COLOR_0` multiplies the factor and texture. No material extension is required. See [opacity and cutouts](https://luma.gl/next/docs/api-reference/engine/materials/opacity.md) for alpha handling.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md) and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for import details.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
