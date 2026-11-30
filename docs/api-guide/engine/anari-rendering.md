# Declarative rendering with ANARI

[Overview](https://luma.gl/docs/api-guide/engine/anari-rendering.md)[First scene](https://luma.gl/docs/api-guide/engine/anari-first-scene.md)[Architecture](https://luma.gl/docs/api-guide/engine/anari-architecture.md)[JSON scenes](https://luma.gl/docs/api-guide/engine/anari-json-scenes.md)

ExperimentalPrivate workspaceFrom v10

`@luma.gl/anari` is an experimental retained-mode rendering layer inspired by ANARI. Instead of building pipelines, binding buffers, and issuing individual draw calls, an application describes a world containing geometry, materials, lights, and cameras. A renderer compiles that description into luma.gl models and renders it through either WebGPU or WebGL 2.

This guide explains the complete application workflow, object lifecycle, animation, HDR configuration, batching strategy, and current proof-of-concept limitations. For exact signatures and parameter defaults, see the [`@luma.gl/anari` API reference](https://luma.gl/docs/api-reference/anari.md).

For a function-by-function comparison with the Khronos ANARI 1.1 C API and a conceptual THREE.js migration table, see [ANARI C API and THREE.js Mapping](https://luma.gl/docs/api-reference/anari/anari-api-mapping.md).

caution

This package is ANARI-inspired, not a JavaScript binding for the ANARI C API. It implements a useful subset of ANARI concepts but does not claim Khronos conformance.

## Choose a workflow[​](#choose-a-workflow "Direct link to Choose a workflow")

| Goal                                                                | Continue with                                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Create, commit, render, resize, and animate a retained scene        | [Build an ANARI scene](https://luma.gl/docs/api-guide/engine/anari-first-scene.md)   |
| Understand forward, deferred, and graph-based ray-tracing renderers | [Renderer architecture](https://luma.gl/docs/api-guide/engine/anari-architecture.md) |
| Validate, author, generate, animate, and import scene descriptions  | [JSON scenes](https://luma.gl/docs/api-guide/engine/anari-json-scenes.md)            |
| Look up exact object, schema, and renderer contracts                | [ANARI API reference](https://luma.gl/docs/api-reference/anari.md)                   |

## Run the showcase[​](#run-the-showcase "Direct link to Run the showcase")

From the repository root:

```
yarn workspace luma.gl-examples-showcase-scene start
```

The showcase provides three scenes:

* **Chromatic Atlas**: repeated metallic and iridescent surfaces with animated lighting.
* **Crystal Cathedral**: architectural geometry, emissive accents, and atmospheric lighting.
* **Celestial Engine**: heavily instanced structures and animated orbiting emitters.

Interactive controls switch scenes, select forward/deferred/ray-tracing/debug renderers, toggle bloom, orbit the camera, and show retained instance and draw-call counts. Select **JSON LAB** to open the live JSON scene playground. Add `?backend=webgl` to either page to force the WebGL 2 path; the deferred and ray-tracing controls are disabled when WebGPU is unavailable.

The showcase implementation lives in `examples/anari/scenes/app.ts`; the playground lives in `examples/anari/scenes/playground.ts`, `playground-scene.ts`, and `playground-presets.ts`. Package-level tests demonstrate staged parameters, animated lights, shared-surface batching, zero-copy arrays, and rendering on available graphics backends.

The JSON playground supports click-to-inspect selection with the WebGPU ray-tracing renderer. Applications can use [`frame.pick(x, y)`](https://luma.gl/docs/api-reference/anari/anari-rendering.md#pickx-y) to retrieve retained surface/instance identities and world-space hit information. Selected marks also receive an inward outline that follows animation and camera movement.

## Primary-hit GPU channels[​](#primary-hit-gpu-channels "Direct link to Primary-hit GPU channels")

After rendering and submitting a ray-traced frame, `frame.captureChannels()` returns full-output-resolution integer-ID, ray-distance, and world-normal textures, together with a retained placement identity table. Captures are independent caller-owned snapshots and must be released with `channels.destroy()`. They perform an additional primary-ray traversal without CPU readback. See the [frame channel reference](https://luma.gl/docs/api-reference/anari/anari-rendering.md#capturechannels) for formats, ownership, and coordinate conventions. Ray distance is not projected device depth. The experimental `SelectionOutline` overlay consumes exact ID snapshots for visible selection boundaries. `projectedDepthTexture` and [`DepthTextureCopy`](https://luma.gl/docs/api-reference/anari/depth-texture-copy.md) support depth-tested raster overlays with matching camera and viewport conventions.

## Current limitations[​](#current-limitations "Direct link to Current limitations")

The current package is a focused proof of concept, not a complete ANARI implementation:

* No ANARI C API binding, binary protocol, conformance claim, or dynamic native renderer-library loading; custom runtimes use the local renderer registry.
* Geometry subtypes are limited to triangle meshes, spheres, cylinders, cones, and quads.
* Only one-dimensional data/reference arrays are implemented; array metadata is not interpreted or validated.
* Automatically generated triangle normals assume non-indexed triangle-list positions.
* Group-attached lights are not transformed by their owning instance.
* The `deferred` renderer is WebGPU-only and does not yet include clustered lighting, screen-space effects, bloom, or temporal velocity history.
* The WebGPU-only [ray-tracing renderer](https://luma.gl/docs/api-reference/anari/ray-tracing-renderer.md) builds Morton-sorted acceleration structures on the GPU. It supports progressive HDR rendering, retained material maps and alpha cutouts, up to eight diffuse or PBR bounces, smooth glass with absorption, and guided spatial denoising. The [material support table](https://luma.gl/docs/api-reference/anari/ray-tracing-renderer.md#material-support) lists supported maps and transport limits.
* Visibility, raster picking, volumes, clipping planes, raster shadow maps, and asynchronous frame mapping are not implemented; direct shadow rays are available only in the `raytrace` renderer.
* Experimental OpenUSD import does not support binary USDC crates or complete USD composition semantics.
* Imported glTF skin attributes require an application-supplied retained joint palette; automatic skin-palette binding in the showcase importer and animated glTF export are not yet implemented.
* Scene-color transmission samples an opaque-background capture and does not recursively refract multiple overlapping transmissive surfaces.
* WebGL 2 preserves the same scene API but does not support the WebGPU HDR presentation path.
* The ANARI device releases its renderer resources but does not destroy the underlying shared luma.gl graphics device.

For exact supported parameters and defaults, continue to the [`@luma.gl/anari` API reference](https://luma.gl/docs/api-reference/anari.md).

## Related pages[​](#related-pages "Direct link to Related pages")

* [Engine programming](https://luma.gl/docs/api-guide/engine.md)
* [How luma.gl fits together](https://luma.gl/docs/api-guide/luma-layers.md)
* [Experimental renderers](https://luma.gl/docs/api-reference/experimental.md)

### Chart motion and capture[​](#chart-motion-and-capture "Direct link to Chart motion and capture")

In the JSON playground, choose **Chart Motion** on WebGPU and click an animated mark. Six raster labels follow retained point instances. The playground copies current ray projected depth before drawing labels, so other chart marks can occlude their glyphs. Selection remains attached to the retained placement as it moves. Labels and outlines are composited after radiance presentation and do not enter temporal history. This example captures full-resolution hit channels each frame while labels are visible, adding a primary traversal and 28 bytes per output pixel of snapshot storage.

The **Ray quality** selector is available over the preview, including when the editor is hidden. **Interactive** enables adaptive resolution and temporal reprojection; **Still / capture** chooses full resolution, four primary samples per frame, and fixed quality. Quality changes retain the inspected camera and selection; the disabled **Scene settings** entry reports custom JSON parameters. A moving scene will not converge as a still scene would. For application-owned controls, use [`getRayTracingQualityPreset`](https://luma.gl/docs/api-reference/anari/ray-tracing-quality-presets.md).

For a repeatable baseline capture, start the scene example and run:

```
yarn workspace luma.gl-examples-showcase-scene start --host 127.0.0.1 --port 5180

node scripts/playwright/chart-baseline-capture.mjs --seed 17 --frames 8 --output /tmp/chart-ray

node scripts/playwright/chart-baseline-capture.mjs --renderer default --frames 8 --output /tmp/chart-raster

node scripts/playwright/chart-baseline-capture.mjs --motion --frames 8 --output /tmp/chart-motion
```

The harness writes `chart.png` and `metadata.json`, including scene JSON, drawing-buffer size, renderer settings, seed, frame count, browser version, and an optional `--hardware` label. `--software-gpu` uses the repository's software GPU launch configuration; Linux headless presentation requires an X display. Capture uses a fixed viewport, pixel ratio one, and exactly N submitted scene frames. Motion captures use frame-index time at 60 Hz; ordinary interactive rendering uses elapsed time. Keep captures on the same backend and hardware when comparing pixels. Reported elapsed time includes startup and capture; existing frame telemetry is CPU timing, not GPU timestamps. GPU memory measurement and hardware convergence baselines remain follow-up work.

### Compare diffuse transport[​](#compare-diffuse-transport "Direct link to Compare diffuse transport")

Choose **Chart Diffuse** in the JSON playground on WebGPU. It retains the baseline marks and camera, adds emissive materials, and requests `maxBounces: 2` with seed 17. Set `maxBounces` to `0` in the editor to compare direct-only lighting. Let the stationary scene accumulate frames; small emissive marks need many samples. Interactive/still quality presets preserve the bounce budget. This preset uses diffuse transport; the opt-in `pbr` mode below adds opaque reflection. Glass paths and emissive importance sampling remain unimplemented.

Capture a fixed frame count with:

```
node scripts/playwright/chart-baseline-capture.mjs --diffuse --frames 32 --seed 17 --output /tmp/chart-diffuse
```

### Compare opaque material transport[​](#compare-opaque-material-transport "Direct link to Compare opaque material transport")

Choose **Chart Materials** to compare matte bars, metallic columns with increasing roughness, and emissive marks reflected in a glossy floor. `transportMode: 'pbr'` enables the opaque reflective path; `diffuse` remains the default. The same `maxBounces` budget and `samplingSeed` control both modes. Use the Transport and Bounces controls for comparison, or pass `--materials --transport pbr --bounces 3` to the capture harness. See the [quality reference](https://luma.gl/docs/api-reference/anari/ray-tracing-quality-presets.md) for probability weighting, roughness bounds, and remaining material limitations.

### Bounded ray image export[​](#bounded-ray-image-export "Direct link to Bounded ray image export")

The lower-level experimental scene renderer exposes [`exportRayTracingImage`](https://luma.gl/docs/api-reference/anari/scene-renderer.md#tiled-ray-image-export) for fixed-camera RGBA8 tile export. Tiles share global sample coordinates and include clipped spatial/history halos, so guided filtering and progressive clamping agree at tile seams. The API keeps readback bounded to one tile, preserves the authored exposure, and cleans up on completion or cancellation. Applications provide full-image camera matrices and their own image encoder. This export API is separate from JSON playground scene-file export.

### Measure small-emitter convergence[​](#measure-small-emitter-convergence "Direct link to Measure small-emitter convergence")

With the playground server running, capture a reference at a higher frame count and use a different seed for the sweep. Keep dimensions, lighting and transport settings the same.

```
node scripts/playwright/chart-baseline-capture.mjs --small-emitter --seed 17 --frames 256 --history 256 --output /tmp/ray-reference

node scripts/playwright/chart-baseline-capture.mjs --small-emitter --seed 31 --frame-sweep 1,8,32,128 --history 256 --reference /tmp/ray-reference/chart.png --output /tmp/ray-sweep
```

Each checkpoint starts a fresh page and records accumulated samples, display RGB error, and wall time to capture readiness in `convergence.json`. Wall time includes page startup and presentation. A high-sample reference is an estimate whose noise contributes to the measured error.

Use `--antique-camera` in place of `--small-emitter` in both commands to capture the textured Antique Camera glTF study. The capture waits for the model to load before counting frames.

Use `--linear-hdr` on both commands and pass `radiance.rgba16f` as the reference to measure error before tone mapping, display conversion, denoising, and upscaling. The binary file starts with two little-endian uint32 dimensions followed by tightly packed RGBA16F rows at the internal ray-tracing resolution. RGB contains the authored exposure. The comparison ignores alpha and reports unnormalized linear RGB errors. Keep exposure and internal resolution fixed across the sweep.

```
node scripts/playwright/chart-baseline-capture.mjs --linear-hdr --small-emitter --seed 17 --frames 128 --history 256 --output /tmp/ray-hdr-reference

node scripts/playwright/chart-baseline-capture.mjs --linear-hdr --small-emitter --seed 31 --frame-sweep 1,8,32,64 --history 256 --reference /tmp/ray-hdr-reference/radiance.rgba16f --output /tmp/ray-hdr-sweep
```

### Compare emitter selection at matched GPU cost[​](#compare-emitter-selection-at-matched-gpu-cost "Direct link to Compare emitter selection at matched GPU cost")

Add `--gpu-timing` to request optional WebGPU timestamps. Each checkpoint reports the sum of the scene's recorded compute and render pass durations over its frames. Profiling records passes separately and can change their scheduling. A missing timing is reported as `null`. Browser startup, readback, and screenshots are outside the GPU measurements.

Use `--compare-emitters` with a static linear HDR sweep to run both emitter selection modes with the same seed and rendering settings. Use a separate high-sample reference from the same scene with explicit emitter sampling enabled. The mixed-emitter fixture adds a large dim source alongside a small bright source.

```
node scripts/playwright/chart-baseline-capture.mjs --linear-hdr --mixed-emitters --emitters on --seed 17 --frames 128 --history 256 --output /tmp/ray-emitter-reference

node scripts/playwright/chart-baseline-capture.mjs --linear-hdr --mixed-emitters --compare-emitters --seed 31 --frame-sweep 1,8,32,64 --history 256 --reference /tmp/ray-emitter-reference/radiance.rgba16f --output /tmp/ray-emitter-sweep
```

The output contains each mode's measured checkpoints and `emitter-comparison.json`. The comparison interpolates linear RGB RMSE within the overlapping measured GPU-cost ranges. It reports unavailable when timing support or overlap is missing. It does not extrapolate beyond either measured curve.
