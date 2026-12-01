# Shader Plugins

Pass a [`ShaderPlugin`](./shader-plugin.md) descriptor in the `plugins` array when constructing a model. All four descriptors are exported by `@luma.gl/shaders`. Choose a plugin that matches the shader language and interface your model uses.

| Plugin | What the host shader provides |
| --- | --- |
| [`filterShaderPlugin`](./shader-plugins/filter.md) | A `FILTER_POSITION` vertex target and one scalar `filterValues` attribute per value to test. |
| [`clipShaderPlugin`](./shader-plugins/clip.md) | `CLIP_POSITION` and `CLIP_COLOR` targets for rectangular clipping. |
| [`depthIntervalPlugin`](./shader-plugins/depth-interval.md) | A WGSL fragment shader and a single-sample depth texture. |
| [`multisampledDepthIntervalPlugin`](./shader-plugins/depth-interval.md) | A WGSL fragment shader and a multisampled depth texture matching the render target's sample count. |
