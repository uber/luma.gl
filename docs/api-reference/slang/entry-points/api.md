# @luma.gl/slang/api

Use `transpileSlang` to compile one shader entry point to WGSL or GLSL ES 3.00.
Use `transpileSlangWGSL` to compile a program with multiple WGSL entry points.
The compiled results include metadata for binding shader resources and uniforms.

```ts
import {transpileSlang, transpileSlangWGSL} from '@luma.gl/slang/api';
```

Start with [Compile your first shader](../README.md#compile-your-first-shader) and see
[Reflection](../reflection.md) for the returned metadata.
