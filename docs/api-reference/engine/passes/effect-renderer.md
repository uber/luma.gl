import {EngineDocsTabs} from '@site/src/components/docs/engine-docs-tabs';

# EffectRenderer

<EngineDocsTabs group="fullscreen" active="effect-renderer" />

`EffectRenderer` runs fullscreen effects from `@luma.gl/engine`. It allocates each
effect’s intermediate textures and keeps history across frames. See the
[declarative effects guide](../../../api-guide/engine/declarative-effects.md) for
authoring, resource routing, and reusable configurations.

```typescript
import {EffectRenderer} from '@luma.gl/engine/api';
import {bloomEffect, toneMappingEffect} from '@luma.gl/engine/effects';

const renderer = new EffectRenderer(device, {
  effects: [bloomEffect, toneMappingEffect]
});

renderer.resize([width, height]);
renderer.render({sourceTexture, target: null});
device.submit();
```

The constructor takes an ordered list of `EffectDefinition` values or configured
entries of the form `{effect, options}`. Each effect receives the preceding
effect’s color output. Use `colorFormat` to set the intermediate color format,
`flipY` to control source and presentation orientation, and `shaderInputs` to
provide shared module inputs.

| Method | Behavior |
| --- | --- |
| `render(options)` | Records a frame. Omit `target` to get a borrowed texture, use `null` for the canvas, or supply a framebuffer. Presentation returns a boolean. |
| `renderToTexture(options)` | Records a frame to a borrowed texture using the device encoder. |
| `renderToScreen(options)` | Records a frame to the canvas using the device encoder. |
| `encodeToTexture(encoder, options)` | Records a frame to a borrowed texture using the given encoder. |
| `encodeToScreen(encoder, options)` | Records a frame to the canvas using the given encoder. |
| `resize(size?)` | Resizes the intermediate textures. Defaults to the canvas drawing-buffer size. |
| `resetHistory()` | Invalidates retained effect history after a camera cut or scene change. |
| `destroy()` | Releases resources owned by the effect chain. |

Frame options accept a `Texture` or `DynamicTexture` as `sourceTexture`, plus
optional module-scoped `uniforms`, named `bindings`, and `resetHistory`.
With `render`, you can also supply a `commandEncoder`. The caller submits the
commands. A texture result can be reused by the renderer on subsequent frames.

## Render into a region

A `RenderRegion` describes a viewport in integer framebuffer pixels measured from
the destination’s top-left corner. Its bounds must fit inside the destination.
An optional clip in the same coordinates restricts writes while preserving the
viewport mapping. Resolve CSS layout and pixel ratio before constructing it.

For direct rendering, initialize the destination once, then load its attachments
when drawing the scene into a region:

```ts
import {getRenderRegionParameters, type RenderRegion} from '@luma.gl/engine/api';

const region: RenderRegion = {bounds: [20, 32, 240, 160]};
const pass = encoder.beginRenderPass({
  framebuffer: target,
  parameters: getRenderRegionParameters(device, target, region),
  clearColor: false,
  clearDepth: false,
  clearStencil: false
});
sceneModel.draw(pass);
pass.end();
```

For an inset with independent depth or postprocessing, first draw the scene
using the inset camera into a 240 × 160 framebuffer with its own attachments.
Create its color texture with both `Texture.RENDER` and `Texture.SAMPLE` usage.
Then present its processed color over the initialized destination:

```ts
renderer.renderToRegion({
  commandEncoder: encoder,
  sourceTexture: insetFramebuffer.colorAttachments[0].texture,
  target,
  region
});
```

The renderer sizes the effect chain to the viewport and replaces pixels inside
the clip. Pass a framebuffer or `null` for the canvas. Use a separate renderer
per view for temporal effects, and supply that view’s camera uniforms and depth
texture when an effect requires them. The caller submits after recording.

On WebGPU, one submission can include differently sized regions recorded with
the same renderer. Resizing resets history for targets whose dimensions change.
