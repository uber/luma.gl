# Ambient occlusion

An occlusion texture darkens creases and cavities using precomputed visibility, adding local surface shading without additional geometry.

**CompareAmbientOcclusion** compares baked occlusion with the unoccluded surface; **DamagedHelmet** uses an occlusion map on a detailed prop.

Sample model

<!-- -->

CompareAmbientOcclusion (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareAmbientOcclusion/glTF/CompareAmbientOcclusion.gltf)

### Ambient occlusion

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

| Field                 | Type      | Default | Description                                                     |
| --------------------- | --------- | ------- | --------------------------------------------------------------- |
| `occlusionStrength`   | `number`  | `1`     | Blend between unoccluded shading (0) and sampled occlusion (1). |
| `occlusionMapEnabled` | `boolean` | `false` | Enables occlusion-map sampling.                                 |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                | Model define             | Description                                        |
| ---------------------- | ------------------------ | -------------------------------------------------- |
| `pbr_occlusionSampler` | `HAS_OCCLUSIONMAP: true` | Linear red-channel occlusion (1 means unoccluded). |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const occlusionTexture = device.createTexture({

  width: 1,

  height: 1,

  format: 'rgba8unorm',

  data: new Uint8Array([128, 255, 255, 255])

});

const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    occlusionStrength: 0.7

  },

  bindings: {pbr_occlusionSampler: occlusionTexture}

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, HAS_OCCLUSIONMAP: true}

});
```

The one-pixel map above shows the binding and strength adjustment. Supply a spatially varying baked map for cavities on a real model. This is separate from screen-space ambient occlusion and dynamic shadows. The current shared PBR shader applies this factor to its accumulated surface color.

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF `occlusionTexture` uses the red channel of a linear texture. `strength` maps to `occlusionStrength`. A packed occlusion/roughness/metallic image can be shared across slots: occlusion reads red, roughness green, and metallic blue. The slot preserves its own texture coordinates and `KHR_texture_transform` when present.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md) and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for import details.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
