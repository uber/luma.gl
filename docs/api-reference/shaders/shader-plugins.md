# Shader Plugin Catalog

`@luma.gl/shaders` offers a set of predefined plugins.

Pass a [`ShaderPlugin`](./shader-plugin.md) descriptor in the `plugins` array when constructing a model.

| Plugin | What the host supplies | What the descriptor adds |
| --- | --- | --- |
| [`filterPlugin`](./shader-plugins/filter.md) | **`FILTER_POSITION`** vertex shader target. **`filterValues`** scalar column, with one value tested per row. | Declares the vertex input and injects a range check that moves rejected vertices outside clip space. |
| [`clipPlugin`](./shader-plugins/clip.md) | **`CLIP_POSITION`** vertex target and **`CLIP_COLOR`** fragment target. | Injects clipping at both targets and carries `clipCoordinates` from vertex to fragment for per-pixel clipping. |
