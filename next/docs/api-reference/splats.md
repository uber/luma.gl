# @luma.gl/engine/splats

[Overview](https://luma.gl/next/docs/api-reference/splats.md)[Renderers](https://luma.gl/next/docs/api-reference/splats/renderers.md)[Data & shading](https://luma.gl/next/docs/api-reference/splats/data-and-shading.md)[Streaming](https://luma.gl/next/docs/api-reference/splats/streaming-and-residency.md)[Picking & scenes](https://luma.gl/next/docs/api-reference/splats/picking-and-scenes.md)[Formats & loaders](https://luma.gl/next/docs/api-reference/splats/formats-and-loaders.md)

`@luma.gl/engine/splats` provides GPU-native Gaussian splat rendering. It owns prepared splat data, directional spherical harmonics, semantic filtering, GPU picking, hierarchy traversal, bounded residency, decoded Khronos glTF attributes, covariance projection, depth ordering, and render models without depending on Apache Arrow, loaders.gl, glTF packages, or deck.gl.

Install it with `yarn add @luma.gl/engine`.

## Interactive Gaussian splat showcase[​](#interactive-gaussian-splat-showcase "Direct link to Interactive Gaussian splat showcase")

Orbit two copies of a scanned cat figurine. On WebGPU, a moving glass pane passes between them. The viewer loads a 2 MB SPZ capture containing 105,128 splats. [CC0 model and attribution](https://github.com/raymondyfei/SharedTestModels/tree/92aec9410cd3cbc661d4c4e3c5e8c78157357988).

### Gaussian Splats

Moving glass and Gaussian splat compositing

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/showcase/gaussian-splats)Info

InfoSource

Mobile quality

```
// Loading source…
```

0.0

<!-- -->

s

Scroll page · Ctrl/⌘ + scroll to interact

[Open the full Gaussian splat showcase](https://luma.gl/next/examples/showcase/gaussian-splats).

## Choose a topic[​](#choose-a-topic "Direct link to Choose a topic")

| Topic                                                                                                     | Use it for                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [Renderers](https://luma.gl/next/docs/api-reference/splats/renderers.md)                             | Prepared, command-graph, segmented, and paged rendering contracts.                                                                             |
| [Data and shading](https://luma.gl/next/docs/api-reference/splats/data-and-shading.md)               | Source columns, covariance, spherical harmonics, semantics, and updates.                                                                       |
| [Picking and scenes](https://luma.gl/next/docs/api-reference/splats/picking-and-scenes.md)           | GPU picking and mixed mesh-and-splat scenes.                                                                                                   |
| [Streaming and residency](https://luma.gl/next/docs/api-reference/splats/streaming-and-residency.md) | Bounded residency, hierarchy traversal, and foveated LOD.                                                                                      |
| [Formats and loaders](https://luma.gl/next/docs/api-reference/splats/formats-and-loaders.md)         | Khronos glTF splats, 3D Tiles, SPZ, Arrow, and loaders.                                                                                        |
| [Training](https://luma.gl/next/docs/api-reference/splats/training.md)                               | Fit splats to calibrated images with `@luma.gl/engine/splats/training` and load COLMAP captures with `@luma.gl/engine/splats/training/colmap`. |

## Limits and compatibility[​](#limits-and-compatibility "Direct link to Limits and compatibility")

The graph renderers, GPU ordering, and storage-backed features require WebGPU. RAD hierarchy selection and generic residency can run on CPU-only data, including in an application-owned worker. Use the prepared SplatRenderer path when WebGL 2 compatibility or caller-provided source ordering is required.

## Related modules[​](#related-modules "Direct link to Related modules")

* [glTF](https://luma.gl/next/docs/api-reference/gltf.md)
* [Arrow](https://luma.gl/next/docs/api-reference/arrow.md)
* [Experimental GPU primitives](https://luma.gl/next/docs/api-reference/experimental/gpu-core.md)
