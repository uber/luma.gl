---
title: "@luma.gl/engine/splats"
description: GPU-native Gaussian splat rendering, streaming, shading, picking, and formats in luma.gl.
---

import {GaussianSplatsExample} from '@site/src/examples';
import {SplatsDocsTabs} from '@site/src/components/docs/splats-docs-tabs';

# @luma.gl/engine/splats

<SplatsDocsTabs active="overview" />

`@luma.gl/engine/splats` provides GPU-native Gaussian splat rendering. It owns prepared
splat data, directional spherical harmonics, semantic filtering, GPU picking, hierarchy traversal,
bounded residency, decoded Khronos glTF attributes, covariance projection, depth ordering, and
render models without depending on Apache Arrow, loaders.gl, glTF packages, or deck.gl.

Install it with `yarn add @luma.gl/engine`.

## Interactive Gaussian splat showcase

Orbit two copies of a scanned cat figurine. On WebGPU, a moving glass pane passes between them.
The viewer loads a 2 MB SPZ capture containing 105,128 splats. [CC0 model and attribution](https://github.com/raymondyfei/SharedTestModels/tree/92aec9410cd3cbc661d4c4e3c5e8c78157357988).

<GaussianSplatsExample embedded embeddedHeight={640} showStats={false} />

[Open the full Gaussian splat showcase](/examples/showcase/gaussian-splats).

## Choose a topic

| Topic | Use it for |
| --- | --- |
| [Renderers](/docs/api-reference/splats/renderers) | Prepared, command-graph, segmented, and paged rendering contracts. |
| [Data and shading](/docs/api-reference/splats/data-and-shading) | Source columns, covariance, spherical harmonics, semantics, and updates. |
| [Picking and scenes](/docs/api-reference/splats/picking-and-scenes) | GPU picking and mixed mesh-and-splat scenes. |
| [Streaming and residency](/docs/api-reference/splats/streaming-and-residency) | Bounded residency, hierarchy traversal, and foveated LOD. |
| [Formats and loaders](/docs/api-reference/splats/formats-and-loaders) | Khronos glTF splats, 3D Tiles, SPZ, Arrow, and loaders. |
| [Training](./training.md) | Fit splats to calibrated images with `@luma.gl/engine/splats/training` and load COLMAP captures with `@luma.gl/engine/splats/training/colmap`. |

## Limits and compatibility

The graph renderers, GPU ordering, and storage-backed features require WebGPU. RAD hierarchy
selection and generic residency can run on CPU-only data, including in an application-owned worker.
Use the prepared SplatRenderer path when WebGL 2 compatibility or caller-provided source ordering
is required.

## Related modules

- [glTF](/docs/api-reference/gltf)
- [Arrow](/docs/api-reference/arrow)
- [Experimental GPU primitives](/docs/api-reference/experimental/gpu-core)
