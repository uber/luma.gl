# ANARI Cameras, Renderers, and Frames

ExperimentalFrom v10

An `ANARICamera` describes the view, an `ANARIRenderer` selects shading and presentation settings, and an `ANARIFrame` combines both with a world to produce an image.

## `ANARICamera`[​](#anaricamera "Direct link to anaricamera")

```
new ANARICamera(

  device: ANARIDevice,

  subtype: ANARICameraSubtype,

  parameters?: ANARICameraParameters

);



newCamera(

  subtype: 'perspective' | 'orthographic',

  parameters?: ANARICameraParameters

): ANARICamera;
```

### Camera parameters[​](#camera-parameters "Direct link to Camera parameters")

```
type ANARICameraParameters = {

  position?: ANARIVector3;

  direction?: ANARIVector3;

  up?: ANARIVector3;

  aspect?: number;

  fovy?: number;

  height?: number;

  near?: number;

  far?: number;

};
```

| Parameter   | Default                             | Meaning                                                                      |
| ----------- | ----------------------------------- | ---------------------------------------------------------------------------- |
| `position`  | `[0, 0, 5]`                         | World-space camera position.                                                 |
| `direction` | `[0, 0, -1]`                        | World-space viewing direction. The look-at target is `position + direction`. |
| `up`        | `[0, 1, 0]`                         | World-space up direction.                                                    |
| `aspect`    | Frame width divided by frame height | Explicit projection aspect ratio.                                            |
| `fovy`      | `Math.PI / 3`                       | Perspective vertical field of view, in radians.                              |
| `height`    | `12`                                | Orthographic vertical viewing extent.                                        |
| `near`      | `0.05`                              | Near clipping plane.                                                         |
| `far`       | `500`                               | Far clipping plane.                                                          |

### Perspective camera[​](#perspective-camera "Direct link to Perspective camera")

```
const camera = anariDevice.newCamera('perspective', {

  position: [5, 3, 8],

  direction: [-5, -2, -8],

  fovy: Math.PI / 4,

  near: 0.05,

  far: 200

});
```

### Orthographic camera[​](#orthographic-camera "Direct link to Orthographic camera")

```
const camera = anariDevice.newCamera('orthographic', {

  position: [0, 6, 12],

  direction: [0, -4, -12],

  height: 10,

  near: 0.05,

  far: 100

});
```

The horizontal extent is `height * aspect`. Update camera position or direction with `setParameters(...).commitParameters()` before the next render.

## `ANARIRenderer`[​](#anarirenderer "Direct link to anarirenderer")

```
new ANARIRenderer(

  device: ANARIDevice,

  subtype: ANARIRendererSubtype,

  parameters?: ANARIRendererParameters

);



newRenderer(

  subtype?: ANARIRendererSubtype,

  parameters?: ANARIRendererParameters

): ANARIRenderer;
```

Omitting the subtype selects `default`.

### Renderer feature comparison[​](#renderer-feature-comparison "Direct link to Renderer feature comparison")

This table describes the built-in `@luma.gl/anari` runtimes. **Fallback** means that `deferred` renders the whole scene through the shared forward renderer when it cannot represent the scene in its G-buffer. It does not mean that the deferred lighting pass implements that feature. Registered custom renderers define their own support.

