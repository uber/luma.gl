# Iridescence

Thin-film interference produces view-dependent colors, useful for coated glass, soap films, and decorative finishes.

\[x]

<!-- -->

Environment lighting

Iridescence

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FCompareIridescence%2FglTF%2FCompareIridescence.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Orbit the surfaces to see the reflected colors change with the viewing angle.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    iridescenceFactor: 1,

    iridescenceIor: 1.3,

    iridescenceThicknessRange: [100, 400]

  }

});



// modelProps contains your existing shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

The stock shader uses a view-dependent thin-film approximation rather than a complete spectral simulation.

## Parameters[​](#parameters "Direct link to Parameters")

| Parameter                   | Default      | Description                                           |
| --------------------------- | ------------ | ----------------------------------------------------- |
| `iridescenceFactor`         | `0`          | Strength of the thin-film response, in the range 0–1. |
| `iridescenceIor`            | `1.3`        | Index of refraction of the thin film.                 |
| `iridescenceThicknessRange` | `[100, 400]` | Minimum and maximum film thickness in nanometers.     |
| `iridescenceMapEnabled`     | `false`      | Enables iridescence-strength texture sampling.        |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Binding                           | Model define                        | Description                                                               |
| --------------------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| `pbr_iridescenceSampler`          | `HAS_IRIDESCENCEMAP: true`          | Linear red scales iridescence strength.                                   |
| `pbr_iridescenceThicknessSampler` | `HAS_IRIDESCENCETHICKNESSMAP: true` | Linear green interpolates between the minimum and maximum film thickness. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_iridescence`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_iridescence) supplies film factors and optional intensity and thickness maps.
