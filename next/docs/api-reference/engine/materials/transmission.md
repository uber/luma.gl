# Transmission

Transmission lets light pass through a surface while the surface still reflects its surroundings.

\[x]

<!-- -->

Environment lighting

### Transmission

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareTransmission%2FglTF%2FCompareTransmission.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

The left sphere uses alpha blending. The right sphere transmits the checkerboard and reflects the studio lights.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    metallicRoughnessValues: [0, 0.05],

    transmissionFactor: 1,

    ior: 1.5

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

For thick glass, see [volume absorption](https://luma.gl/next/docs/api-reference/engine/materials/volume.md) and [dispersion](https://luma.gl/next/docs/api-reference/engine/materials/dispersion.md).

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter                | Default | Description                                                          |
| ------------------------ | ------- | -------------------------------------------------------------------- |
| `transmissionFactor`     | `0`     | Fraction of light transmitted through the surface, in the range 0–1. |
| `transmissionMapEnabled` | `false` | Enables transmission texture sampling.                               |
| `ior`                    | `1.5`   | Index of refraction of the dielectric material.                      |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                     | Model define                | Description                                   |
| ------------------------- | --------------------------- | --------------------------------------------- |
| `pbr_transmissionSampler` | `HAS_TRANSMISSIONMAP: true` | Texture resource for the `transmission` slot. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_transmission`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_transmission) supplies the transmission factor and texture.
