# Packages and backends

For a rendering application, install `@luma.gl/core` and `@luma.gl/engine`. Core creates the device and its GPU resources. Engine’s `Model` combines geometry and shaders and draws them into a render pass. Both backend adapters ship with Core.

## Choose packages for your task[​](#choose-packages-for-your-task "Direct link to Choose packages for your task")

| I want to…                                                            | Start here                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create buffers and textures or encode a custom pass                   | [Core](https://luma.gl/next/docs/api-reference/core.md#feature-card)                                                                                                                                                                   |
| Draw geometry, load glTF, or apply fullscreen effects                 | [Engine](https://luma.gl/next/docs/api-reference/engine.md#feature-card)                                                                                                                                                               |
| Reuse shader functions or customize how a model shades its fragments  | [Shaders](https://luma.gl/next/docs/api-reference/shaders.md#feature-card)                                                                                                                                                             |
| Compose GPU computations and pass results between operations          | [Graph](https://luma.gl/next/docs/api-reference/graph.md#feature-card)                                                                                                                                                                 |
| Explore retained scenes, compile Slang shaders, or integrate Three.js | [ANARI](https://luma.gl/next/docs/api-reference/anari.md#feature-card), [Slang](https://luma.gl/next/docs/api-reference/slang.md#feature-card), or [Three.js](https://luma.gl/next/docs/api-reference/three.md#feature-card) |

For example, to animate a colored mesh, upload its vertices to a Core buffer and pass that buffer to an Engine model. Add a shader module if several models share the same coloring function. Add Graph if a computation produces new vertex positions each frame. See [how the layers fit together](https://luma.gl/next/docs/api-guide/luma-layers.md) for a worked example and the [package reference](https://luma.gl/next/docs/api-reference.md) for individual imports.

## Choose a backend[​](#choose-a-backend "Direct link to Choose a backend")

For portable drawing, register both adapters. With `best-available`, luma.gl prefers supported WebGPU and otherwise selects WebGL 2. Handle device creation errors explicitly if your application needs to retry on another backend.

```
import {luma} from '@luma.gl/core/api';

import {webgpuAdapter} from '@luma.gl/core/webgpu';

import {webgl2Adapter} from '@luma.gl/core/webgl';



const device = await luma.createDevice({

  type: 'best-available',

  adapters: [webgpuAdapter, webgl2Adapter],

  createCanvasContext: true

});
```

* **Portable rendering:** supply WGSL for WebGPU and GLSL ES 3.00 for WebGL 2. Check device features and limits before enabling optional effects.
* **Compute pipelines or storage buffers:** request `type: 'webgpu'`. A compatible renderer alone does not guarantee support for a particular computation.
* **Existing GLSL-only rendering:** request `type: 'webgl'` or add WGSL before enabling both backends.

See [Bundling](https://luma.gl/next/docs/developer-guide/bundling.md) for adapter imports and code splitting. See the [Core backend comparison](https://luma.gl/next/docs/api-guide/background/webgpu-vs-webgl.md) for detailed differences. The [capabilities overview](https://luma.gl/next/docs/capabilities.md) links to two detailed comparisons: the [rendering and visualization matrix](https://luma.gl/next/docs/capabilities/rendering-visualization.md) and the [GPU data and compute matrix](https://luma.gl/next/docs/capabilities/gpu-data-compute.md).

## Further reading[​](#further-reading "Direct link to Further reading")

[WebGPU Fundamentals](https://webgpufundamentals.org/) and [WebGL 2 Fundamentals](https://webgl2fundamentals.org/) teach the underlying APIs. The [WebGPU samples](https://webgpu.github.io/webgpu-samples/) show individual techniques. See [Learning Resources](https://luma.gl/next/docs/api-guide/background/learning-resources.md) for specifications and glTF resources.
