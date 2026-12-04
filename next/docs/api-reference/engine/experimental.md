# Experimental Engine utilities

These opt-in subpaths expose evolving utilities without adding them to the Engine root API.

| Subpath                     | Utilities                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `@luma.gl/engine/api`       | Flat-view and rectangle-selection controllers, comparison splitter, HTML textures, and packed-pixel conversion. |
| `@luma.gl/engine/materials` | Optical lighting, emissive, glass, transmission, caustics, point-light, and reflective material plugins.        |
| `@luma.gl/engine/webxr`     | XR sessions, frame scheduling, camera textures, and input rays.                                                 |

```
import {ComparisonSplitter, HTMLTexture} from '@luma.gl/engine/api';

import {glassMaterial} from '@luma.gl/engine/materials';

import {WebXRManager} from '@luma.gl/engine/webxr';
```

These APIs remain experimental. Scene renderers, shadows, transparency, and scene composition are owned by [`@luma.gl/anari`](https://luma.gl/next/docs/api-reference/anari.md). GPU graph algorithms and graph-based simulations remain in [`@luma.gl/graph`](https://luma.gl/next/docs/api-reference/graph.md).
