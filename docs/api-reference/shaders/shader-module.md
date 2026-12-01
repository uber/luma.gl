import {DocumentationBadge, DocumentationBadges} from '@site/src/components/docs/documentation-badges';
import {ShadersDocsTabs} from '@site/src/components/docs/shaders-docs-tabs';
import {DocumentationContract} from '@site/src/components/docs/foundation-docs';

# ShaderModule

<ShadersDocsTabs active="shader-module" />

`ShaderModule` lets applications define reusable shader functionality. Applications pass shader modules to the [`ShaderAssembler`](/docs/api-reference/shaders/shader-assembler) directly or through engine classes such as [`Model`](/docs/api-reference/engine/model) and [`Computation`](/docs/api-reference/engine/compute/computation).

A shader module can provide WGSL or GLSL source code (or both), shader-facing uniform descriptors, resource bindings, dependencies, and defines.

The assembler resolves dependencies, prepends module source, and returns the assembled source and a combined uniform getter.

For the composition model, see
[Shader Assembly](/docs/api-guide/shaders/shader-assembly).

<DocumentationContract title="ShaderModule" rows={[
  {label: 'Languages', value: 'WGSL source, GLSL vertex/fragment source, or both'},
  {label: 'Dependencies', value: 'Resolved transitively and de-duplicated in deterministic order'},
  {label: 'Props and bindings', value: 'Typed descriptors mapped through getUniforms()'},
  {label: 'Assembly output', value: 'Combined source, uniforms, bindings, and dependency metadata'},
  {label: 'Cost', value: 'Assemble before pipeline creation and reuse the result'}
]} />

## Usage

Attach modules through an engine class:

```typescript
import {Model} from '@luma.gl/engine';

const model = new Model(device, {
  source: wgslSource,
  vs: glslVertexSource,
  fs: glslFragmentSource,
  modules: [color]
});
```

Or pass modules directly to `ShaderAssembler`.

To define a new shader module, create a descriptor that brings together the
source, uniforms, and dependencies that belong to one reusable
shader feature:

```typescript
import type {ShaderModule} from '@luma.gl/shaders/assembler';

type MyShaderModuleProps = {
  intensity: number;
};

export const myShaderModule = {
  name: 'my-shader-module',
  source: '...',
  vs: '...',
  fs: '...',
  uniformTypes: {
    intensity: 'f32'
  },
  dependencies: [],
  getUniforms: props => ({intensity: props.intensity})
} as const satisfies ShaderModule<MyShaderModuleProps>;
```

Use `source` for WGSL, `vs` and `fs` for GLSL stage source, or all three when
the module supports both backends. `uniformTypes` declares shader-facing
layouts; `getUniforms` maps application props to the uniforms and bindings
consumed by the shader; `dependencies` brings in other modules first.

## Fields

#### `props`, `uniforms`, `bindings`

- `props?`, `uniforms?`, `bindings?` - Type-inference fields. They are not
  currently used as runtime values.

#### `name`

- `name` (string) - The name of the shader module.

#### `source`

- `source?` (string) - WGSL code contributed by the module.

#### `vs`

- `vs?` (string) - GLSL vertex shader code contributed by the module.

#### `fs`

- `fs?` (string) - GLSL fragment shader code contributed by the module.

#### `uniformTypes` (_Object_) - Uniform shader types

The `uniformTypes` map describes the shader-facing uniform layout for the
module. Primitive uniform leaves use string shader types such as `'f32'`,
`'vec3<f32>'`, and `'mat4x4<f32>'`.

<DocumentationBadges>
  <DocumentationBadge tone="version">From v9.3</DocumentationBadge>
</DocumentationBadges>

luma.gl also supports composite uniform descriptors:

- structs use object literals
- fixed-size arrays use `[elementType, length]`

See [Core Shader Types](/docs/api-reference/core/shader-types) for the
descriptor syntax, TypeScript inference, array handling, and how nested values
flow through `ShaderInputs` and uniform-buffer packing.

#### `propTypes` (_Object_) - Uniform JS prop types

#### `defaultUniforms` (_Object_) - Default uniform values

#### `getUniforms` (_function_) - Function that maps props to uniforms and bindings

When `getUniforms` is not provided, shaders validates props using
`propTypes` and returns the matching values.

#### `bindingLayout` (_Array_) - Logical bind-group assignment for bindings

Each entry has `name` and `group`. For current bind-group guidance, see
[Bind Groups and Bindings](/docs/api-guide/gpu/gpu-bindings).

#### `firstBindingSlot` (_Number_) - Preferred WGSL auto-binding start slot

This affects module-owned WGSL `@binding(auto)` relocation.

