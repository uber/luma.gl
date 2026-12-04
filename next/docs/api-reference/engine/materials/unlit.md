# Unlit surfaces

Unlit surfaces preserve their surface color without evaluating scene lighting, useful for signs, diagrams, and baked artwork.

Unlit surfaces

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FUnlitTest%2FglTF%2FUnlitTest.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

The unlit surfaces retain their base color as you orbit the scene.

## Always-unlit shaders[​](#always-unlit-shaders "Direct link to Always-unlit shaders")

For raster imagery and custom shaders that never need lighting, use [`unlitMaterial`](https://luma.gl/next/docs/api-reference/shaders/shader-modules/unlit-material.md) from `@luma.gl/shaders`. It preserves RGBA without lighting dependencies or material uniforms. Texture sampling remains application-owned. The existing PBR unlit path below retains its material schema and texture processing for imported assets.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    unlit: true,

    baseColorFactor: [0.2, 0.6, 1, 1]

  }

});



// Pass material to a compatible Model through its material prop.
```

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter             | Default        | Description                                                                |
| --------------------- | -------------- | -------------------------------------------------------------------------- |
| `unlit`               | `false`        | Bypasses the lighting response while retaining the material surface color. |
| `baseColorFactor`     | `[1, 1, 1, 1]` | RGBA base color multiplied by the base-color texture when enabled.         |
| `baseColorMapEnabled` | `false`        | Enables base-color texture sampling.                                       |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                | Model define             | Description                                                                                                                                                     |
| ---------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pbr_baseColorSampler` | `HAS_BASECOLORMAP: true` | sRGB RGB color and linear alpha. Shares the [base-color binding](https://luma.gl/next/docs/api-reference/engine/materials/base-color.md#texture-bindings). |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_unlit`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_unlit) selects unlit shading on imported materials.
