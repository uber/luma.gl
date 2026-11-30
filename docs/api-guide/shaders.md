# Overview

[Overview](https://luma.gl/docs/api-reference/shaders.md)[Programming guide](https://luma.gl/docs/api-guide/shaders.md)[Cookbook](https://luma.gl/docs/api-guide/shaders/cookbook.md)

luma.gl applications must provide the shader source code that will ultimately run on the GPU. Such code must be provided as WGSL and/or GLSL depending on which backend(s) are targeted. luma.gl helps assemble that source, bind its inputs, and run it through the engine APIs.

For an introduction to modules, plugins, injection targets, injections, and their ownership boundaries, start with the [Shaders module overview](https://luma.gl/docs/api-reference/shaders.md).

| Question                                                                   | Guide page                                                                                                        | Main reference pages                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How does luma.gl combine application source with reusable shader code?     | [Shader Assembly](https://luma.gl/docs/api-guide/shaders/shader-assembly.md)                                      | [`ShaderAssembler`](https://luma.gl/docs/api-reference/shaders/shader-assembler.md), [`ShaderModule`](https://luma.gl/docs/api-reference/shaders/shader-module.md), [`ShaderPlugin`](https://luma.gl/docs/api-reference/shaders/shader-plugin.md) |
| How do I let optional features customize a base shader without copying it? | [Shader Injection](https://luma.gl/docs/api-guide/shaders/shader-injection.md)                                    | [`ShaderPlugin`](https://luma.gl/docs/api-reference/shaders/shader-plugin.md), [`ShaderAssembler`](https://luma.gl/docs/api-reference/shaders/shader-assembler.md)                                                                                |
| How do I keep one rendering feature available on WebGPU and WebGL 2?       | [Writing Portable Shaders](https://luma.gl/docs/api-guide/shaders/writing-portable-shaders.md)                    | [`Model`](https://luma.gl/docs/api-reference/engine/model.md), [`WGSL Support`](https://luma.gl/docs/api-reference/shaders/wgsl-support.md)                                                                                                       |
| How do I preserve more than `f32` precision across WebGPU and WebGL 2?     | [GPU Floating-Point Precision Techniques](https://luma.gl/docs/api-guide/shaders/gpu-floating-point-precision.md) | [`fp64`](https://luma.gl/docs/api-reference/shaders/shader-modules/fp64.md), [`fp64arithmetic`](https://luma.gl/docs/api-reference/shaders/shader-modules/fp64-arithmetic.md)                                                                     |
| How do I run image effects or other fullscreen texture stages?             | [Shader Passes](https://luma.gl/docs/api-guide/shaders/shader-passes.md)                                          | [`EffectRenderer`](https://luma.gl/docs/api-reference/engine/passes/effect-renderer.md)                                                                                                                                                           |

Related reference topics:

* [Core Shader Types](https://luma.gl/docs/api-reference/core/shader-types.md) defines the descriptors used by `ShaderModule.uniformTypes`.
* [Shader Inputs](https://luma.gl/docs/api-guide/engine/shader-inputs.md) explains the engine-side bridge from module props to uniform buffers and bindings.
* [Bind Groups and Bindings](https://luma.gl/docs/api-guide/gpu/gpu-bindings.md) explains named shader resources and logical bind groups.

For runnable examples, see the [Shader Modules](https://luma.gl/docs/tutorials/shader-modules.md), [Shader Injection](https://luma.gl/docs/tutorials/shader-injection.md), [Shader Plugins](https://luma.gl/docs/tutorials/shader-plugins.md), and [Lighting](https://luma.gl/docs/tutorials/lighting.md) tutorials.
