# RenderBundleEncoder

[Workflow](https://luma.gl/next/docs/api-guide/gpu/gpu-commands.md)[CommandEncoder](https://luma.gl/next/docs/api-reference/core/resources/command-encoder.md)[RenderPass](https://luma.gl/next/docs/api-reference/core/resources/render-pass.md)[Render bundles](https://luma.gl/next/docs/api-reference/core/resources/render-bundle-encoder.md)[ComputePass](https://luma.gl/next/docs/api-reference/core/resources/compute-pass.md)

From v9.4WebGPU supportedWebGL 2 not supported

### Render Bundles

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/api/render-bundles)Info

InfoSource

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll page · Ctrl/⌘ + scroll to interact

Render bundles allow expensive CPU-side command recording and validation to be performed once and reused, improving performance when many identical draw calls are repeated frame after frame. A `RenderBundleEncoder` records these reusable commands without beginning a render pass. Calling `finish()` creates an immutable `RenderBundle`, and a normal `RenderPass` replays it with `executeBundles()`.

Use render bundles when the same draw commands execute every frame and only the contents of already-bound buffers or textures change. Rebuild the bundle when the command list, bound resources, pipeline, or attachment compatibility changes.

## Usage[​](#usage "Direct link to Usage")

### Recording and replaying[​](#recording-and-replaying "Direct link to Recording and replaying")

```
const renderBundleEncoder = device.createRenderBundleEncoder({

  colorAttachmentFormats: [device.preferredColorFormat]

});



model.draw(renderBundleEncoder);

const renderBundle = renderBundleEncoder.finish();



const renderPass = device.beginRenderPass({

  clearColor: [0, 0, 0, 1],

  clearDepth: 1

});

renderPass.executeBundles([renderBundle]);

renderPass.end();

device.submit();
```

The bundle attachment formats and sample count must match the render pass that executes it. `RenderBundleEncoder` uses the same `setPipeline()`, `setBindings()`, `setVertexArray()`, and `draw()` commands as a render pass. It behaves like a partial render pass for draw recording, so render-pass setup and dynamic pass controls such as clears, framebuffer selection, viewport, scissor rectangle, blend constant, stencil reference, and occlusion queries are not available while recording a bundle.

`drawIndirect(buffer, byteOffset)` and `drawIndexedIndirect(buffer, byteOffset)` can be recorded in a bundle. The command and binding sequence stays immutable while compute or uploads change the contents of the indirect buffer before each replay. This is the recommended pattern for stable draw groups whose GPU-generated instance counts change every frame.

### Updating resources and splitting bundles[​](#updating-resources-and-splitting-bundles "Direct link to Updating resources and splitting bundles")

A render bundle records draw commands and resource bindings, not the current contents of bound buffers and textures. Update dynamic resource contents separately before executing the bundle; these content updates do not require rebuilding it. Changing which resource is bound, its binding offset, the pipeline, or the draw sequence does require new commands and therefore a rebuilt bundle.

For scenes with both stable and frequently changing draws, split the work into multiple bundles. Keep stable draws in long-lived bundles, rebuild only smaller volatile bundles, and record highly dynamic draws directly in the surrounding `RenderPass`. Execute the bundles and direct draws in the order required by the scene.

## Types[​](#types "Direct link to Types")

### `RenderBundleEncoderProps`[​](#renderbundleencoderprops "Direct link to renderbundleencoderprops")

`RenderBundleEncoderProps` extends [`DeviceResourceProps`](https://luma.gl/next/docs/api-reference/core/resources/device-resource.md#deviceresourceprops). It includes only resource metadata and the attachment compatibility fields required to record a bundle; render-pass setup properties are not accepted.

| Property                        | Type                                 | Default                         | Description                                                                                                                             |
| ------------------------------- | ------------------------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `colorAttachmentFormats?`       | `(TextureFormatColor \| null)[]`     | `[device.preferredColorFormat]` | Color attachment formats expected by the bundle.                                                                                        |
| `depthStencilAttachmentFormat?` | `TextureFormatDepthStencil \| false` | `device.preferredDepthFormat`   | Depth/stencil attachment format expected by the bundle. Set `false` for a color-only bundle.                                            |
| `sampleCount?`                  | `number`                             | `1`                             | Sample count expected by the bundle. Currently only `1` is supported; multisampled render bundles require multisample pipeline support. |
| `depthReadOnly?`                | `boolean`                            | `false`                         | Marks the expected depth attachment as read-only.                                                                                       |
| `stencilReadOnly?`              | `boolean`                            | `false`                         | Marks the expected stencil attachment as read-only.                                                                                     |

## Members[​](#members "Direct link to Members")

* `device`: `Device` - holds a reference to the `Device` that created this resource.
* `handle`: `unknown` - holds the underlying WebGPU encoder handle.
* `props`: normalized creation properties.

## Methods[​](#methods "Direct link to Methods")

### `renderBundleEncoder.finish(): RenderBundle`[​](#renderbundleencoderfinish-renderbundle "Direct link to renderbundleencoderfinish-renderbundle")

Completes recording and returns an immutable reusable bundle. The bundle inherits the encoder's `id` and `userData`.

## See also[​](#see-also "Direct link to See also")

### `device.createRenderBundleEncoder(props?: RenderBundleEncoderProps): RenderBundleEncoder`[​](#devicecreaterenderbundleencoderprops-renderbundleencoderprops-renderbundleencoder "Direct link to devicecreaterenderbundleencoderprops-renderbundleencoderprops-renderbundleencoder")

Creates an encoder for reusable WebGPU render commands.

### `renderPass.executeBundles(bundles: Iterable<RenderBundle>): void`[​](#renderpassexecutebundlesbundles-iterablerenderbundle-void "Direct link to renderpassexecutebundlesbundles-iterablerenderbundle-void")

Replays previously recorded bundles in the current WebGPU render pass.
