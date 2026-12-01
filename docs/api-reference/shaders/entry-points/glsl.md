import {ShadersDocsTabs} from '@site/src/components/docs/shaders-docs-tabs';

# @luma.gl/shaders/glsl

<ShadersDocsTabs group="execution" active="shader-info" />

Import `GLSLShaderAssembler` to assemble a vertex and fragment shader pair, or `getShaderInfo` to inspect a GLSL source string.

## Functions

### getShaderInfo

Returns information extracted from shader source code

```typescript
function getShaderInfo(shaderSource: string, defaultName?: string): {
  name: string;
  language: 'glsl' | 'wgsl';
  version: number;
}
```

Returns:
- `name`: `SHADER_NAME` define, supplied default name, or `'unnamed'`.
- `language`: always `'glsl'`; this helper does not parse WGSL.
- `version`: GLSL version `100` or `300`; missing `#version` defaults to `100`. Other versions throw.
