# Ambient occlusion

An occlusion texture darkens creases and cavities using precomputed visibility, adding local surface shading without additional geometry.

Sample model

<!-- -->

CompareAmbientOcclusion (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/CompareAmbientOcclusion/glTF/CompareAmbientOcclusion.gltf)

Ambient occlusion

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareAmbientOcclusion%2FglTF%2FCompareAmbientOcclusion.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Compare the shading in the creases with and without baked occlusion.

## Configuration[​](#configuration "Direct link to Configuration")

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

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter             | Default | Description                                                     |
| --------------------- | ------- | --------------------------------------------------------------- |
| `occlusionStrength`   | `1`     | Blend between unoccluded shading (0) and sampled occlusion (1). |
| `occlusionMapEnabled` | `false` | Enables occlusion-map sampling.                                 |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                | Model define             | Description                                        |
| ---------------------- | ------------------------ | -------------------------------------------------- |
| `pbr_occlusionSampler` | `HAS_OCCLUSIONMAP: true` | Linear red-channel occlusion (1 means unoccluded). |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* An ORM (Occlusion, Roughness, Metallic) image can also feed the shared [roughness](https://luma.gl/next/docs/api-reference/engine/materials/roughness.md)–[metallic](https://luma.gl/next/docs/api-reference/engine/materials/metallic.md) binding. Occlusion reads red.
* Core glTF `occlusionTexture` stores visibility in the red channel. Its `strength` maps to `occlusionStrength`.
