# Transmission, volume, and dispersion

Transparent materials transmit light through a surface; thickness, absorption, and wavelength separation describe glass and colored volumes.

### Transmission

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

| Field                    | Type                                | Default     | Description                                                                |
| ------------------------ | ----------------------------------- | ----------- | -------------------------------------------------------------------------- |
| `transmissionFactor`     | `number`                            | `0`         | Fraction of light transmitted through the surface, in the range 0–1.       |
| `transmissionMapEnabled` | `boolean`                           | `false`     | Enables transmission texture sampling.                                     |
| `ior`                    | `number`                            | `1.5`       | Index of refraction of the dielectric material.                            |
| `thicknessFactor`        | `number`                            | `0`         | Volume thickness scale in model-space units.                               |
| `attenuationColor`       | `Readonly<Vector3 \| NumberArray3>` | `[1, 1, 1]` | RGB transmittance color at the attenuation distance.                       |
| `attenuationDistance`    | `number`                            | `1e9`       | Distance through the volume associated with the attenuation color.         |
| `dispersion`             | `number`                            | `0`         | Chromatic transmission spread, expressed as 20 divided by the Abbe number. |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                     | Model define                | Description                                   |
| ------------------------- | --------------------------- | --------------------------------------------- |
| `pbr_transmissionSampler` | `HAS_TRANSMISSIONMAP: true` | Texture resource for the `transmission` slot. |
| `pbr_thicknessSampler`    | `HAS_THICKNESSMAP: true`    | Texture resource for the `thickness` slot.    |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    metallicRoughnessValues: [0, 0.05],

    transmissionFactor: 1,

    ior: 1.5,

    thicknessFactor: 0.5,

    attenuationColor: [0.8, 0.95, 1],

    attenuationDistance: 2,

    dispersion: 0.1

  }

});



// modelProps contains your existing shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

The inline viewer captures opaque scene color before drawing transmissive surfaces. Thin glass shows the background in place. A volume with nonzero thickness displaces the background according to its IOR.

See the focused guides for [volume absorption](https://luma.gl/next/docs/api-reference/engine/materials/volume.md) and [dispersion](https://luma.gl/next/docs/api-reference/engine/materials/dispersion.md) for separate reference tables and curated sample subsets.

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_transmission`, `KHR_materials_volume`, and `KHR_materials_dispersion` map to these shared material inputs. Volume thickness and attenuation tint transmitted light; dispersion separates transmitted RGB wavelengths in the shared experimental renderer and ANARI.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
