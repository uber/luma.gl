# @luma.gl/shaders/glsl

[Shader Assembler](https://luma.gl/next/docs/api-reference/shaders/shader-assembler.md)[Shader parsing](https://luma.gl/next/docs/api-reference/shaders/entry-points/glsl.md)[WGSL](https://luma.gl/next/docs/api-reference/shaders/entry-points/wgsl.md)

Import `GLSLShaderAssembler` to assemble a vertex and fragment shader pair, or `getShaderInfo` to inspect a GLSL source string.

## Functions[​](#functions "Direct link to Functions")

### getShaderInfo[​](#getshaderinfo "Direct link to getShaderInfo")

Returns information extracted from shader source code

```
function getShaderInfo(shaderSource: string, defaultName?: string): {

  name: string;

  language: 'glsl' | 'wgsl';

  version: number;

}
```

Returns:

* `name`: `SHADER_NAME` define, supplied default name, or `'unnamed'`.
* `language`: always `'glsl'`; this helper does not parse WGSL.
* `version`: GLSL version `100` or `300`; missing `#version` defaults to `100`. Other versions throw.
