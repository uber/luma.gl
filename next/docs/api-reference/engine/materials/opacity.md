# Opacity and cutouts

Material alpha supports partially transparent surfaces and binary cutouts such as foliage, fences, and decals.

**AlphaBlendModeTest** and **CompareAlphaCoverage** place opaque, masked, and blended surfaces side by side.

Sample model

<!-- -->

AlphaBlendModeTest (https\://raw\.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/723ffc6706725b618b8c14ceb82e3e6904b08a76/Models/AlphaBlendModeTest/glTF/AlphaBlendModeTest.gltf)

### Opacity and cutouts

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

| Field                | Type                                | Default        | Description                                                                 |
| -------------------- | ----------------------------------- | -------------- | --------------------------------------------------------------------------- |
| `baseColorFactor`    | `Readonly<Vector4 \| NumberArray4>` | `[1, 1, 1, 1]` | Alpha multiplies texture and vertex alpha.                                  |
| `alphaCutoffEnabled` | `boolean`                           | `false`        | Enables the cutoff uniform in compatible shader paths.                      |
| `alphaCutoff`        | `number`                            | `0.5`          | Discard fragments below this alpha threshold when ALPHA\_CUTOFF is defined. |

### Model render state[​](#model-render-state "Direct link to Model render state")

`Model.parameters` controls blending and depth writes. `Model.defines.ALPHA_CUTOFF` compiles alpha rejection into the shader. Alpha blending is distinct from [light transmission](https://luma.gl/next/docs/api-reference/engine/materials/transmission.md), which models light passing through a dielectric.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    baseColorFactor: [0.2, 0.6, 1, 0.35]

  }

});



// modelProps contains your shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  parameters: {

    ...modelProps.parameters,

    blend: true,

    blendColorOperation: 'add',

    blendColorSrcFactor: 'src-alpha',

    blendColorDstFactor: 'one-minus-src-alpha',

    blendAlphaOperation: 'add',

    blendAlphaSrcFactor: 'one',

    blendAlphaDstFactor: 'one-minus-src-alpha',

    depthWriteEnabled: false

  }

});
```

For cutouts, use an opaque render pass with depth writes and set both the shader define and material threshold. Here `baseColorTexture` is a loaded texture with a varying alpha channel:

```
const cutoutMaterial: PBRMaterial = createPBRMaterial(device, {

  uniforms: {alphaCutoffEnabled: true, alphaCutoff: 0.4},

  bindings: {pbr_baseColorSampler: baseColorTexture}

});

const cutoutModel = new Model(device, {

  ...modelProps,

  material: cutoutMaterial,

  defines: {...modelProps.defines, HAS_BASECOLORMAP: true, ALPHA_CUTOFF: true}

});
```

Render blended geometry after opaque geometry and sort it from back to front; blend parameters alone do not solve overlapping transparent surfaces.

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF `alphaMode` selects `OPAQUE` (default), `MASK`, or `BLEND`. `MASK` uses `alphaCutoff`; `BLEND` uses base-color alpha. The importer configures shader defines and blend parameters, but its simple scenegraph draw path does not sort transparent meshes. Alpha coverage samples can also be used to inspect edge aliasing; this viewer does not automatically enable alpha-to-coverage.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md) and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for import details.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