| Feature                                          | `default`                                                        | `deferred`                                                                                   | `raytrace`                                                                                                                                           | `debugNormals` / `debugDepth`                            |
| ------------------------------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Backend                                          | WebGPU, WebGL 2                                                  | WebGPU                                                                                       | WebGPU compute; no hardware ray tracing                                                                                                              | WebGPU, WebGL 2                                          |
| Perspective and orthographic cameras             | Yes                                                              | Yes                                                                                          | Yes                                                                                                                                                  | Yes                                                      |
| Retained meshes and instancing                   | Yes                                                              | Yes                                                                                          | Triangle meshes; analytic spheres                                                                                                                    | Yes                                                      |
| Matte and scalar metallic-roughness materials    | Yes                                                              | Yes                                                                                          | Yes; diffuse or opaque GGX transport                                                                                                                 | Diagnostic output                                        |
| Material image maps                              | Canonical PBR maps and UV transforms                             | Base color, normal, metallic-roughness, emissive, occlusion; advanced materials use fallback | [Supported ray maps](https://luma.gl/next/docs/api-reference/anari/ray-tracing-renderer.md#material-support) with UV0/UV1 transforms            | Shared raster surface inputs; diagnostic output          |
| Alpha masking                                    | Scalar and texture alpha                                         | Scalar and texture alpha                                                                     | Scalar and texture alpha, including shadows and queries                                                                                              | Shared raster mask behavior                              |
| Alpha blending                                   | Yes; sorted forward draws                                        | Fallback                                                                                     | Yes; stochastic coverage                                                                                                                             | Progressive ray accumulation resolves translucent layers |
| Transmission and advanced PBR extensions         | Yes; supported extensions and captured opaque-scene transmission | Fallback                                                                                     | Smooth dielectric transmission and absorption; specular, clearcoat, occlusion, sheen, iridescence, anisotropy, and thin-surface diffuse transmission | Diagnostic output, not physical transport                |
| Skeletal skinning and morph targets              | Yes                                                              | Yes through shared raster geometry                                                           | No                                                                                                                                                   | Yes through shared raster geometry                       |
| Ambient, directional and point lights            | Yes                                                              | Yes; one directional and up to 64 point lights, otherwise fallback                           | Yes                                                                                                                                                  | No lighting; normals or depth                            |
| Spot lights                                      | Yes                                                              | Fallback                                                                                     | Yes                                                                                                                                                  | No lighting                                              |
| Caller-provided image-based lighting             | Yes                                                              | Fallback                                                                                     | No; background is not an environment light                                                                                                           | No lighting                                              |
| Emissive surface appearance                      | Yes                                                              | Yes                                                                                          | Yes                                                                                                                                                  | Diagnostic output                                        |
| Emissive geometry illuminates other surfaces     | No                                                               | No                                                                                           | Opt-in `emitterSampling`; also secondary emission gathering                                                                                          | No                                                       |
| Ray-traced direct-light shadows                  | No                                                               | No                                                                                           | Yes                                                                                                                                                  | No                                                       |
| Indirect diffuse and specular transport          | No                                                               | No                                                                                           | Opt-in diffuse or PBR bounces with smooth dielectrics, up to 8; no MIS                                                                               | No                                                       |
| Progressive sampling and adaptive ray resolution | No                                                               | No                                                                                           | Yes                                                                                                                                                  | No                                                       |
| Temporal antialiasing / history                  | Raster temporal AA on WebGPU                                     | Raster temporal AA                                                                           | Progressive history and primary-hit reprojection; indirect/PBR changes can reset history                                                             | No temporal AA                                           |
| Guided spatial denoising                         | No                                                               | No                                                                                           | Yes, optional                                                                                                                                        | No                                                       |
| Fog                                              | Yes                                                              | Yes                                                                                          | Per-hit approximation                                                                                                                                | Diagnostic output                                        |
| Bloom                                            | Yes, optional                                                    | Yes through shared scene runtime                                                             | No                                                                                                                                                   | Disabled                                                 |
| HDR output                                       | Compatible floating-point targets                                | Compatible floating-point targets                                                            | Compatible floating-point targets                                                                                                                    | Compatible targets; diagnostic values                    |
| `frame.pick()` and `captureChannels()`           | No                                                               | No, including fallback                                                                       | Yes; output-resolution identity, distance, normals and projected depth                                                                               | No                                                       |

Backend availability does not guarantee every device, texture format, imported asset, or material extension is supported. The ray runtime exposes `getRayTracingSceneCapabilities(device)` from `@luma.gl/anari` for implementation support; it does not report per-scene capacity or allocations. Frame query support belongs to the runtime that last rendered the frame.

Progressive accumulation does not automatically stop rendering at the history sample limit. Applications control scheduling. The Chart Lighting playground demonstrates bounded idle refinement and stopping at the limit; it retains half resolution rather than automatically switching to full resolution when idle.

### Renderer parameters[​](#renderer-parameters "Direct link to Renderer parameters")

```
type ANARIRendererParameters = {

  background?: ANARIVector4;

  ambientRadiance?: number;

  exposure?: number;

  toneMapMode?: 0 | 1 | 2 | 3;

  outputColorSpace?: 'linear' | 'srgb';

  samplesPerPixel?: number;

  maxBounces?: number;

  emitterSampling?: boolean;

  emitterSelection?: 'uniform' | 'power';

  progressive?: boolean;

  shadows?: boolean;

  resolutionScale?: number;

  minimumResolutionScale?: number;

  adaptiveResolution?: boolean;

  targetFrameTimeMilliseconds?: number;

  temporalReprojection?: boolean;

  primaryHitGuides?: boolean;

  tlasBuilder?: 'morton' | 'surfaceArea';

  shadowSamplesPerFrame?: number;

  bloomIntensity?: number;

  bloomThreshold?: number;

  bloomRadius?: number;

  fogColor?: ANARIVector3;

  fogDensity?: number;

};
```

| Parameter                     | Default                    | Meaning                                                                                                                                                                           |
| ----------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `background`                  | `[0.015, 0.018, 0.038, 1]` | RGBA clear color.                                                                                                                                                                 |
| `ambientRadiance`             | `0.12`                     | Base white ambient light added before explicit world/group lights.                                                                                                                |
| `exposure`                    | `1.35`                     | Final lighting exposure.                                                                                                                                                          |
| `toneMapMode`                 | Target-dependent           | `0` disables tone mapping, `1` selects Reinhard, `2` selects Khronos PBR Neutral, and `3` selects ACES. Floating-point targets default to `0`; normalized targets default to `2`. |
| `outputColorSpace`            | Target-dependent           | Explicitly selects `'linear'` or `'srgb'` output. Floating-point and hardware-sRGB targets default to linear output; other normalized targets default to software sRGB encoding.  |
| `samplesPerPixel`             | `1`                        | Primary-ray samples per frame in the `raytrace` renderer.                                                                                                                         |
| `maxBounces`                  | `0`                        | Secondary diffuse bounce budget, clamped to 0–8. Zero preserves direct lighting. Changing it resets accumulation.                                                                 |
| `emitterSampling`             | `false`                    | Sample emissive geometry with direct shadow-tested connections.                                                                                                                   |
| `emitterSelection`            | `'uniform'`                | Select emitters uniformly or by `'power'` (area × luminance), with PDF compensation.                                                                                              |
| `progressive`                 | `true`                     | Accumulate ray-traced samples across unchanged frames.                                                                                                                            |
| `shadows`                     | `true`                     | Trace hard shadow rays toward direct lights in the `raytrace` renderer.                                                                                                           |
| `resolutionScale`             | `0.5`                      | Initial ray-tracing width and height as a fraction of the display resolution.                                                                                                     |
| `minimumResolutionScale`      | `0.25`                     | Lowest internal resolution scale available to adaptive ray tracing.                                                                                                               |
| `adaptiveResolution`          | `true`                     | Adjust internal resolution and sampled-pixel coverage toward the target frame budget.                                                                                             |
| `targetFrameTimeMilliseconds` | `33.3`                     | Target animation-frame interval used by adaptive ray-tracing quality.                                                                                                             |
| `temporalReprojection`        | `true`                     | Reuse compatible retained history while the camera or stable scene instances move.                                                                                                |
| `primaryHitGuides`            | `false`                    | Reuse the radiance hit for temporal guides in supported single-sample color previews.                                                                                             |
| `tlasBuilder`                 | `'morton'`                 | Use Morton ordering or build an explicit hierarchy with binned surface-area splits. The surface-area option uses Morton above 1,024 placements.                                   |
| `shadowSamplesPerFrame`       | `1`                        | Maximum rotating direct-light shadow samples evaluated per pixel in one frame; `0` evaluates all direct lights.                                                                   |
| `bloomIntensity`              | `0`                        | Bloom amount; positive values allocate and run the bloom postprocessing path.                                                                                                     |
| `bloomThreshold`              | `0.62`                     | Brightness threshold for bloom extraction.                                                                                                                                        |
| `bloomRadius`                 | `7`                        | Bloom blur radius.                                                                                                                                                                |
| `fogColor`                    | `[0.025, 0.035, 0.075]`    | RGB atmospheric fog color.                                                                                                                                                        |
| `fogDensity`                  | `0`                        | Distance-based fog density.                                                                                                                                                       |

### Default renderer[​](#default-renderer "Direct link to Default renderer")

See the [Forward renderer reference](https://luma.gl/next/docs/api-reference/anari/forward-renderer.md).

### Deferred renderer[​](#deferred-renderer "Direct link to Deferred renderer")

See the [Deferred renderer reference](https://luma.gl/next/docs/api-reference/anari/deferred-renderer.md).

### Ray-tracing renderer[​](#ray-tracing-renderer "Direct link to Ray-tracing renderer")

See the [Ray-tracing renderer reference](https://luma.gl/next/docs/api-reference/anari/ray-tracing-renderer.md).

### Debug normals[​](#debug-normals "Direct link to Debug normals")

See the [Debug normals renderer reference](https://luma.gl/next/docs/api-reference/anari/debug-normals-renderer.md).

### Debug depth[​](#debug-depth "Direct link to Debug depth")

See the [Debug depth renderer reference](https://luma.gl/next/docs/api-reference/anari/debug-depth-renderer.md).

### Updating renderer settings[​](#updating-renderer-settings "Direct link to Updating renderer settings")

```
renderer

  .setParameters({exposure: 1.8, bloomIntensity: 0.9, fogDensity: 0.001})

  .commitParameters();
```

Committed renderer settings apply on the next frame. Set `bloomIntensity` to `0` to bypass the bloom pass.

## `ANARIFrame`[​](#anariframe "Direct link to anariframe")

```
new ANARIFrame(device: ANARIDevice, parameters: ANARIFrameParameters);

newFrame(parameters: ANARIFrameParameters): ANARIFrame;



type ANARIFrameParameters = {

  world: ANARIWorld;

  camera: ANARICamera;

  renderer: ANARIRenderer;

  size?: readonly [number, number];

};
```

| Parameter  | Required | Meaning                                                                                                |
| ---------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `world`    | Yes      | Committed scene hierarchy.                                                                             |
| `camera`   | Yes      | Committed perspective or orthographic camera.                                                          |
| `renderer` | Yes      | Committed renderer and presentation controls.                                                          |
| `size`     | No       | Explicit width and height in drawing-buffer pixels. Defaults to the device canvas drawing-buffer size. |

```
const frame = anariDevice.newFrame({

  world,

  camera,

  renderer,

  size: [1280, 720]

});
```

### `render()`[​](#render "Direct link to render")

```
render(): ANARIFrameStatistics;
```

Compiles committed scene objects as necessary, updates transforms and material/light uniforms, draws the world, optionally runs bloom, and returns render statistics:

```
const statistics = frame.render();

graphicsDevice.submit();
```

If required world, camera, or renderer parameters are absent from committed frame state, the implementation returns zero-valued statistics without rendering.

### `pick(x, y)`[​](#pickx-y "Direct link to pickx-y")

```
frame.render();

graphicsDevice.submit();

const hit = await frame.pick(x, y);

if (hit) {

  console.log(hit.surface, hit.instance, hit.position, hit.normal);

}
```

The built-in WebGPU `raytrace` renderer traces one centered camera ray at the requested output pixel. Coordinates use the frame's drawing-buffer size, with the origin at the top left; convert CSS pointer coordinates before calling. Picking uses full output resolution even when rendering uses reduced resolution or sparse temporal sampling. Submit the rendered frame before picking. The query submits its own command buffer and reads back only 32 bytes; it does not flush pending application commands.

```
type ANARIPickResult = {

  surface: ANARISurface;

  instance?: ANARIInstance;

  placementId: string;

  position: ANARIVector3;

  normal: ANARIVector3;

  distance: number;

};
```

`surface` and optional `instance` are the original retained objects. `placementId` identifies their placement and stays stable when the world is reordered. Position and normal are in world space; distance is measured from the camera ray origin, which is on the near plane for orthographic cameras. Queries capture identity mappings before asynchronous readback, so later scene edits cannot reassign a pending result.

Picking uses the runtime that last rendered the frame, even if a different renderer has since been committed. Background, out-of-bounds or non-finite coordinates, unrendered/destroyed frames, and frames last rendered by a built-in raster renderer return `null`. Intersections use the ray renderer's opaque geometry semantics. Scalar and textured alpha masks exclude below-cutoff intersections. Picking skips fully transparent blend layers and returns the nearest layer with nonzero coverage. It does not follow refracted paths. The experimental `SelectionOutline` overlay draws visible selected placement boundaries. Projected-depth transfer for raster overlays is available through `DepthTextureCopy`.

### `exportTiles(options, format?)`[​](#exporttilesoptions-format "Direct link to exporttilesoptions-format")

Export a still from a ray-traced frame using its current committed world, camera, and renderer. Export has its own accumulation history and can run before the first preview render. Keep the frame and scene inputs alive and unchanged until the iterator finishes. For a camera with an explicit aspect, match the output aspect to preserve proportions. Without an explicit aspect, the projection uses the requested output dimensions.

```
import {encodeRayTracingImagePNG} from '@luma.gl/anari';



const options = {width: 1920, height: 1080, tileSize: 512, frames: 16};

const png = await encodeRayTracingImagePNG(

  options.width,

  options.height,

  frame.exportTiles(options)

);
```

The PNG encoder expects sRGB RGBA8 tiles and allocates a full-size CPU canvas. Pass `'rgba16float'` to `exportTiles` to get linear HDR tiles for `encodeRayTracingRadiancePFM`. Both formats support an `AbortSignal` in the export options. Closing the iterator releases the export resources.

### `readRadiance()`[​](#readradiance "Direct link to readradiance")

After submitting a ray-traced frame, call `await frame.readRadiance()` to read the internal-resolution color history before tone mapping, denoising and upscaling. The returned `ANARIFrameRadiance` has `width`, `height` and tightly packed little-endian RGBA16F `data` in top-left row order. RGB includes the renderer's exposure. Alpha contains sample-history metadata. Unsupported renderers and frames without history return `null`.

### `captureChannels()`[​](#capturechannels "Direct link to capturechannels")

```
frame.render();

graphicsDevice.submit();

const channels = frame.captureChannels();

if (channels) {

  // Bind the textures to a GPU effect or use Texture.readBuffer() for explicit readback.

  // Identifier texel value n > 0 resolves to channels.identifiers[n - 1].

  // Release the snapshot after submitting its final GPU use.

  graphicsDevice.submit();

  channels.destroy();

}
```

The built-in WebGPU `raytrace` runtime traces one centered primary ray for every output pixel and returns a caller-owned GPU snapshot. Its size matches the drawing-buffer frame size, independently of resolution scaling, jitter, progressive accumulation, or sparse sampling. Texture coordinates use a top-left origin, matching `pick()`. The capture submits its own command buffer, performs no CPU readback, and does not flush application commands. Render and submit the scene before capturing it.

| Property                | Format / meaning                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `identifierTexture`     | `r32uint`: exact integer placement identifier; zero denotes background.                                                                                                  |
| `distanceTexture`       | `r32float`: distance from the camera ray origin in world units; zero denotes background. Orthographic origins lie on the near plane. This is not projected device depth. |
| `normalTexture`         | `rgba32float`: world-space normal in xyz, hit validity in alpha. Background is all zero.                                                                                 |
| `projectedDepthTexture` | `r32float`: projected WebGPU depth in zero-to-one range, from the last rendered camera; background is one.                                                               |
| `identifiers`           | Array mapping nonzero texel value `n` to index `n - 1`, containing the original `surface`, optional `instance`, and stable `placementId`.                                |
| `destroy()`             | Releases all four snapshot textures.                                                                                                                                     |

Identifiers are local to each snapshot: retain its identity table with its textures. Placement IDs remain stable when scene extraction reorders packed primitives. Snapshots are independent of subsequent renders, resizing, and frame destruction; the application must submit commands using the textures before releasing them, while the graphics device is still alive. Each capture allocates 28 bytes per output pixel and performs an additional full-frame traversal, so capture only when needed. Float textures require unfilterable texture bindings; identifiers require unsigned integer bindings. All four support texture sampling and explicit texture-to-buffer copies.

Like picking, capture uses the runtime that last rendered the frame. Unrendered or destroyed frames and frames last rendered by the built-in raster runtime return `null`. Channels use the same scalar and textured alpha-mask intersections as picking; they describe the first visible surface, without following refraction or blending layers. Use [`DepthTextureCopy`](https://luma.gl/next/docs/api-reference/anari/depth-texture-copy.md) to transfer `projectedDepthTexture` into a color-preserving render pass with a depth attachment before drawing raster overlays with matching camera and viewport conventions.

### Selection outlines[​](#selection-outlines "Direct link to Selection outlines")

Use [`SelectionOutline`](https://luma.gl/next/docs/api-reference/anari/selection-outline.md) to draw an inward border over a selected visible placement. Resolve a `pick()` placement ID against the current snapshot identity table, rather than reusing an integer ID from an older snapshot. The JSON playground performs this lookup each frame while a mark is selected.

### `statistics`[​](#statistics "Direct link to statistics")

```
frame.statistics: ANARIFrameStatistics;



type ANARIFrameStatistics = {

  surfaceCount: number;

  instanceCount: number;

  drawCount: number;

  triangleCount: number;

  rayTracing?: {

    internalWidth: number;

    internalHeight: number;

    resolutionScale: number;

    sampledPixelCoverage: number;

    frameTimeMilliseconds: number;

    accumulatedSamples: number;

    graph?: {

      nodeCount: number;

      computePassCount: number;

      coalescedComputeNodeCount: number;

      cpuEncodeTimeMilliseconds: number;

      topology?: ANARIRayTracingGraphStageStatistics;

      acceleration?: ANARIRayTracingGraphStageStatistics;

      refit?: ANARIRayTracingGraphStageStatistics;

      trace: ANARIRayTracingGraphStageStatistics;

    };

  };

};
```

| Statistic          | Meaning                                                                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `surfaceCount`     | Number of distinct retained surface identities visible in the world.                                                                                                                                |
| `instanceCount`    | Number of direct and instanced surface placements.                                                                                                                                                  |
| `drawCount`        | Number of successful model draws, normally one per distinct raster surface or one ray-tracing presentation draw.                                                                                    |
| `triangleCount`    | Sum of mesh triangles across all placements; analytic ray-traced spheres contribute zero.                                                                                                           |
| `rayTracing`       | Optional internal resolution, effective scale, sampled-pixel coverage, smoothed frame time, accumulated samples, and synchronous graph-stage diagnostics; present only for the `raytrace` renderer. |
| `rayTracing.graph` | Logical node counts, physical compute-pass counts, coalesced compute-node counts, and CPU encoding time for the stages actually recorded during this frame.                                         |

`frame.statistics` is initialized with zeroes and updated by each `frame.render()` call.

The `trace` graph stage is always present. `topology` appears only when mesh hierarchies are rebuilt, and `acceleration` and `refit` are mutually exclusive full-build and transform-only TLAS stages. These counters describe synchronous encoding only: collecting them does not submit the application's encoder, wait for the GPU, or read a buffer back to the CPU.

### Resizing[​](#resizing "Direct link to Resizing")

```
frame.setParameter('size', [canvas.width, canvas.height]).commitParameters();
```

Omit `size` to follow the canvas drawing-buffer size. Changing an explicit frame size resizes bloom's temporary framebuffer on the next render.

### Replacing world, camera, or renderer[​](#replacing-world-camera-or-renderer "Direct link to Replacing world, camera, or renderer")

```
frame.setParameters({

  world: nextWorld,

  camera: nextCamera,

  renderer: nextRenderer

}).commitParameters();
```

Each replacement must be committed on the frame. Scene objects referenced by the previous world can still be reused elsewhere.

### `destroy()`[​](#destroy "Direct link to destroy")

```
destroy(): void;
```

Releases the frame's cached models, instance buffers, intermediate textures/framebuffers, and bloom renderer. Call it before disposing of the parent ANARI or graphics device.

## Shared exported types[​](#shared-exported-types "Direct link to Shared exported types")

```
type ANARIVector3 = readonly [number, number, number];

type ANARIVector4 = readonly [number, number, number, number];

type ANARIMatrix4 = readonly number[];



type ANARIGeometrySubtype = 'triangle' | 'sphere' | 'cylinder' | 'cone' | 'quad' | 'hexPrism' | 'torus' | 'ring';

type ANARIMaterialSubtype = 'matte' | 'physicallyBased';

type ANARILightSubtype = 'ambient' | 'directional' | 'point' | 'spot';

type ANARICameraSubtype = 'perspective' | 'orthographic';

type ANARIRendererSubtype =

  | 'default'

  | 'deferred'

  | 'debugNormals'

  | 'debugDepth'

  | 'raytrace'

  | (string & Record<never, never>);
```

All parameter interfaces, object classes, subtype aliases, object metadata, and frame statistics are exported from `@luma.gl/anari`.

### Sampling and quality[​](#sampling-and-quality "Direct link to Sampling and quality")

`raytrace` accepts `samplingSeed` (uint32, default zero) for deterministic primary and diffuse sample rotations. A changed seed resets accumulation; centered picking and hit channels are unaffected. Use the same seed and frame count on the same backend for comparisons. [`getRayTracingQualityPreset`](https://luma.gl/next/docs/api-reference/anari/ray-tracing-quality-presets.md) returns explicit interactive/still renderer settings without modifying exposure or seed.

### Emissive lighting and scalar alpha masks[​](#emissive-lighting-and-scalar-alpha-masks "Direct link to Emissive lighting and scalar alpha masks")

`emitterSampling: true` enables explicit emissive-geometry connections with both diffuse and PBR transport, including at zero material bounces. It defaults to false. Scalar `alphaMode: 'mask'` compares committed opacity against `alphaCutoff` for color, secondary/shadow rays, picking and channels. Masked emitters are excluded from the sampling table. See the [ray quality reference](https://luma.gl/next/docs/api-reference/anari/ray-tracing-quality-presets.md#explicit-emissive-lighting-and-scalar-masks) for sampling semantics and current limitations. `emitterSelection: 'power'` enables area/luminance-weighted emitter selection; uniform selection remains the default.

### Ray material textures and smooth dielectrics[​](#ray-material-textures-and-smooth-dielectrics "Direct link to Ray material textures and smooth dielectrics")

The ray renderer samples the [supported PBR and extension maps](https://luma.gl/next/docs/api-reference/anari/ray-tracing-renderer.md#material-support). Each map uses its canonical PBR UV transform and UV-set selector (`TEXCOORD_0` or `TEXCOORD_1`). Analytic spheres synthesize longitude/latitude UV0. Texture formats control color decoding: use sRGB formats for color maps and linear formats for data maps. Sampling uses explicit LOD inside divergent traversal and honors the texture's sampler. Primary triangle shading estimates its footprint from the camera and transformed UVs. Secondary triangle hits use the propagated camera footprint. Analytic spheres and cutout tests use mip zero. The ray renderer binds up to fourteen distinct material textures per frame. Excess maps use the underlying material values. Textures are borrowed and must remain alive until their submitted GPU work finishes.

Replacing textures or samplers, changing UV metadata, or changing a material version rebuilds material bindings and resets accumulation. After updating texture contents in place, increment the material version to invalidate accumulated lighting.

With `transportMode: 'pbr'` and positive `maxBounces`, `transmissionFactor` and `ior` enable smooth dielectric continuation with Fresnel reflection, refraction, total internal reflection, and radiance transport scaling. Use closed meshes with outward winding for entry/exit IOR handling. See [ray material support](https://luma.gl/next/docs/api-reference/anari/ray-tracing-renderer.md#material-support) for the supported extension maps. Enable `roughDielectricTransmission` for GGX dielectric continuation. Nested dielectric media remain open. Base-color texture alpha masks apply to primary/secondary rays, shadows, explicit emitter samples, picking and channels. Alpha blending samples fractional coverage in radiance and shadow rays.

The **Indirect Light Study** playground preset provides a fixed-camera emissive scene with three diffuse bounces. Set `maxBounces` to zero to compare direct-only rendering.
