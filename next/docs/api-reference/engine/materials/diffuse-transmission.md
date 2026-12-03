# Diffuse transmission and scattering

Diffuse transmission lets light emerge from the opposite side of a thin or scattering surface, useful for leaves, paper, and translucent ceramics.

### Diffuse transmission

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

| Field                                | Type                                | Default     | Description                                                                     |
| ------------------------------------ | ----------------------------------- | ----------- | ------------------------------------------------------------------------------- |
| `diffuseTransmissionFactor`          | `number`                            | `0`         | Fraction of dielectric diffuse energy transmitted into the opposite hemisphere. |
| `diffuseTransmissionColorFactor`     | `Readonly<Vector3 \| NumberArray3>` | `[1, 1, 1]` | RGB tint of transmitted diffuse light.                                          |
| `diffuseTransmissionMapEnabled`      | `boolean`                           | `false`     | Enables diffuse-transmission factor texture sampling.                           |
| `diffuseTransmissionColorMapEnabled` | `boolean`                           | `false`     | Enables diffuse-transmission color texture sampling.                            |
| `thicknessFactor`                    | `number`                            | `0`         | Volume thickness scale in model-space units.                                    |
| `multiscatterColorFactor`            | `Readonly<Vector3 \| NumberArray3>` | `[0, 0, 0]` | Experimental volume-scattering albedo.                                          |
| `multiscatterColorMapEnabled`        | `boolean`                           | `false`     | Enables scattering-albedo texture sampling.                                     |
| `scatterAnisotropy`                  | `number`                            | `0`         | Henyey–Greenstein scattering anisotropy, ranging from -1 to 1.                  |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field                                 | Model define                            | Description                                               |
| ------------------------------------- | --------------------------------------- | --------------------------------------------------------- |
| `pbr_diffuseTransmissionSampler`      | `HAS_DIFFUSETRANSMISSIONMAP: true`      | Texture resource for the `diffuseTransmission` slot.      |
| `pbr_diffuseTransmissionColorSampler` | `HAS_DIFFUSETRANSMISSIONCOLORMAP: true` | Texture resource for the `diffuseTransmissionColor` slot. |
| `pbr_multiscatterColorSampler`        | `HAS_MULTISCATTERCOLORMAP: true`        | Texture resource for the `multiscatterColor` slot.        |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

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

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_diffuse_transmission` is a release candidate rather than a ratified extension. The unratified `KHR_materials_volume_scatter` draft requires `KHR_materials_volume`. The plant sample demonstrates diffuse transmission; ScatteringSkull is a separate sample for the scattering draft.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)

## Focused capability pages[​](#focused-capability-pages "Direct link to Focused capability pages")

[Volume scattering](https://luma.gl/next/docs/api-reference/engine/materials/volume-scattering.md) and [Thin-wall scattering](https://luma.gl/next/docs/api-reference/engine/materials/thin-wall-scattering.md) provide dedicated explanations and examples.
