# Shader Plugin Catalog

`@luma.gl/shaders` offers a set of predefined plugins.

Pass a [`ShaderPlugin`](./shader-plugin.md) descriptor in the `plugins` array when constructing a model.

| Plugin | What the host shader provides |
| --- | --- |
| [`filterPlugin`](./shader-plugins/filter.md) | **`FILTER_POSITION`** vertex shader target. **`filterValues`** scalar column, with one value tested per row. |
| [`clipPlugin`](./shader-plugins/clip.md) | `CLIP_POSITION` and `CLIP_COLOR` targets for rectangular clipping. |
| [`depthIntervalPlugin`](./shader-plugins/depth-interval.md) | A WGSL fragment shader and a single-sample depth texture. |
| [`multisampledDepthIntervalPlugin`](./shader-plugins/depth-interval.md) | A WGSL fragment shader and a multisampled depth texture matching the render target's sample count. |
