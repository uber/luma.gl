# Diffuse transmission and scattering

Diffuse transmission lets light emerge from the opposite side of a thin or scattering surface, useful for leaves, paper, and translucent ceramics.

### Diffuse transmission

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FDiffuseTransmissionPlant%2FglTF%2FDiffuseTransmissionPlant.gltf)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Light passing through the leaves illuminates their shaded faces.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    diffuseTransmissionFactor: 0.7,

    diffuseTransmissionColorFactor: [0.6, 0.9, 0.4],

    thicknessFactor: 0.2,

    multiscatterColorFactor: [0.8, 0.9, 0.6],

    scatterAnisotropy: 0.2

  }

});



// modelProps contains your existing shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

Scattering is a local, thickness-aware single-scattering approximation. Screen-space diffusion and random-walk multiple scattering are not implemented.

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter                            | Default     | Description                                                                     |
| ------------------------------------ | ----------- | ------------------------------------------------------------------------------- |
| `diffuseTransmissionFactor`          | `0`         | Fraction of dielectric diffuse energy transmitted into the opposite hemisphere. |
| `diffuseTransmissionColorFactor`     | `[1, 1, 1]` | RGB tint of transmitted diffuse light.                                          |
| `diffuseTransmissionMapEnabled`      | `false`     | Enables diffuse-transmission factor texture sampling.                           |
| `diffuseTransmissionColorMapEnabled` | `false`     | Enables diffuse-transmission color texture sampling.                            |
| `thicknessFactor`                    | `0`         | Volume thickness scale in model-space units.                                    |
| `multiscatterColorFactor`            | `[0, 0, 0]` | Experimental volume-scattering albedo.                                          |
| `multiscatterColorMapEnabled`        | `false`     | Enables scattering-albedo texture sampling.                                     |
| `scatterAnisotropy`                  | `0`         | Henyey–Greenstein scattering anisotropy, ranging from -1 to 1.                  |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                                 | Model define                            | Description                                               |
| ------------------------------------- | --------------------------------------- | --------------------------------------------------------- |
| `pbr_diffuseTransmissionSampler`      | `HAS_DIFFUSETRANSMISSIONMAP: true`      | Texture resource for the `diffuseTransmission` slot.      |
| `pbr_diffuseTransmissionColorSampler` | `HAS_DIFFUSETRANSMISSIONCOLORMAP: true` | Texture resource for the `diffuseTransmissionColor` slot. |
| `pbr_multiscatterColorSampler`        | `HAS_MULTISCATTERCOLORMAP: true`        | Texture resource for the `multiscatterColor` slot.        |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_diffuse_transmission`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_diffuse_transmission) supplies the diffuse transmission factor, color, and their textures.
