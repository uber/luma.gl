# Shader Plugins

Pass a [`ShaderPlugin`](./shader-plugin.md) descriptor in the `plugins` array when constructing a model. Choose a plugin that matches the shader language and interface your model uses.

| Plugin | Import from | What the host shader provides |
| --- | --- | --- |
| [`filterShaderPlugin`](./shader-plugin.md#filtershaderplugin) | `@luma.gl/shaders` | A `FILTER_POSITION` vertex target and one scalar `filterValues` attribute per value to test. |
| [`clipShaderPlugin`](./shader-plugin.md#clipshaderplugin) | `@luma.gl/shaders` | `CLIP_POSITION` and `CLIP_COLOR` targets for rectangular clipping. |
| `depthIntervalPlugin` | `@luma.gl/engine` | A WGSL fragment shader and a single-sample depth texture. |
| `multisampledDepthIntervalPlugin` | `@luma.gl/engine` | A WGSL fragment shader and a multisampled depth texture matching the render target's sample count. |

## Depth interval filtering

Select the plugin when creating the pipeline. Both variants expose the WGSL function `filterDepthInterval(pixel, depth, coverage)`. It compares fragment depth against the bound depth texture and returns the surviving bits of the incoming coverage mask.

```ts
import {Model, depthIntervalPlugin, multisampledDepthIntervalPlugin} from '@luma.gl/engine';

const model = new Model(device, {
  source,
  plugins: [sampleCount > 1 ? multisampledDepthIntervalPlugin : depthIntervalPlugin],
  parameters: {sampleCount},
  bindings: {depthIntervalBound: depthTexture, depthIntervalCompare: compareBuffer}
});
```

Both bindings use group 1. Supply a depth texture matching the framebuffer dimensions and a 16-byte uniform buffer containing a `vec4<u32>`. Set its first component to zero to keep depths less than or equal to the bound, or nonzero to keep greater depths. Update the comparison buffer between draws to select the other side of the interval.

Pass framebuffer pixel coordinates, depth, and the host coverage mask to the helper. With a single sample, discard the fragment when the returned mask is zero. With MSAA, write the returned mask to the fragment output's `@builtin(sample_mask)` so each covered sample keeps its own comparison result.
