# @luma.gl/shaders/modules

Import predefined shader modules, their props types, and their associated helpers from this entry point. Pass the descriptors in the `modules` array when constructing a model or assembling a shader.

```
import {depthInterval, multisampledDepthInterval} from '@luma.gl/shaders/modules';



const modules = [sampleCount > 1 ? multisampledDepthInterval : depthInterval];
```

## Module catalog[​](#module-catalog "Direct link to Module catalog")

* [Math](https://luma.gl/next/docs/api-reference/shaders/sections/math.md)
* [Color and Depth](https://luma.gl/next/docs/api-reference/shaders/sections/color-and-depth.md)
* [Materials](https://luma.gl/next/docs/api-reference/shaders/sections/materials.md)
* [Geometry](https://luma.gl/next/docs/api-reference/shaders/sections/geometry.md)
* [Projection](https://luma.gl/next/docs/api-reference/shaders/sections/projection.md)
* [Interaction](https://luma.gl/next/docs/api-reference/shaders/sections/interaction.md)
