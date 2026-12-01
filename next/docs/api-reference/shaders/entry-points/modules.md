# @luma.gl/shaders/modules

Import predefined shader modules, their props types, and their associated helpers from this entry point. Pass the descriptors in the `modules` array when constructing a model or assembling a shader.

```
import {depthInterval, multisampledDepthInterval} from '@luma.gl/shaders/modules';



const modules = [sampleCount > 1 ? multisampledDepthInterval : depthInterval];
```

## Module catalog[​](#module-catalog "Direct link to Module catalog")

* [Precision and utility](https://luma.gl/next/docs/api-reference/shaders/sections/precision-and-utility.md)
* [Lighting and materials](https://luma.gl/next/docs/api-reference/shaders/sections/lighting-and-materials.md)
* [Projection and interaction](https://luma.gl/next/docs/api-reference/shaders/sections/projection-and-interaction.md)
