# Emissive strength

Emissive strength scales a surface’s emitted radiance beyond the core emissive color range for HDR highlights and bright displays.

Sample model

<!-- -->

CompareEmissiveStrength (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareEmissiveStrength/glTF/CompareEmissiveStrength.gltf)

### Emissive strength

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

Compare the brightness of the emissive surfaces across the row.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    emissiveFactor: [0.1, 0.5, 0.9],

    emissiveStrength: 8

  }

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material

});
```

Emission is visible without a scene light, but does not illuminate nearby objects in this raster viewer. Bloom is a separate effect; tone mapping and display headroom affect the apparent difference between high strengths. See [emissive surfaces](https://luma.gl/next/docs/api-reference/engine/materials/emission.md) for core emissive textures.

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter            | Default     | Description                                                |
| -------------------- | ----------- | ---------------------------------------------------------- |
| `emissiveFactor`     | `[0, 0, 0]` | Linear RGB emissive color.                                 |
| `emissiveStrength`   | `1`         | Nonnegative multiplier; values above 1 allow HDR emission. |
| `emissiveMapEnabled` | `false`     | Enables emissive texture sampling.                         |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding               | Model define            | Description                                           |
| --------------------- | ----------------------- | ----------------------------------------------------- |
| `pbr_emissiveSampler` | `HAS_EMISSIVEMAP: true` | sRGB emissive RGB, multiplied by factor and strength. |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_emissive_strength`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_emissive_strength) scales the core emissive factor and texture. The multiplier defaults to `1` and can be animated through [`KHR_animation_pointer`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_animation_pointer).
