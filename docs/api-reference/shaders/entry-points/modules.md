# @luma.gl/shaders/modules

Import predefined shader modules, their props types, and their associated helpers from this entry point. Pass the descriptors in the `modules` array when constructing a model or assembling a shader.

```ts
import {depthInterval, multisampledDepthInterval} from '@luma.gl/shaders/modules';

const modules = [sampleCount > 1 ? multisampledDepthInterval : depthInterval];
```

## Module catalog

- [Precision and utility](../sections/precision-and-utility.md)
- [Lighting and materials](../sections/lighting-and-materials.md)
- [Projection and interaction](../sections/projection-and-interaction.md)
