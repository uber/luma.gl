# Clearcoat

Clearcoat adds a secondary glossy layer over a base surface, useful for varnish, lacquer, and automotive paint.

The **CompareClearcoat** sample demonstrates this capability. Drag to orbit and scroll to zoom.

### Clearcoat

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

## PBRMaterial reference[​](#pbrmaterial-reference "Direct link to PBRMaterial reference")

`PBRMaterial` from `@luma.gl/anari` is a typed engine `Material` backed by the shared `pbrMaterial` shader module. Its material fields are defined by `PBRMaterialUniforms` from `@luma.gl/shaders`. Pass them through `createPBRMaterial(device, {uniforms})` or update them with `material.setProps({pbrMaterial: {...}})`.

The fields below are optional. Defaults are the shared shader defaults; imported assets can supply other values.

| Field                          | Type      | Default | Description                                                  |
| ------------------------------ | --------- | ------- | ------------------------------------------------------------ |
| `clearcoatFactor`              | `number`  | `0`     | Strength of the secondary clearcoat layer, in the range 0–1. |
| `clearcoatRoughnessFactor`     | `number`  | `0`     | Roughness of the clearcoat layer, in the range 0–1.          |
| `clearcoatMapEnabled`          | `boolean` | `false` | Enables clearcoat-strength texture sampling.                 |
| `clearcoatRoughnessMapEnabled` | `boolean` | `false` | Enables clearcoat-roughness texture sampling.                |

### PBRMaterialBindings[​](#pbrmaterialbindings "Direct link to PBRMaterialBindings")

Texture resources are supplied separately through `PBRMaterialBindings`. Each field below is optional and accepts `Texture | null`. `createPBRMaterial()` derives map-enabled flags from these resources. Enable the corresponding `Model` shader define listed below when supplying a texture; the helper does not choose the model shader defines.

| Field                           | Model define                      | Description                                         |
| ------------------------------- | --------------------------------- | --------------------------------------------------- |
| `pbr_clearcoatSampler`          | `HAS_CLEARCOATMAP: true`          | Texture resource for the `clearcoat` slot.          |
| `pbr_clearcoatRoughnessSampler` | `HAS_CLEARCOATROUGHNESSMAP: true` | Texture resource for the `clearcoatRoughness` slot. |
| `pbr_clearcoatNormalSampler`    | `HAS_CLEARCOATNORMALMAP: true`    | Texture resource for the `clearcoatNormal` slot.    |

## Supporting APIs[​](#supporting-apis "Direct link to Supporting APIs")

### createPBRMaterial[​](#createpbrmaterial "Direct link to createPBRMaterial")

`createPBRMaterial(device, {uniforms, bindings, factory})` from `@luma.gl/anari` returns a `PBRMaterial`. `uniforms` sets the fields listed above, `bindings` supplies material textures, and the optional `factory` shares a compatible binding schema across materials. The helper derives map-enabled flags from the supplied bindings; explicit uniform values take precedence.

### MaterialFactory[​](#materialfactory "Direct link to MaterialFactory")

`createPBRMaterialFactory(device)` from `@luma.gl/anari` creates a reusable engine `MaterialFactory` configured with the `pbrMaterial` shader module. Pass this factory to `createPBRMaterial()` when creating several compatible materials.

### Material[​](#material "Direct link to Material")

`Material` from `@luma.gl/engine` owns material uniforms and texture resources. `setProps({pbrMaterial: {...}})` updates uniform values. Pass the material to a compatible `Model` through its `material` prop; models sharing it observe the same updates. Use `clone({bindings: {...}})` when an appearance needs separate texture resources. Adding a texture or changing a shader feature may require matching defines and a compatible model shader layout.

See the [materials guide](https://luma.gl/next/docs/api-guide/engine/materials.md) and [`pbrMaterial` reference](https://luma.gl/next/docs/api-reference/shaders/shader-modules/pbr-material.md).

The extended PBR shader path is disabled by default. Set `USE_MATERIAL_EXTENSIONS: true` in the `Model` construction `defines` to enable this feature; uniform values alone do not enable it. The glTF material parser supplies this define for imported extension materials.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/anari';



// device is an initialized Device.

const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    metallicRoughnessValues: [0.5, 0.4],

    clearcoatFactor: 1,

    clearcoatRoughnessFactor: 0.1

  }

});



// modelProps contains your existing shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_clearcoat` supplies layer strength, roughness, and optional layer normal textures. The stock shader adds a secondary clearcoat lobe.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md), [glTF animation](https://luma.gl/next/docs/api-reference/gltf/gltf-animation.md), and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for adapter details and current support limits.

[All engine features](https://luma.gl/next/docs/api-guide/engine/features.md)
