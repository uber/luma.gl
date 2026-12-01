---
title: Choosing a luma.gl API layer
description: Choose between Shaders, Engine, Core, and GPU Core based on the amount of GPU control and orchestration your application needs.
---

import {ApiOverviewDocsTabs} from '@site/src/components/docs/api-overview-docs-tabs';

# Choosing a luma.gl API layer

<ApiOverviewDocsTabs active="overview" />

The luma.gl API enables portable GPU applications on WebGPU or WebGL 2. Choose the highest-level
layer that expresses the work clearly, then move down only when the application needs more control.

| If you need to… | Start with |
| --- | --- |
| Render geometry, manage redraws, animate, or pick objects | **Engine** |
| Create and control buffers, textures, passes, pipelines, and submission | **Core** |
| Compose reusable WGSL/GLSL behavior | **Shaders** |
| Schedule several dependent WebGPU operations with indirect work or transient storage | **GPU Core** |

Start with [How luma.gl fits together](/docs/api-guide/luma-layers) for one small rendered
application viewed through each layer and concrete guidance on when to move up or down.

## Engine

The engine API provides higher-level classes like `Model`, `AnimationLoop`, `BufferTransform`,
`TextureTransform`, and `Computation`. Its
[shared animation system](/docs/api-guide/engine/animation) adds keyframe tracks, clips, weighted
mixing, crossfades, and portable morph-target deformation. Scenegraphs are included, while
[glTF loading, physical materials, skeletal animation, and morph animation](/docs/api-reference/gltf)
live in the format-specific `@luma.gl/engine/gltf` module.

The experimental [`SceneRenderer`](/docs/api-reference/anari/scene-renderer) and
[`DeferredSceneRenderer`](/docs/api-reference/anari/deferred-scene-renderer) consume
format-independent scene descriptions instead of introducing a second glTF renderer. Their
[physical lighting environments](/docs/api-reference/anari/pbr-environment) can be prepared
from caller-owned equirectangular textures.

For an experimental retained, renderer-independent scene contract, see
[Declarative Scene Rendering](/docs/api-guide/engine/anari-rendering). It introduces
the experimental `@luma.gl/anari` package, scene objects, committed parameters,
instancing, physically based lighting,
and HDR presentation.

The [Materials guide](/docs/api-guide/engine/materials) compares Unlit, Lambert,
Phong, Gouraud, and PBR shading and explains when to use a dedicated unlit shader
versus a material's runtime `unlit` flag.

## Core

The core luma.gl API is designed to expose the capabilities of the GPU and shader programming to web applications.
It is a portable API, in the sense that the `@luma.gl/core` module provides an abstract API for writing application code
that works with both WebGPU and/or WebGL depending on which adapter modules are installed
(`@luma.gl/core/webgl` and/or `@luma.gl/core/webgpu`).

Core responsibilities for any GPU library are to enable applications to perform:

- [GPU initialization](/docs/api-guide/gpu#create-a-device) - Open a GPU device and query its capabilities
- [GPU memory management](/docs/api-guide/gpu/gpu-memory) - Create, upload memory to and read from [Buffers](/docs/api-guide/gpu/gpu-memory#storage-and-copies), [Textures](/docs/api-guide/gpu/gpu-textures) etc.
- [GPU command encoding](/docs/api-guide/gpu/gpu-commands) - Decide when to use immediate resource helpers versus explicit `CommandEncoder` recording.
- [GPU resource management](/docs/api-guide/gpu/resource-ownership#create-a-resource) - Create `Shader`, `RenderPipeline`, `RenderPass` etc objects.
- [GPU binding management](/docs/api-guide/gpu/gpu-bindings) - Make attribute buffers, uniforms, textures, samplers available to GPU shaders.
- [Shader execution / rendering](/docs/api-guide/gpu/gpu-commands#draw-to-a-canvas) - Drawing into textures, running compute shaders.
- [GPU parameter management](/docs/api-guide/gpu/gpu-commands#change-a-viewport-between-draws) - Configuring blending, clipping, depth tests etc.

## Shaders

The Shader API lets the application use a library of existing shader modules to create new custom shaders.
It is also possible for developers to create new reusable shader modules.

Most applications work with the engine API (`Model`, `AnimationLoop` and related classes), leveraging the core GPU API as necessary to obtain a `Device` and use it to create GPU resources such as `Buffer` and `Texture`.
The shader API is used to assemble shaders and define shader modules.

## Typical application flow

Most luma.gl applications will:

1. Use the core API to create a `Device` instance to access the GPU (either using WebGPU or WebGL).
2. Upload data to the GPU via methods on the `Device`, using `Buffer` and `Texture` objects.
3. Use the engine API to create one or more `Model` instances from GLSL or WGSL shader code.
4. Bind attribute buffers and bindings (textures, uniform buffers or uniforms).
5. Start an engine API `AnimationLoop` loop, and draw each frame into a `RenderPass`.
