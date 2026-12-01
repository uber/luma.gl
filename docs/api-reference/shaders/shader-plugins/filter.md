import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

# filterShaderPlugin

```ts
import {filterShaderPlugin} from '@luma.gl/shaders';
```

`filterShaderPlugin` is a portable scalar inclusive-range filter. It declares
the `filterValues: 'f32'` vertex input and attaches a `filter` shader module with
`enabled`, `min`, and `max` props. Defaults are `{enabled: true, min: 0, max: 1}`.

Compatible base shaders register and call the position target:

```ts
shaderAssembler.addShaderInjectionTarget({name: 'FILTER_POSITION', stage: 'vertex', glsl: {parameters: 'inout vec4 position'}}); // GLSL
shaderAssembler.addShaderInjectionTarget({name: 'FILTER_POSITION', stage: 'vertex', wgsl: {parameters: 'position: ptr<function, vec4<f32>>'}}); // WGSL
```

<Tabs groupId="shader-language">
<TabItem value="glsl" label="GLSL">

```glsl
FILTER_POSITION(gl_Position);
```

</TabItem>
<TabItem value="wgsl" label="WGSL">

```wgsl
FILTER_POSITION(&outputs.position);
```

</TabItem>
</Tabs>

The caller supplies the data and updates only shader inputs when the range
changes:

```ts
const model = new Model(device, {
  plugins: [filterShaderPlugin],
  shaderAssembler,
  bufferLayout: [{name: 'filterValues', format: 'float32', stepMode: 'instance'}],
  attributes: {filterValues: filterValueBuffer}
});

model.shaderInputs.setProps({filter: {enabled: true, min: 0.2, max: 0.8}});
```

Rejected vertices are moved outside clip space. This first version does not
support category filters, filtered-row counts, fp64 values, or storage-buffer
inputs.
