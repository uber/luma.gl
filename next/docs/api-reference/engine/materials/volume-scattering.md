# Volume Scattering

Volume scattering approximates light redirected inside a material using local thickness and a directional phase response.

## Example[​](#example "Direct link to Example")

### Volume Scattering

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

## Configure the material[​](#configure-the-material "Direct link to Configure the material")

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

## Parameters and textures[​](#parameters-and-textures "Direct link to Parameters and textures")

This capability is experimental. `multiscatterColorFactor` supplies scattering color and its texture uses sRGB RGB. `scatterAnisotropy` ranges from `-1` to `1` and controls the Henyey–Greenstein phase response. The implementation is a local thickness-aware approximation; it does not perform spatial diffusion, a subsurface random walk, or multiple-surface transport. The glTF volume-scatter mapping follows an unratified draft.

`attenuationDistance` controls the optical distance over which scattering becomes significant, using the same units as thickness. Set it to a value comparable to `thicknessFactor`: the example uses `0.6` for both, giving a scattering probability of approximately `0.63` from `1 - exp(-thickness / attenuationDistance)`. The default distance of `1e9` makes volume scattering effectively invisible at this thickness. Increasing the distance weakens scattering for a fixed thickness; decreasing it strengthens scattering.

## Model integration[​](#model-integration "Direct link to Model integration")

Enable `USE_MATERIAL_EXTENSIONS: true` in the compatible model's `defines`. Uniform updates do not add shader features or texture resources. The glTF converter supplies the matching defines and bindings when importing these material inputs.

## Related capabilities[​](#related-capabilities "Direct link to Related capabilities")

* [Thickness and Attenuation](https://luma.gl/next/docs/api-reference/engine/materials/volume.md)
* [Diffuse Transmission](https://luma.gl/next/docs/api-reference/engine/materials/diffuse-transmission.md)

See [Textures and UV coordinates](https://luma.gl/next/docs/api-reference/engine/materials/texture-coordinates.md) for binding names, map enablement, and color handling.
