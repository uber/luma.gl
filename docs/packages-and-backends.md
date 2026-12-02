# Packages and backends

For a rendering application, install `@luma.gl/core` and `@luma.gl/engine`. Core creates the device and its GPU resources. Engine’s `Model` combines geometry and shaders and draws them into a render pass. Both backend adapters ship with Core.

## Choose packages for your task

| I want to… | Start here |
| --- | --- |
| Create buffers and textures or encode a custom pass | [Core](/docs/api-reference/core#feature-card) |
| Draw geometry, load glTF, or apply fullscreen effects | [Engine](/docs/api-reference/engine#feature-card) |
| Reuse shader functions or customize how a model shades its fragments | [Shaders](/docs/api-reference/shaders#feature-card) |
| Compose GPU computations and pass results between operations | [Graph](/docs/api-reference/graph#feature-card) |
| Explore retained scenes, compile Slang shaders, or integrate Three.js | [ANARI](/docs/api-reference/anari#feature-card), [Slang](/docs/api-reference/slang#feature-card), or [Three.js](/docs/api-reference/three#feature-card) |

For example, to animate a colored mesh, upload its vertices to a Core buffer and pass that buffer to an Engine model. Add a shader module if several models share the same coloring function. Add Graph if a computation produces new vertex positions each frame. See [how the layers fit together](/docs/api-guide/luma-layers) for a worked example and the [package reference](/docs/api-reference) for individual imports.

## Choose a backend

For portable drawing, register both adapters. With `best-available`, luma.gl prefers supported WebGPU and otherwise selects WebGL 2. Handle device creation errors explicitly if your application needs to retry on another backend.

```ts
import {luma} from '@luma.gl/core/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {webgl2Adapter} from '@luma.gl/core/webgl';

const device = await luma.createDevice({
  type: 'best-available',
  adapters: [webgpuAdapter, webgl2Adapter],
  createCanvasContext: true
});
```

- **Portable rendering:** supply WGSL for WebGPU and GLSL ES 3.00 for WebGL 2. Check device features and limits before enabling optional effects.
- **Compute pipelines or storage buffers:** request `type: 'webgpu'`. A compatible renderer alone does not guarantee support for a particular computation.
- **Existing GLSL-only rendering:** request `type: 'webgl'` or add WGSL before enabling both backends.

See [Bundling](/docs/developer-guide/bundling) for adapter imports and code splitting. See the [Core backend comparison](/docs/api-guide/background/webgpu-vs-webgl) for detailed differences. The [capabilities overview](/docs/capabilities) links to two detailed comparisons: the [rendering and visualization matrix](/docs/capabilities/rendering-visualization) and the [GPU data and compute matrix](/docs/capabilities/gpu-data-compute).

## Further reading

[WebGPU Fundamentals](https://webgpufundamentals.org/) and [WebGL 2 Fundamentals](https://webgl2fundamentals.org/) teach the underlying APIs. The [WebGPU samples](https://webgpu.github.io/webgpu-samples/) show individual techniques. See [Learning Resources](/docs/api-guide/background/learning-resources) for specifications and glTF resources.
