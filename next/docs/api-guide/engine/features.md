# Engine features

Choose a material aspect or rendering capability, learn its public API, and explore it in a live glTF sample. These features belong to the engine and shared shader modules; glTF is one way to author and exchange them. Each page describes glTF core or extension support separately.

## Surface appearance[​](#surface-appearance "Direct link to Surface appearance")

Explore surface and volume properties in the [Materials reference](https://luma.gl/next/docs/api-reference/engine/materials.md).

## Scenegraph capabilities[​](#scenegraph-capabilities "Direct link to Scenegraph capabilities")

The [Scenegraphs guide](https://luma.gl/next/docs/api-guide/engine/scenegraph.md) is the canonical index for animation, skins, morph targets, interactivity, physics, physical joints, billboards, scene lights, and spatial audio. These engine runtimes work with imported and programmatically constructed scenes.

### Related scene and asset guides[​](#related-scene-and-asset-guides "Direct link to Related scene and asset guides")

* [Material variants](https://luma.gl/next/docs/api-guide/engine/features/material-variants.md) — Material variants switch authored surface appearances while preserving the scene hierarchy and model identities.

* [Animation and deformation](https://luma.gl/next/docs/api-guide/engine/features/animation.md) — Animation combines clip playback, skeletal deformation, and morph targets to bring characters and scene objects to life.

* [Mesh instancing](https://luma.gl/next/docs/api-guide/engine/features/instancing.md) — Instancing draws many placements of shared geometry with one draw per compatible primitive instead of duplicating models.

* [Punctual lighting](https://luma.gl/next/docs/api-guide/engine/features/lighting.md) — Directional, point, and spot lights provide explicit scene illumination with controllable direction, intensity, and color.

* [Compressed geometry and textures](https://luma.gl/next/docs/api-guide/engine/features/asset-compression.md) — Compressed geometry and textures reduce asset transfer size and can reduce GPU texture storage when the device supports the resulting format.

* [Scene visibility](https://luma.gl/next/docs/api-guide/engine/features/visibility.md) — Hide a scene subtree while preserving its hierarchy and resources for later reuse.

* [Animated crowds and levels of detail](https://luma.gl/next/docs/api-guide/engine/features/animated-crowds.md) — Render independently animated characters with shared GPU geometry and select mesh detail by projected screen size.

## glTF integration reference[​](#gltf-integration-reference "Direct link to glTF integration reference")

The format-focused documentation remains the source for import contracts and support details:

* [glTF overview](https://luma.gl/next/docs/api-reference/gltf.md)
* [Materials, textures, and lighting](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md)
* [Animation and deformation](https://luma.gl/next/docs/api-reference/gltf/gltf-animation.md)
* [Native extensions](https://luma.gl/next/docs/api-reference/gltf/gltf-native-extensions.md)
* [Extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md)
* [Animated crowds and levels of detail](https://luma.gl/next/docs/api-reference/gltf/gltf-animated-crowd.md)
