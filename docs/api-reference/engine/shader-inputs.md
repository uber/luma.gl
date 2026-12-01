import {DocumentationBadge, DocumentationBadges} from '@site/src/components/docs/documentation-badges';
import {EngineDocsTabs} from '@site/src/components/docs/engine-docs-tabs';
import {DocumentationContract} from '@site/src/components/docs/foundation-docs';

# ShaderInputs

<EngineDocsTabs group="model" active="shader-inputs" />

`ShaderInputs` stores per-module uniform values and binding values for shader modules.
It is the glue between engine classes like [`Model`](/docs/api-reference/engine/model) and [`Computation`](/docs/api-reference/engine/compute/computation) and the uniform layouts defined by `@luma.gl/shaders` modules.

<DocumentationContract title="ShaderInputs" rows={[
  {label: 'Role', value: 'Bridge shader-module props to uniform and binding values'},
  {label: 'Construction', value: 'A module map plus optional warning policy'},
  {label: 'Updates', value: 'setProps() merges values by declared module schema'},
  {label: 'Ownership', value: 'Does not take ownership of externally supplied GPU resources'},
  {label: 'Portability', value: 'Uses shared module descriptors across WGSL and GLSL'},
  {label: 'Performance', value: 'Update changed props; reuse the manager across draws'}
]} />

## Usage

```typescript
import {ShaderInputs} from '@luma.gl/engine';
import {picking} from '@luma.gl/shaders';

const shaderInputs = new ShaderInputs({picking});
shaderInputs.setProps({
  picking: {
    isActive: true,
    highlightedObjectIndex: 5
  }
});
```

For the `uniformTypes` descriptor syntax that drives nested uniform handling,
see [Core Shader Types](/docs/api-reference/core/shader-types).

## Types

### `ShaderInputsOptions`

```ts
export type ShaderInputsOptions = {
  disableWarnings?: boolean;
  trackUniformChanges?: boolean;
};
```

- `disableWarnings` - do not warn about props for unknown modules.
- `trackUniformChanges` (default `false`) - opt-in change tracking. See [Uniform change tracking](#uniform-change-tracking).

## Properties

### `modules`

Resolved shader modules, including module dependencies.

### `moduleUniforms`

Per-module uniform values.

### `moduleUniformRevisions`

Per-module revision of the uniform values. `setProps()` increments the revision of a module when it stores new uniform values for that module.

### `moduleBindings`

Per-module binding values.

## Methods

### `constructor(modules, options?)`

Creates a `ShaderInputs` instance for one or more shader modules.

### `destroy(): void`

Currently a no-op placeholder for symmetry with other engine resource managers.

### `setProps(props): void`

Updates one or more modules by calling each module's `getUniforms()` function and splitting the result into uniforms and bindings.

<DocumentationBadges>
  <DocumentationBadge tone="version">From v9.3</DocumentationBadge>
</DocumentationBadges>

If a module declares composite `uniformTypes`, `setProps()` preserves nested
struct and array shapes at the module boundary and merges partial updates by the
declared schema.

### `getModules(): ShaderModule[]`

Returns the registered modules, including resolved dependencies.

### `addModules(modules: ShaderModule[]): void`

Registers modules after construction and resolves their dependencies before
initializing uniform and binding state. Use this when the full module set is not
known when the `ShaderInputs` instance is created; subsequent `setProps()`,
`getUniformValues()`, and `getBindingValues()` calls include the added modules.

### `getUniformValues(): Partial<Record<string, Record<string, UniformValue>>>`

Returns the current uniform values grouped by module.

### `getChangedUniformValues(consumedRevisions): Partial<Record<string, Record<string, UniformValue>>>`

Returns the uniform values of the modules whose revision differs from the revision in `consumedRevisions`, and writes the current revisions into `consumedRevisions`. Each consumer keeps its own record. `Model` uses this method when `trackUniformChanges` is enabled.

### `getBindingValues(): Record<string, Binding | TextureBindingSource>`

Merges all module bindings into a single binding map suitable for a `Model` or `Computation`, including engine texture binding sources such as `DynamicTexture` and `VideoTexture`.

### `getDebugTable(): Record<string, Record<string, unknown>>`

Returns a table-like object that is useful with `console.table()` or luma logging.

## Uniform change tracking

By default, `Model.updateShaderInputs()` sends the uniforms of all modules to its uniform store at each draw. The store flattens and compares all values, and it uploads only the blocks that changed. Values that you change in place in the object from `getUniformValues()` are uploaded at the next `updateShaderInputs()`.

With `trackUniformChanges: true`:

- `setProps()` compares the new values with the stored values. If no value changes, it keeps the module's uniforms object and its revision.
- `Model.updateShaderInputs()` sends only the modules whose revision changed since the last call on that model.
- Values that you change in place in the object from `getUniformValues()` are not uploaded. Supply changed values with `setProps()`. A value given to `setProps()` that is the stored object or array itself always counts as changed.

```ts
const model = new Model(device, {vs, fs, modules: [picking, lighting], trackUniformChanges: true});
// or: new ShaderInputs(modules, {trackUniformChanges: true})
```

## Remarks

- `ShaderInputs` does not upload GPU buffers by itself. Engine classes use it together with an internal `UniformStore`.
- Unknown module names are ignored and warn by default unless `disableWarnings` is enabled.
- Composite uniform values stay nested in `ShaderInputs`, while `UniformStore`
  and `ShaderBlockWriter` flatten them internally for packing.
