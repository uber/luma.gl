# Normal and bump mapping

Normal and height textures add apparent fine surface detail without increasing mesh tessellation.

### Normal and bump mapping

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

| Field              | Type      | Default | Description                                      |
| ------------------ | --------- | ------- | ------------------------------------------------ |
| `normalScale`      | `number`  | `1`     | Scale of tangent-space normal-map perturbations. |
| `normalMapEnabled` | `boolean` | `false` | Enables normal texture sampling.                 |
| `bumpFactor`       | `number`  | `1`     | Scale of height-derived normal perturbations.    |
| `bumpMapEnabled`   | `boolean` | `false` | Enables height texture sampling.                 |

### Texture bindings[​](#texture-bindings "Direct link to Texture bindings")

| Field               | Model define          | Description                             |
| ------------------- | --------------------- | --------------------------------------- |
| `pbr_normalSampler` | `HAS_NORMALMAP: true` | Texture resource for the `normal` slot. |
| `pbr_bumpSampler`   | `HAS_BUMPMAP: true`   | Texture resource for the `bump` slot.   |

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    normalScale: 1,

    bumpFactor: 0.05

  }

});



// Pass material to a compatible Model through its material prop.
```

The snippet sets the detail scales only; it needs the appropriate texture bindings and shader defines to produce surface detail. Neither technique displaces mesh vertices.

See [normal mapping](https://luma.gl/next/docs/api-reference/engine/materials/normal-mapping.md) for dedicated core glTF samples and a texture-binding example.

## glTF support[​](#gltf-support "Direct link to glTF support")

Core glTF `normalTexture` supplies normal maps. The experimental, unratified `EXT_materials_bump` proposal supplies a linear red-channel height texture. The adapter preserves per-slot UV transforms and composes bump perturbations with conventional normal maps.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)

## Focused capability pages[​](#focused-capability-pages "Direct link to Focused capability pages")

[Bump mapping](https://luma.gl/next/docs/api-reference/engine/materials/bump-mapping.md) provide dedicated explanations and examples.
