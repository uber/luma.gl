---
title: "@luma.gl/engine/effects"
description: Composable post-processing, screen-space lighting, temporal effects, and shader-pass pipelines.
---

# @luma.gl/engine/effects

`@luma.gl/engine/effects` provides shader passes and multi-pass pipelines for image adjustment, blur,
bloom, antialiasing, depth-aware lighting, temporal reconstruction, atmosphere, and stylization.

Install `@luma.gl/engine` to use this optional subpath. Effects are not re-exported from the
engine root. Effect definitions describe the passes that Engine executes.

## When to use it

Use Effects after rendering a scene into textures that can be consumed by a fullscreen
`EffectRenderer`. Use a Shaders shader module instead when the behavior belongs inside an
object's material shader rather than a post-processing stage.

## Quick start

```ts
import {brightnessContrastEffect, toneMappingEffect} from '@luma.gl/engine/effects';
import {EffectRenderer} from '@luma.gl/engine/api';

const renderer = new EffectRenderer(device, {
  effects: [brightnessContrastEffect, toneMappingEffect]
});

renderer.renderToScreen({sourceTexture});
renderer.destroy();
```

## Core concepts

- An `EffectPass` describes one fullscreen draw.
- A shader-pass pipeline composes several ordered stages and owns its intermediate render targets.
- Temporal and depth-aware pipelines require explicit history, depth, velocity, or camera inputs.
- The caller owns source textures and command submission unless a renderer states otherwise.

## Capabilities

| Family | Examples |
| --- | --- |
| Color and tone | brightness/contrast, hue/saturation, vibrance, sepia, tone mapping, HDR exposure |
| Blur and focus | Gaussian blur, bloom, depth of field, tilt shift, depth-aware blur |
| Temporal and antialiasing | FXAA, TAA, camera reprojection, motion blur, persistence |
| Lighting and visibility | SSAO, GTAO, SSGI, SSR, outlines |
| Atmosphere | volumetric fog and clustered volumetric lighting |
| Stylization and warp | halftone, ink, noise, vignette, bulge, magnify, swirl |

## Public API index

The [Shader Pass Catalog](/docs/api-reference/effects/passes/image-processing) lists
every effect, its inputs, compatibility, and cost. The
[Shader Passes guide](/docs/api-guide/engine/shader-passes) explains scene integration and
multi-pass composition.

## Limits and compatibility

Simple fullscreen passes support WebGPU and WebGL 2 when both shader variants are provided.
Storage-heavy, temporal, or clustered pipelines may require WebGPU and additional attachments.
Check the compatibility section on the individual pass page.

## Effect categories

- [Color and Tone](sections/color-and-tone.md)
- [Blur, Bloom and Focus](sections/blur-bloom-and-focus.md)
- [Temporal and Antialiasing](sections/temporal-and-antialiasing.md)
- [Lighting and Visibility](sections/lighting-and-visibility.md)
- [Stylization](sections/stylization.md)
- [Detail and finishing](sections/detail-and-finishing.md)
- [Warp and Lens](sections/warp-and-lens.md)

## Related modules

- [`@luma.gl/shaders`](/docs/api-reference/shaders)
- [`EffectRenderer`](/docs/api-reference/engine/passes/effect-renderer)
- [Experimental deferred rendering](/docs/api-reference/anari/deferred-scene-renderer)

## Selection outlines

`selectionOutline` draws an outer contour around a caller-provided `selectionTexture`.
Supply an `r8unorm` mask with selected visible surfaces set to one and other pixels to zero.
The mask and source must use the same UV orientation. Render the mask against opaque scene
depth when the outline should respect occlusion.

```ts
import {selectionOutlineEffect} from '@luma.gl/engine/effects';
import {EffectRenderer} from '@luma.gl/engine/api';

const renderer = new EffectRenderer(device, {effects: [selectionOutlineEffect]});
renderer.resize([width, height]);
const result = renderer.renderToTexture({
  sourceTexture,
  bindings: {selectionTexture},
  uniforms: {selectionOutline: {color: [0.12, 1, 0.7, 0.9], thickness: 2}}
});
```

Both WebGPU and WebGL 2 are supported. `thickness` is a radius in mask pixels, clamped to
0–8; zero disables the contour. A fixed 5×5 neighborhood samples the mask, so large radii
are approximate and can miss isolated subpixel details. The default radius is 2 pixels.
`color` is straight RGBA; the source and output use premultiplied alpha. The selected
interior retains its source color. The renderer borrows the supplied textures and owns its
intermediate targets; destroy it when finished.
