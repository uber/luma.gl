# @luma.gl/engine/api

Use Engine to build and draw models on a luma.gl device. A [Model](https://luma.gl/next/docs/api-reference/engine/model.md) brings geometry, shader inputs, and pipeline state together. Keep the model across frames and draw it into a render pass when the scene changes.

```
import {Model} from '@luma.gl/engine/api';

import type {Device} from '@luma.gl/core/api';



function drawFrame(device: Device, model: Model) {

  const pass = device.beginRenderPass({clearColor: [0, 0, 0, 1]});

  model.draw(pass);

  pass.end();

  device.submit();

}
```

The same entry point provides geometry, animation, picking, and compute utilities. Use [`@luma.gl/engine/scenegraph`](https://luma.gl/next/docs/api-reference/engine/entry-points/scenegraph.md) to arrange models in a hierarchy. Import optional features such as lighting, glTF loading, and text rendering from their [Engine subpaths](https://luma.gl/next/docs/api-reference/engine.md).

Use `OrbitControls` for 3D cameras, `FlatController` and `RectangleSelectController` for flat views, and [ComparisonSplitter](https://luma.gl/next/docs/api-reference/engine/controls/comparison-splitter.md) for a before-and-after view.

Use [HTMLTexture](https://luma.gl/next/docs/api-guide/gpu/html-in-canvas.md) to copy browser-rendered DOM content to a GPU texture. `RGBADecoder` encodes and decodes packed pixel formats.

Use [TableTransform](https://luma.gl/next/docs/api-reference/engine/tables/table-transform.md) to transform GPU table columns, and `GPUTableModel` and `GPUTableGeometry` to draw tables.
