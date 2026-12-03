# Shader Passes

A fullscreen shader pass transforms a texture. In `@luma.gl/engine`, an `EffectDefinition` describes the ordered passes and resources for an effect, and [`EffectRenderer`](https://luma.gl/next/docs/api-reference/engine/passes/effect-renderer.md) executes the chain.

Choose an effect and adjust its parameters to see a shader pass update the source texture live:

### Effects: Image Processing

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/showcase/postprocessing)Info

InfoSource

Mobile quality

```
// Loading source…
```

0.0

<!-- -->

s

Scroll page · Ctrl/⌘ + scroll to interact

## Author a pass[​](#author-a-pass "Direct link to Author a pass")

```
import {EffectRenderer, type EffectDefinition} from '@luma.gl/engine/api';

import type {ShaderModule} from '@luma.gl/shaders/api';



const vignette = {

  name: 'vignette',

  source: vignetteWGSL,

  fs: vignetteGLSL,

  uniformTypes: {amount: 'f32'}

} as const satisfies ShaderModule<{amount: number}>;



const effect = {

  name: 'vignette',

  passes: [{kind: 'sample', module: vignette}]

} satisfies EffectDefinition;



const renderer = new EffectRenderer(device, {effects: [effect]});

renderer.render({sourceTexture, target: null});
```

## Execution Model[​](#execution-model "Direct link to Execution Model")

`EffectRenderer` receives a source texture, runs the ordered passes in each effect, and either returns the final texture or presents it to the current framebuffer. It always exposes two logical texture sources:

| Source     | Meaning                                                          |
| ---------- | ---------------------------------------------------------------- |
| `original` | The texture passed to `renderToTexture()` or `renderToScreen()`. |
| `previous` | The current output in the shared pass chain.                     |

Effects may add named render targets. The renderer validates routing, manages their size, and prevents a subpass from reading and writing the same named target in one draw. Transient targets with non-overlapping lifetimes can set `aliasFor` to reuse an earlier allocation with identical dimensions, format, and sampler; persistent history targets cannot be aliased. Effects can also declare an optional WebGPU compute replacement while retaining equivalent fragment steps as the WebGL or unsupported-device fallback.

Built-in effects consume `previous`, so effects run in the order supplied in the `effects` array. Route an input from `original` when an effect needs to read the chain's initial input.

Scene-aware effects may also sample application-owned depth, normal, or velocity attachments. Color adjustments can be placed anywhere in the chain, but an effect that warps screen coordinates should run after scene-aware effects unless the application applies the same transform to those auxiliary attachments.

## Composable Scene Render Stack[​](#composable-scene-render-stack "Direct link to Composable Scene Render Stack")

The advanced-effects path has three separate responsibilities:

1. Application geometry produces one scene color texture plus semantic surface attachments.
2. `EffectRenderer` orders fullscreen effects and owns their internal named and temporal targets.
3. The application presents the final texture, or passes it to another explicit workflow such as transparency capture and resolve.

