# Engine API Reference Inventory

Source of truth: `modules/engine/src/api/index.ts`

## Current primary exports now covered in live docs

- `Model`
- `ClipSpace`
- `BackgroundTextureModel`
- `ShaderInputs`
- `AnimationLoop`
- `AnimationLoopTemplate`
- `makeAnimationLoop` (documented on the `AnimationLoopTemplate` page)
- `DynamicTexture`
- `Geometry`
- `GPUGeometry`
- built-in geometry classes (documented on `geometries.md`)
- `ScenegraphNode`
- `GroupNode`
- `ModelNode`
- `PipelineFactory`
- `ShaderFactory`
- `PickingManager`
- `ShaderPassRenderer`
- `Swap`, `SwapBuffers`, `SwapFramebuffers`
- `Computation`
- `BufferTransform`
- `TextureTransform`

## Archived from live engine reference

- `Transform`
- `GPUPointInPolygon`
- `Histopyramid`

## Out of scope for standalone page creation in this pass

- `loadImage`
- `loadImageBitmap`
- `setPathPrefix`
- `makeRandomGenerator`
- `indexPicking`
- `colorPicking`
- `LegacyPickingManager`
- compatibility alias exports such as `AsyncTexture`