#### `defines` (_Object_) - Constant defines to be injected into shader

#### `implements` (string, optional)

Declares an exclusive named shader interface, for example
`{name: 'project32', implements: 'projection'}` or
`{name: 'project64', implements: 'projection'}`. The interface name describes a
shared shader contract; it does not verify function signatures or uniform layouts.

Only one distinct module may implement a given interface in an assembly. The
assembler checks the complete dependency graph, including default modules and
transitive dependencies, and rejects conflicting providers in either input order.
Repeated references to the same module object are allowed and deduplicated.
Modules without `implements` keep their existing behavior.

Choose a provider explicitly by including only that implementation. There is no
last-module-wins precedence or automatic dependency substitution: `dependencies`
still requires concrete module objects. If a required dependency implements the
same interface as another selected module, assembly fails rather than dropping
the dependency or leaving its dependent incomplete. Remove a conflicting default
module before adding an alternative provider.

This proof of concept supports one interface name per module. Interface-based
requirements and provider substitution are future design work.

#### `dependencies` (_Array_) - Shader modules that this module depends on

Dependencies are resolved before the module source is assembled.

#### `deprecations` (_Array_) - Deprecated APIs detected during assembly

If `deprecations` is supplied, `assembleShaders` will scan shader source code for the deprecated constructs and issue a console warning if found. Each API is described in the following format:

- `type`: `uniform <type>` or `function`
- `old`: name of the deprecated uniform/function
- `new`: name of the new uniform/function
- `deprecated`: whether the old API is still supported.

#### `instance` (_Object_) - Runtime initialization state

Generated by `initializeShaderModule()` or shader assembly. Application module
descriptors should normally leave this unset.

### Statically defining Uniforms

If the uniforms of this module can be directly pulled from user props, they may
be declaratively defined by a `defaultUniforms` object:

```typescript
{
  name: 'my-shader-module',
  defaultUniforms: {center: [0.5, 0.5], strength: 0.9},
  uniformTypes: {center: 'vec2<f32>', strength: 'f32'}
}
```

At runtime, this map will be used to generate the uniforms needed by the shaders. If either `strength` or `center` is present in the user's module props, then the user's value will be used; otherwise, the default value in the original definition will be used.

### Dynamically defining Uniforms

The shader module may want to perform more complex logic when mapping the
user's module props to uniforms. This can be achieved using `getUniforms()`:

```typescript
{
  name: 'my-shader-module',
  uniformTypes: {center: 'vec2<f32>', strength: 'f32'},
  getUniforms: ({intensity}) => {
    return {
      strength: Math.sqrt(intensity),
      center: intensity > 0 ? [0.5, 0.5] : [0, 0]
    };
  }
}
```

## Adding Injections

Use a named [`ShaderPlugin`](/docs/api-reference/shaders/shader-plugin) for target or
anchor injections. A plugin can attach this module through its `module` field and
select GLSL or WGSL source for each injection.

## Functions

#### `initializeShaderModule()`

```ts
initializeShaderModule(module: ShaderModule): void
```

Initializes one module's dependencies, parsed deprecations, prop validators,
and default uniforms. Assembly calls this as needed.

#### `initializeShaderModules()`

```ts
initializeShaderModules(modules: ShaderModule[]): void
```

Initializes each module in an array.

#### `getShaderModuleUniforms()`

```ts
getShaderModuleUniforms(
  module: ShaderModule,
  props?: Record<string, unknown>,
  oldUniforms?: Record<string, ShaderModuleUniformValue>
): Record<string, Binding | ShaderModuleUniformValue>
```

Returns the uniforms and bindings produced for one module update. When the
module has `getUniforms` and `props` are supplied, shaders calls
`getUniforms(props, oldUniforms || defaultUniforms)`. Otherwise it validates
and returns matching props through `propTypes`.

#### `getShaderModuleDependencies()`

```ts
getShaderModuleDependencies(modules: ShaderModule[]): ShaderModule[]
```

Returns modules and transitive dependencies sorted so dependencies are assembled
before modules that use them.

#### `checkShaderModuleDeprecations()`

```ts
checkShaderModuleDeprecations(
  shaderModule: ShaderModule,
  shaderSource: string,
  log: any
): void
```

Checks shader source against the module's deprecation definitions and logs
matching warnings or removals.

### `sourceLanguage` and source-language modules

When `sourceLanguage` names an application-registered transpiler, `source`
contains reusable code in that language. The assembler combines it with modules'
dependencies and the application translation unit before compilation. Set the
same `sourceLanguage` on the application shader. Native shader code and injections
continue to use the target GLSL/WGSL language. See
[application-owned transpilers](./shader-assembler#application-owned-transpilers).