On WebGPU, experimental [`GBuffer`](https://luma.gl/next/docs/api-reference/anari/g-buffer.md) packages the common surface attachments without owning scene traversal or material shading. Multiple render targets (MRT) means one fragment shader writes several color attachments in the same render pass:

| Render-stack value | Producer                             | Consumers                                                                                                                      |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `sourceTexture`    | `GBuffer.colorTexture`               | Every shader pass through `previous` or `original`.                                                                            |
| `depthTexture`     | `GBuffer.depthTexture`               | DOF, depth-aware blur, SSAO, GTAO, SSGI, SSR, outlines, contact shadows, TAA, motion blur, fog, clustered volumetric lighting. |
| `normalTexture`    | `GBuffer.normalRoughnessTexture`     | SSAO, GTAO, SSGI, SSR, normal-aware outlines, contact-shadow filtering.                                                        |
| `velocityTexture`  | `GBuffer.velocityTexture`            | GTAO/SSGI/SSR/volumetric temporal reprojection, TAA, and motion blur.                                                          |
| named extras       | `GBuffer.getExtraColorTexture(name)` | Application-specific material, debug, lighting, or resolve passes.                                                             |

```
import {EffectRenderer} from '@luma.gl/engine/api';

import {

  hdrBloom,

  motionBlur,

  gtao,

  hdrAutoExposure,

  ssgi,

  ssr,

  taa,

  toneMappingEffect

} from '@luma.gl/engine/effects';

import {GBuffer} from '@luma.gl/anari';



const gBuffer = new GBuffer(device, {width, height});



// Geometry shaders write color, normalRoughness, and velocity in one MRT render pass.

const scenePass = device.beginRenderPass({

  framebuffer: gBuffer.framebuffer,

  clearColors: [

    new Float32Array([0, 0, 0, 1]),

    new Float32Array([0.5, 0.5, 1, 1]),

    new Float32Array([0, 0, 0, 0])

  ],

  clearDepth: 1

});

sceneModel.draw(scenePass);

scenePass.end();



const effects = new EffectRenderer(device, {

  colorFormat: 'rgba16float',

  effects: [

    {effect: gtao},

    {effect: ssgi},

    {effect: ssr},

    taa,

    motionBlur,

    {effect: hdrAutoExposure},

    {effect: hdrBloom},

    toneMappingEffect

  ]

});



effects.render({

  target: null,

  sourceTexture: gBuffer.colorTexture,

  bindings: gBuffer.getBindings()

});
```

`GBuffer` is intentionally a target and binding contract, not a scene renderer. Experimental [`deferredLighting`](https://luma.gl/next/docs/api-reference/anari/deferred-lighting.md) consumes two named material extras plus depth and normal-roughness, reconstructs view position, and writes a Cook-Torrance lighting result into the same ordered color chain:

```
const renderer = new EffectRenderer(device, {

  colorFormat: 'rgba16float',

  effects: [

    deferredLightingEffect,

    {effect: gtao},

    {effect: ssgi},

    {effect: ssr},

    taa,

    {effect: hdrAutoExposure},

    {effect: hdrBloom},

    toneMappingEffect

  ]

});
```

More specialized clustered-lighting or visibility-buffer workflows can replace the first resolve while preserving the same effect-facing depth, normal, velocity, and scene-color contract.

GTAO defaults to its backward-compatible full-color composite. Deferred applications that can isolate ambient light should request the physically accurate ambient-only mode instead:

```
import {gtao} from '@luma.gl/engine/effects';

import {deferredAmbientLightingEffect, deferredLightingEffect} from '@luma.gl/anari';



const ambientRenderer = new EffectRenderer(device, {

  effects: [deferredAmbientLightingEffect]

});

const ambientLightingTexture = ambientRenderer.render({

  sourceTexture: gBuffer.colorTexture,

  bindings: {

    depthTexture: gBuffer.depthTexture,

    baseColorMetallicTexture: gBuffer.getExtraColorTexture('baseColorMetallic'),

    emissiveOcclusionTexture: gBuffer.getExtraColorTexture('emissiveOcclusion')

  },

  uniforms: {deferredAmbientLighting: {ambientColor: [0.04, 0.04, 0.05]}}

});



const effects = new EffectRenderer(device, {

  effects: [

    deferredLightingEffect,

    {effect: gtao, options: {composition: 'ambient-only'}}

  ]

});



effects.render({

  target: null,

  sourceTexture: gBuffer.colorTexture,

  bindings: {...gBuffer.getBindings(), ambientLightingTexture}

});
```

Ambient-only composition subtracts `ambientLightingTexture * (1 - visibility)` from the lit scene. Direct light, material emission, and alpha therefore remain unchanged. The separate ambient texture is an explicit application-owned integration boundary; the effect does not depend on hidden cross-effect render targets.

For side-by-side choices between reflections, ambient occlusion, light assignment, shadows, transparency, blur, and temporal effects, see [Rendering Techniques and Tradeoffs](https://luma.gl/next/docs/api-guide/shaders/rendering-techniques.md).

### Screen-space diffuse global illumination[​](#screen-space-diffuse-global-illumination "Direct link to Screen-space diffuse global illumination")

`ssgi` gathers already-lit scene radiance from the hemisphere above each visible surface. Its stages mirror the reusable temporal render-stack contract:

1. Trace cosine-weighted hemisphere rays through the shared scene depth and view normals.
2. Reproject indirect-radiance history with velocity and reject perspective-correct depth disocclusions.
3. Save current depth for the next-frame history comparison.
4. Denoise diffuse bounce horizontally while preserving depth and normal edges.
5. Repeat the bilateral denoising vertically.
6. Add stabilized colored bounce to `previous`, or expose indirect-radiance/confidence debug views.

SSGI adds diffuse energy; GTAO removes unavailable ambient energy, while SSR adds directional specular reflection. They are complementary effects rather than interchangeable copies. Place SSGI after the direct-light/GTAO resolve and before SSR when mirror reflections should include the newly bounced illumination.

### Screen-space reflection composition[​](#screen-space-reflection-composition "Direct link to Screen-space reflection composition")

`ssr` consumes the already-lit `previous` color plus the shared depth, normal/roughness, and velocity attachments. Its six explicit stages demonstrate how a complex effect remains one `EffectDefinition`:

1. Trace stochastic, roughness-aware reflection rays against the G-buffer depth at configurable resolution, defaulting to full resolution.
2. Reproject persistent reflection history with screen-space velocity and reject depth disocclusions.
3. Save current depth into the reflection history target for the next frame.
4. Denoise reflection radiance horizontally using roughness, scene depth, and normals.
5. Repeat the depth/normal-aware denoising vertically.
6. Composite the stabilized HDR reflection into `previous`, or expose reflection/confidence debug views.

Mirror-like materials retain narrow highlights, while rough surfaces accumulate wider glossy lobes. Because tracing samples existing scene color, its cost depends on visible pixels and ray steps instead of drawing every reflected object again. Off-screen geometry cannot contribute; screen-edge confidence fades reduce the resulting discontinuities.

### Clustered volumetric lighting[​](#clustered-volumetric-lighting "Direct link to Clustered volumetric lighting")

`clusteredVolumetricLighting` turns the same clustered point-light storage buffers used by deferred shading into actual participating-media illumination:

1. March configurable-resolution view rays through exponential world-height density.
2. Integrate a best-scoring bounded set from the compute-retained cluster candidates plus directional light using an anisotropic phase function; work never falls back to scanning every active light per ray step.
3. Trace radial screen-depth visibility toward a configurable sun position to produce recognizable, depth-occluded crepuscular god rays.
4. Reproject empty-space atmospheric history with current/previous camera transforms, apply G-buffer velocity to opaque surfaces, and reject linear-depth disocclusions.
5. Capture compact current linear depth for the next frame.
6. Denoise the radiance/transmittance result with separable depth-aware blur.
7. Composite Beer-Lambert extinction and in-scattered light, or expose volume/transmittance diagnostics.

This is the higher-fidelity alternative to `volumetricFog`, whose compact height fog does not evaluate the real scene-light storage buffers. Both remain composable ordered composite passes; normally choose one atmospheric implementation rather than stacking both.

Unlike the generic `GBuffer` examples above, clustered volumetric lighting requires more than `gBuffer.getBindings()`. Encode a `ClusteredLightGrid` for the current point-light buffer each frame, add `pointLights`, `clusteredLightGrid.getBindings()`, depth, and velocity to the renderer bindings, and merge `clusteredLightGrid.getUniformsForDepthRange(nearPlane, farPlane)` into the `clusteredVolumetricTrace` uniforms alongside its camera, media, and light settings. Provide `inverseViewProjectionMatrix` and `previousViewProjectionMatrix` to `clusteredVolumetricTemporal`, plus `inverseProjectionMatrix` to both the temporal and linear-depth history-copy stages. See the [`ClusteredLightGrid` usage guide](https://luma.gl/next/docs/api-reference/anari/clustered-lighting.md) for the buffer setup and encode sequence.

SSAO, GTAO, screen-space global illumination, reflections, and clustered volumetric lighting default to full-resolution intermediate framebuffers. Pass `resolutionScale: 0.5`, for example, to explicitly trade edge quality for fewer shaded pixels and smaller history textures.

### Adaptive HDR exposure and cinematic bloom[​](#adaptive-hdr-exposure-and-cinematic-bloom "Direct link to Adaptive HDR exposure and cinematic bloom")

`hdrAutoExposure` meters and adapts scene brightness entirely on the GPU:

1. Extract center-weighted logarithmic luminance from floating-point scene color.
2. Reduce four successively smaller luminance-pyramid levels into a near-global geometric mean.
3. Adapt persistent exposure history with independent brightening and darkening response rates.
4. Apply the adapted exposure to HDR scene color or visualize luminance as a false-color heat map.

Pair it with `hdrBloom`, which extracts HDR highlights at half resolution, then progressively filters and reconstructs two to five `rgba16float` pyramid levels. `quality: 'ultra'` reaches one-thirty-second resolution. `resolutionScale` controls the entire pyramid without clamping highlight radiance to 8-bit normalized color. The composite pass supports:

* Exposure-aware highlight thresholds, soft knees, isolated-highlight suppression, configurable scatter, tint, and horizontal or vertical anamorphic stretching.
* Separable Gaussian blur or `blurAlgorithm: 'dual-kawase'`, which reconstructs the downsampled pyramid without the separate Gaussian passes.
* Normalized tent reconstruction or `reconstruction: 'bicubic'`, which uses four bilinear samples for a B-spline reconstruction.
* `energyConserving: true` for thresholdless normalized scattering instead of additive glow.
* Optional lens dirt, chromatic ghosts, radial halos, and aperture-diffraction starbursts.
* Neighborhood-clamped temporal history, optional motion/depth reprojection, disocclusion rejection, and exposure-corrected history.
* WebGPU compute downsampling with automatic WebGL and unsupported-device render-pass fallback.

`downsample: 'auto'` fuses extraction and the complete downsampling pyramid into one WebGPU compute dispatch when the chosen format supports storage writes and the device has enough storage bindings. `downsample: 'render'` forces the portable fragment implementation. Expired extraction textures are reused for reconstruction by default; set `reuseRenderTargets: false` to retain separate allocations for inspection.

| Quality  | Levels | Gaussian portable | Gaussian WebGPU       | Dual-Kawase portable | Dual-Kawase WebGPU   |
| -------- | ------ | ----------------- | --------------------- | -------------------- | -------------------- |
| `low`    | 2      | 8 render          | 6 render + 1 compute  | 4 render             | 2 render + 1 compute |
| `medium` | 3      | 12 render         | 9 render + 1 compute  | 6 render             | 3 render + 1 compute |
| `high`   | 4      | 16 render         | 12 render + 1 compute | 8 render             | 4 render + 1 compute |
| `ultra`  | 5      | 20 render         | 15 render + 1 compute | 10 render            | 5 render + 1 compute |

These counts describe bloom-composite work only; optional lens/history passes and renderer source-seeding or presentation passes are additional.

Enable optional photographic optics through `lens`: aperture-diffraction starbursts, mirrored chromatic ghosts, and radial halos share one extra half-resolution pass. `lens.dirtIntensity` samples an application-provided `lensDirtTexture` during the existing composite and therefore adds no pass or intermediate render target. Pass that mask through `renderer.renderToScreen({sourceTexture, bindings: {lensDirtTexture}})`.

`temporalStability` enables neighborhood-clamped, persistent half-resolution glow history for one additional pass. `temporalReprojection: true` additionally consumes caller-provided `velocityTexture` and `depthTexture` bindings, rejects disocclusions, and stores previous depth in the existing history alpha channel. `previousExposure` corrects history when exposure changes. The default configuration allocates neither history nor lens artifacts. Screen-space diffraction costs eight samples per ray, while each ghost costs one sample or three when chromatic aberration is enabled.

For full-kernel optical convolution, `GPUConvolutionBloom` from `@luma.gl/graph/gpu-effects` provides a separate WebGPU implementation. It accepts generated or measured point-spread functions, including independent red, green, and blue kernels; packs those channels into one forward and one inverse FFT schedule; and uses zero-padded guard bands to prevent opposite-edge wraparound. Optional lens artifacts, sampled dirt, and temporal history execute in its existing final compute pass. An optional GPU-resident exposure texture supplies adapted exposure without CPU readback. At 1920 x 1080 with quarter-resolution sampling and the default 12.5% guard band, the FFT uses a 1024 x 512 transform, 48 MiB of complex buffers, and 45 steady-state compute dispatches. Disabling the guard band reduces that configuration to a 512 x 512 transform, 24 MiB, and 43 dispatches while removing edge-wrap protection. Changing the optical kernel adds 21 initialization dispatches for the guarded configuration.

Keep bloom in linear floating-point scene color before tone mapping. The stock deck.gl `PostProcessEffect` accepts shader-pass modules, but does not execute named-target effect compositions or the WebGPU FFT renderer. Its current intermediate buffers default to `rgba8unorm`, so an integration requiring unclamped HDR highlights must first arrange floating-point scene/postprocessing targets.

Related technical references:

* [Unreal Engine bloom documentation](https://dev.epicgames.com/documentation/en-us/unreal-engine/bloom-in-unreal-engine) documents FFT convolution, image-defined optical kernels, energy conservation, lens dirt, and edge-padding controls.
* [AMD FidelityFX Single Pass Downsampler](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/single-pass-downsampler/) describes workgroup-local image reduction in a single compute dispatch.
* [Google Filament imaging pipeline](https://google.github.io/filament/main/filament.html) documents camera exposure, scene-linear bloom, and processing before tone mapping.
* [deck.gl PostProcessEffect](https://deck.gl/docs/api-reference/core/post-process-effect) documents deck.gl's existing shader-module postprocessing interface.

Use the HDR order: temporal effects, auto exposure, bloom, then tone mapping.

### Recommended ordering[​](#recommended-ordering "Direct link to Recommended ordering")

| Phase                               | Typical work                                                           | Why                                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Geometry and opaque surface capture | MRT scene color, normal-roughness, velocity, depth, material extras    | Establish one coherent surface snapshot.                                                     |
| Opaque lighting resolve             | Deferred PBR lighting, contact shadows, other direct-light corrections | These still need unwarped depth, normals, and material terms.                                |
| Surface effects                     | SSAO/GTAO, SSGI, SSR, outlines, depth-aware blur                       | These consume the original semantic attachments.                                             |
| Participating media                 | Height fog or clustered volumetric lighting                            | Composite extinction and in-scattering over completed opaque light transport.                |
| Transparency resolve                | WBOIT or A-buffer resolve composite pass                               | Resolve translucent geometry before temporal accumulation when it should participate in TAA. |
| Temporal effects                    | TAA, then motion blur                                                  | Reproject the composed image before display-space processing.                                |
| Display effects                     | Auto exposure, bloom, color adjustment, vignette, tone mapping         | These operate on final color and usually do not need scene attachments.                      |

This is a default, not a hard rule. A debug view may intentionally bypass earlier color processing through `original`, and a stylized stack may place display-space effects earlier.

### Temporal history and resize[​](#temporal-history-and-resize "Direct link to Temporal history and resize")

Effects with persistent history targets keep those textures inside `EffectRenderer`. Call `renderer.resetHistory()` after a camera cut, a discontinuous animation jump, or a semantic change in the G-buffer. When the drawing size changes, call both `gBuffer.resize()` and `renderer.resize()`; resizing invalidates history because old pixels no longer describe the same screen locations.

### Transparency composition[​](#transparency-composition "Direct link to Transparency composition")

Opaque geometry should populate the G-buffer first. [`WBOITRenderer`](https://luma.gl/next/docs/api-reference/anari/wboit-renderer.md) and [`ABufferRenderer`](https://luma.gl/next/docs/api-reference/anari/a-buffer-renderer.md) keep transparent geometry capture separate, then expose resolve as fullscreen effect passes. Put the chosen resolve composite pass into the same ordered `shaderPasses` array so transparency participates in later effects without creating a second postprocessing system.

The [Advanced Effects example](https://luma.gl/next/examples/experimental/advanced-effects) shows the full MRT surface pass feeding shadows, SSAO, SSR, fog, outlines, TAA, motion blur, and debug views.

The [Deferred Illumination Lab](https://luma.gl/next/examples/experimental/deferred-rendering) shows one five-target geometry pass feeding clustered directional/point lighting, temporally stabilized GTAO, diffuse screen-space global illumination, roughness-aware screen-space reflections, clustered volumetric lighting, adaptive exposure, HDR bloom, tone mapping, and direct G-buffer/AO/bounce/reflection/volume debug views.

## When To Use Shader Passes[​](#when-to-use-shader-passes "Direct link to When To Use Shader Passes")

* Postprocessing color, blur, bloom, depth-of-field, and temporal effects.
* Fullscreen effects whose inputs and outputs are textures.
* Reusable effects that should be configured as shader modules but executed by an engine-owned pass renderer.

For FXAA, TAA, and the ordering between resolved render targets and postprocessing, see [Antialiasing and Multisampling](https://luma.gl/next/docs/api-guide/gpu/gpu-antialiasing.md).

Do not use shader passes for ordinary geometry shading. Use `Model` with modules or plugins when the shader participates in a model's vertex and fragment pipeline.

## Minimal Shape[​](#minimal-shape "Direct link to Minimal Shape")

```
import {EffectRenderer} from '@luma.gl/engine/api';



const renderer = new EffectRenderer(device, {

  effects: [myEffect, myMultiPassEffect]

});



const outputTexture = renderer.renderToTexture({sourceTexture});
```

For descriptor fields, see the [declarative effects guide](https://luma.gl/next/docs/api-guide/engine/declarative-effects.md). For execution methods and routing details, see [`EffectRenderer`](https://luma.gl/next/docs/api-reference/engine/passes/effect-renderer.md). The current built-in effect catalog is under [Shader Pass Catalog](https://luma.gl/next/docs/api-reference/effects/passes/image-processing.md).

### Analytic height fog[​](#analytic-height-fog "Direct link to Analytic height fog")

`volumetricFog({mode: 'height'})` selects an analytic, single-pass height-fog mode in WebGPU or WebGL2. The factory's default remains the existing stylized screen-space fog and its history graph. The analytic mode uses `heightFogFunctions`, the same extinction calculation used by the `heightFog` material shader module, and allocates no history.

```
const fog = volumetricFog({mode: 'height'});

const renderer = new EffectRenderer(device, {effects: [fog]});

renderer.resize([width, height]);

renderer.renderToScreen({

  sourceTexture: sceneColor,

  bindings: {depthTexture: sceneDepth},

  uniforms: {

    heightFogPass: {

      inverseViewProjectionMatrix,

      cameraPosition,

      upDirection: [0, 0, 1],

      clipDepthRange: device.type === 'webgl' ? [-1, 1] : [0, 1],

      color: [0.53, 0.61, 0.67],

      density: 0.001,

      baseHeight: 0,

      heightFalloff: 0.01,

      backgroundDepth: 1,

      backgroundDistance: 0

    }

  }

});
```

Supply the inverse matrix that produced the depth buffer, including any projection jitter. It must reconstruct positions in the same local metre-space frame as `cameraPosition`. `clipDepthRange` maps sampled depth zero/one into that matrix's clip-space Z, and must match its actual convention, including when a custom projection differs from backend defaults. `upDirection` is a unit vector; use `[0, 1, 0]` for Y-up scenes. Density and height falloff use inverse metres. Color inputs and fog tint are linear RGB; apply fog before tone mapping.

The default `backgroundDistance: 0` leaves clear-depth pixels unchanged. Set a positive metre distance to fog a sky/background along its viewing ray, including an infinite far projection. Set `backgroundDepth: 0` for a reverse-Z depth clear. Output alpha is preserved, so transparent background pixels remain transparent; put the intended sky color in the source if it must be fogged. The pass has no temporal history to invalidate when cameras or fog parameters change.

Run this pass on opaque color/depth before drawing transparent precipitation; otherwise a transparent foreground fragment would receive fog based on the opaque depth behind it. Transparent materials should use `heightFog` themselves. The analytic medium has a constant tint and a flat up axis; it does not include light scattering, shadowed fog, curved globe atmospheres, or automatic geographic-to-metre conversion. The input depth can come from any opaque renderer, including terrain, without modifying its material shaders.

Set `variation` (0–1), `wispScale` (metres), `velocity` (metres per second), and `time` (seconds) for drifting fog banks. Both the pass and material use the same world-space density field and twelve-segment ray approximation, with no noise texture or history. Keep their parameters and coordinate frames consistent. Set `evolutionSpeed` above zero to deform the wisps internally as time advances. Zero variation uses the original analytic integral; zero velocity and evolution leave static wisps. Small wisps across very long rays can be undersampled.

Visualization City's Height Fog section offers both modes. Riverfront Weather uses the same calculation directly in its building and precipitation materials.
