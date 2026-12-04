# Thin-Wall Scattering

Thin-wall scattering divides transmitted light between specular transmission and diffuse scattering at a surface. luma.gl implements an experimental thin-wall profile in its shared PBR shaders on WebGL2 and WebGPU.

Thin-wall scattering

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F24871201ac46cf1c23882eda4562bfb993b88ff0%2FModels%2FScatterStrengthThin-Walled%2FglTF%2FScatterStrengthThinWalled.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Compare the labeled samples as transmission and scatter strength vary.

## Configuration[​](#configuration "Direct link to Configuration")

Enable `USE_MATERIAL_EXTENSIONS: true` and `HAS_MATERIAL_SCATTER: true` on a compatible model. The scattering-strength texture reuses the linear alpha channel of `pbr_diffuseTransmissionSampler`; its sampling requires `HAS_DIFFUSETRANSMISSIONMAP: true` and `diffuseTransmissionMapEnabled: true`. The scattering-color texture uses the existing sRGB `pbr_multiscatterColorSampler` binding. Source conversion sets the associated uniforms, texture flags, and defines together.

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter                 | Default     | Description                                                                    |
| ------------------------- | ----------- | ------------------------------------------------------------------------------ |
| `transmissionFactor`      | `0`         | Energy available for transmission.                                             |
| `scatterStrengthFactor`   | `0`         | Fraction of transmission assigned to diffuse scattering, from zero to one.     |
| `multiscatterColorFactor` | `[0, 0, 0]` | Linear scattering color; set a nonblack color explicitly for native materials. |
| `scatterAnisotropy`       | `0`         | Directional preference; use values strictly between minus one and one.         |

The scattered energy exits through the forward and backward hemispheres in proportions `(1 + g) / 2` and `(1 - g) / 2`, where `g` is the scattering anisotropy. Scattering color is independent of base color.

## Remarks[​](#remarks "Direct link to Remarks")

* Thin-wall scattering uses the alpha channel of the [diffuse transmission binding](https://luma.gl/next/docs/api-reference/engine/materials/diffuse-transmission.md#texture-bindings) to scale scattering strength.

* This example uses zero thickness. For materials with thickness, luma.gl uses a [surface approximation](https://luma.gl/next/docs/api-reference/gltf/gltf-materials-scatter.md).

* Strict loading rejects assets that require the draft `KHR_materials_scatter` extension.

* [Scatter Strength Thin-Walled](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/24871201ac46cf1c23882eda4562bfb993b88ff0/Models/ScatterStrengthThin-Walled) by Chris Rydalch, André Mazzone, Thomas Anagnostou, and Eric Chadwick ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
