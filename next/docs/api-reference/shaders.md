# Shaders

[Overview](https://luma.gl/next/docs/api-reference/shaders.md)[Programming guide](https://luma.gl/next/docs/api-guide/shaders.md)[Cookbook](https://luma.gl/next/docs/api-guide/shaders/cookbook.md)

## Overview[​](#overview "Direct link to Overview")

`@luma.gl/shaders` assembles reusable shader behavior. It resolves module dependencies, typed props and bindings, injection targets, injections, and plugins into shader source. It does not create a device or compile shaders itself. The generated Shaders API index at `/docs/api-reference/generated/shaders` contains every public descriptor, helper, built-in module, and type with source links.

## Feature card[​](#feature-card "Direct link to Feature card")

**Modules and dependencies**Package shader behavior once and assemble dependencies in deterministic order.

**Typed props and bindings**Describe CPU-facing configuration and shader-visible resources together.

**Hooks and injections**Extend stable shader contracts without copying whole shader programs.

**Plugins**Bundle modules, bindings, and source changes into configurable rendering features.

**WGSL and GLSL paths**Share one feature model while supplying source for WebGPU and WebGL 2.

[Compare backend support](https://luma.gl/next/docs/capabilities/rendering-visualization.md).

## How the pieces fit together[​](#how-the-pieces-fit-together "Direct link to How the pieces fit together")

| Concept          | Responsibility                                                                                               | Example                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| Shader source    | Defines entry points and the algorithm the GPU executes                                                      | A vertex transform and fragment color calculation |
| `ShaderModule`   | Packages GLSL or WGSL source, uniforms, bindings, and dependencies                                           | Lighting calculations and material parameters     |
| `ShaderPlugin`   | Contributes injection targets, injections, vertex inputs, and inter-stage variables, with an optional module | Clipping, filtering, or tinting                   |
| Injection target | Declares a callable extension point in the host shader                                                       | `FILTER_COLOR(color)`                             |
| Injection        | Adds language-specific source to a callable target or built-in target                                        | Multiply the color inside `FILTER_COLOR`          |
| Shader assembler | Resolves dependencies and contributions into shader source                                                   | Select WGSL for WebGPU or GLSL for WebGL          |
| `ShaderInputs`   | Updates module props and manages their uniform/binding representation                                        | Change a material color between draws             |
| `Model`          | Creates a render pipeline, binds resources, and draws                                                        | Render geometry with optional plugins             |

A host shader computes a value, calls a callable target, and uses the modified value. A plugin can declare that target, contribute injections to it, or do both. The assembler collects declarations before resolving consumers, selects language variants, and emits a no-op function when a declared target has no injections. Shader code must still call the function: assembly does not infer where behavior belongs.

A `ShaderPlugin` can attach a `ShaderModule` through its `module` field and use `injections` to call the module's functions at a named target or built-in anchor. An injection can supply GLSL and WGSL variants so the same plugin works on WebGL and WebGPU.

In GLSL, attributes and varyings can be declared at global scope. WGSL includes them in the shader entry points' input and output interfaces. When a plugin declares vertex inputs or inter-stage variables, the assembler extends those interfaces and assigns available locations. The application still creates and updates the vertex buffers. For example, deck.gl's brushing extension supplies the target-position attribute data while the shader plugin adds the vertex input and passes visibility to the fragment shader.

Start with the [Shader Injection guide](https://luma.gl/next/docs/api-guide/shaders/shader-injection.md) for a provider/consumer example with GLSL and WGSL variants. Then read [ShaderModule](https://luma.gl/next/docs/api-reference/shaders/shader-module.md) for uniform contracts and dependencies, and [Shader Assembly](https://luma.gl/next/docs/api-guide/shaders/shader-assembly.md) for assembly mechanics.

## Package entry points[​](#package-entry-points "Direct link to Package entry points")

| Import path                                                                                                    | Use it for                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@luma.gl/shaders/assembler`](https://luma.gl/next/docs/api-reference/shaders/entry-points/assembler.md) | Define modules and plugins and assemble shader programs.                                                                                                                                     |
| [`@luma.gl/shaders/modules`](https://luma.gl/next/docs/api-reference/shaders/entry-points/modules.md)     | Use built-in shader code for math, color, lighting, and depth filtering.                                                                                                                     |
| [`@luma.gl/shaders/plugins`](https://luma.gl/next/docs/api-reference/shaders/entry-points/plugins.md)     | Extend host shaders with predefined filtering and clipping plugins.                                                                                                                          |
| [`@luma.gl/shaders/glsl`](https://luma.gl/next/docs/api-reference/shaders/entry-points/glsl.md)           | Assemble and inspect GLSL.                                                                                                                                                                   |
| `@luma.gl/shaders/wgsl`                                                                                        | Assemble WGSL with `WGSLShaderAssembler` and inspect bindings with `scanWGSLInterface`. See [WGSL Bindings and Assembly](https://luma.gl/next/docs/api-guide/shaders/wgsl-bindings.md). |
| [`@luma.gl/shaders/types`](https://luma.gl/next/docs/api-reference/shaders/entry-points/types.md)         | Describe shader types and calculate memory layouts.                                                                                                                                          |

Use `@luma.gl/shaders/glsl` for `GLSLShaderAssembler` and GLSL assembly helpers, or `@luma.gl/shaders/wgsl` for `WGSLShaderAssembler`, WGSL assembly, interface scanning and binding diagnostics. The language entries share the abstract `ShaderAssembler` contract and common module logic, while keeping the other assembly backend out of application bundles. See [ShaderAssembler](https://luma.gl/next/docs/api-reference/shaders/shader-assembler.md) for explicit assembler ownership.

## When to use it[​](#when-to-use-it "Direct link to When to use it")

Use Shaders when shader behavior must be shared, configured, or composed. Use plain WGSL or GLSL for a tiny one-off shader. Move up to [Engine](https://luma.gl/next/docs/api-reference/engine.md) when the assembled shader needs geometry, inputs, a pipeline, and draw lifecycle management.

## Live example[​](#live-example "Direct link to Live example")

Toggle the module behavior in the running example and compare the reusable module inputs with the assembled WGSL/GLSL application that Engine submits.

* Inspect

  Dependencies, module props, assembled source, uniforms, and rendered output

* Composition

  ShaderModule descriptors consumed through ShaderInputs and Model

* Portability

  Parallel WGSL and GLSL paths on the best available backend

* Cost

  Assembly happens before pipeline creation; steady-state draws reuse the result

[Open full page](https://luma.gl/next/examples/tutorials/shader-modules)[View source](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/shader-modules)

\[x]Include lighting module

* Dependencies

  color → lighting

* Hook

  `fragmentColor(baseColor)`

* Injection

  lighting::shade

* Uniforms

  lighting.intensity

Assembled teaching source

```
// module: color
fn applyColor(base: vec3<f32>) -> vec3<f32> { return base; }

// module: lighting
fn shade(base: vec3<f32>) -> vec3<f32> { return applyColor(base) * 0.85; }
```

Loading interactive example…

## Core concepts[​](#core-concepts "Direct link to Core concepts")

* shader moduleReusable shader behavior with source, dependencies, typed props or bindings, and optional injection points.

  Reusable shader behavior with source, dependencies, typed props or bindings, and optional injection points.

* bindingThe connection that makes a buffer, texture, sampler, or uniform block available to shader code.

  The connection that makes a buffer, texture, sampler, or uniform block available to shader code.

* hookA named extension point in shader source that modules or plugins may call or implement.

  A named extension point in shader source that modules or plugins may call or implement.

* injectionShader source inserted at a declared hook or source location during assembly.

  Shader source inserted at a declared hook or source location during assembly.

* pluginA configurable shader extension that selects modules, bindings, and source changes for a rendering feature.

  A configurable shader extension that selects modules, bindings, and source changes for a rendering feature.

* pipelineCompiled shader stages plus fixed GPU state used for rendering or compute work.

  Compiled shader stages plus fixed GPU state used for rendering or compute work.

## Workflows[​](#workflows "Direct link to Workflows")

1. [Learn the workflow](https://luma.gl/next/docs/api-guide/shaders.md)Build the mental model before choosing classes.
2. [Copy a focused recipe](https://luma.gl/next/docs/api-guide/shaders/cookbook.md)Start from a complete, small task.
3. [Check the complete API](https://luma.gl/next/docs/api-reference/generated/shaders.md)Confirm exact types, defaults, and ownership.

The [Shaders cookbook](https://luma.gl/next/docs/api-guide/shaders/cookbook.md) covers authoring modules, exposing props, adding injection targets, injecting source, composing dependencies, and creating plugins.

## API index[​](#api-index "Direct link to API index")

Composable shader modules, dependencies, hooks, injections, plugins, and portable assembly.

* Modules and dependencies
* Props and bindings
* Hooks and injections
* Assembly
* Plugins
* Portability and catalogs

The [generated <!-- -->Shaders<!-- --> API index](https://luma.gl/next/docs/api-reference/generated/shaders.md) is the exhaustive, source-linked inventory of every public value and TypeScript export. The curated pages explain how the related families fit together.

Browse [Shader Modules](https://luma.gl/next/docs/api-reference/shaders/entry-points/modules.md) for reusable shader code and [Shader Plugins](https://luma.gl/next/docs/api-reference/shaders/entry-points/plugins.md) for ready-made filtering and clipping.

## Limits and compatibility[​](#limits-and-compatibility "Direct link to Limits and compatibility")

* A module may provide WGSL, GLSL, or both. The selected backend requires a compatible source path.
* Shaders assembles text and metadata; Core adapters perform validation and compilation.
* Dependency order is deterministic, but conflicting target or binding contracts remain author errors.
* Plugins should state their source, binding, and backend requirements explicitly.

## Related modules[​](#related-modules "Direct link to Related modules")

[Shaders](https://luma.gl/next/docs/api-reference/shaders.md)[Engine](https://luma.gl/next/docs/api-reference/engine.md)[Core](https://luma.gl/next/docs/api-reference/core.md)[GPU Core](https://luma.gl/next/docs/api-reference/experimental/gpu-core.md)

* Use [Engine](https://luma.gl/next/docs/api-reference/engine.md) to bind module props and draw a `Model`.
* Use [Core](https://luma.gl/next/docs/api-reference/core.md) for the resources and pipelines that compile assembled source.
* Shader modules can also be consumed by GPU Core render and compute nodes.

## Standalone shader contracts[​](#standalone-shader-contracts "Direct link to Standalone shader contracts")

`@luma.gl/shaders` has no dependency on core or a GPU device. Import shader value types, `ShaderLayout`, `TextureFormat`, sampler options, `getVariableShaderTypeInfo`, and `makeShaderBlockLayout` from `@luma.gl/shaders/types`. WGSL interface and binding scanners are available from `@luma.gl/shaders/wgsl`. Core re-exports its existing contracts and scanner entry points from these implementations, preserving constructor and function identity.

Shader modules describe resource bindings without owning GPU resources. PBR material, scene and IBL props accept a resource type parameter, for example `PBRMaterialProps<Texture>` when using core textures. Core validates and binds concrete Buffer, Texture and Sampler resources. Device-backed area-light lookup allocation is `createAreaLightLTCTextures` from `@luma.gl/engine`; the shader definitions remain in shaders.
