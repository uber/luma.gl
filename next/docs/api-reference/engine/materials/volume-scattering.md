# Volume Scattering

Volume scattering approximates light redirected inside a material using local thickness and a directional phase response.

\[x]

<!-- -->

Environment lighting

Sample model

<!-- -->

ScatterAnemone (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/e124e8d8d7330a5372bc2b4d00d39a4a9d7997ea/Models/ScatterAnemone/glTF/ScatterAnemone.gltf)

Volume Scattering

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2Fe124e8d8d7330a5372bc2b4d00d39a4a9d7997ea%2FModels%2FScatterAnemone%2FglTF%2FScatterAnemone.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Compare the translucent anemone tentacles with the thicker bone of the skull.

## Configuration[​](#configuration "Direct link to Configuration")

Enable `USE_MATERIAL_EXTENSIONS: true` in the compatible model's `defines`.

The following fields update an existing PBR material; see [Materials guide](https://luma.gl/next/docs/api-guide/engine/materials.md).

```
material.setProps({

  pbrMaterial: {

    metallicRoughnessValues: [0, 0.4],

    thicknessFactor: 0.6,

    attenuationDistance: 0.6,

    diffuseTransmissionFactor: 0.7,

    multiscatterColorFactor: [0.9, 0.35, 0.18],

    scatterAnisotropy: 0.25

  }

});
```

## Material props[​](#material-props "Direct link to Material props")

| Prop                      | Default     | Description                              |
| ------------------------- | ----------- | ---------------------------------------- |
| `multiscatterColorFactor` | `[0, 0, 0]` | Linear scattering color.                 |
| `scatterAnisotropy`       | `0`         | Directional preference, from −1 to 1.    |
| `thicknessFactor`         | `0`         | Local material thickness.                |
| `attenuationDistance`     | `1e9`       | Distance over which light is attenuated. |

## Texture binding[​](#texture-binding "Direct link to Texture binding")

| Binding                        | Default | Description                             |
| ------------------------------ | ------- | --------------------------------------- |
| `pbr_multiscatterColorSampler` | Unbound | Optional sRGB scattering color texture. |

`attenuationDistance` controls the optical distance over which scattering becomes significant, using the same units as thickness. Set it to a value comparable to `thicknessFactor`: the example uses `0.6` for both, giving a scattering probability of approximately `0.63` from `1 - exp(-thickness / attenuationDistance)`. The default distance of `1e9` makes volume scattering effectively invisible at this thickness. Increasing the distance weakens scattering for a fixed thickness; decreasing it strengthens scattering.

## Remarks[​](#remarks "Direct link to Remarks")

* The experimental [`KHR_materials_volume_scatter`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_volume_scatter) extension supplies scattering color and anisotropy. luma.gl approximates scattering locally using thickness.

* The anemone combines `KHR_materials_scatter` with `KHR_materials_volume`. Its thickness texture controls the local optical path. luma.gl uses the draft’s surface approximation for scattering.
