# GTAO and SSR rendered-scene benchmark

This is the first rendered-scene baseline for [Effects #4059](https://github.com/visgl/luma.gl/issues/4059). The fixture rasterizes a glossy floor, a rough wall, a moving colored blocker, and a thin post into color, view normals and roughness, hardware depth, and unjittered motion textures. It runs the production GTAO and SSR effect definitions independently through `EffectRenderer` on WebGPU.

## Reproduce

```sh
yarn test-browser-benchmarks --silent=false modules/engine/test/effects/screen-space-effects-benchmark.spec.ts
```

The opt-in benchmark prints JSON with the browser, adapter, pass count, timing percentiles, and phase metrics. Timestamp queries are required. The fixture renders at 640 × 360. GTAO uses half resolution and radius 1. SSR uses the balanced half-resolution preset and velocity reprojection. Both receive the same sequence of 48 frames and a fresh renderer for each mode.

- The camera stays fixed. The blocker holds still for 16 frames, travels across the floor over 16 frames, and holds still for 16 more. Its motion vector comes from the previous and current raster transforms.
- Each effect runs once with a zero history weight and once with its normal retained history weight. Both modes execute the same pass schedule, including writing history textures. This measures the effect of using history within the existing pipeline.
- GPU time sums WebGPU begin/end timestamps for each effect pass, including the color seed pass and debug composite. The geometry pass, texture readback, timestamp resolve, CPU work, and presentation are outside those timestamps. Each trial reports 40 samples after skipping the first eight frames.
- Temporal change is RMS consecutive-frame RGB difference on the normalized 8-bit effect debug output. GTAO shows ambient visibility and SSR shows confidence-weighted reflection color. The static holds use the last eight frame pairs each. The motion phase uses 15 pairs within that phase. The JSON also reports change and coverage among pixels that differ from the neutral output by more than two byte values in either frame.

## Baseline

Three separate Headless Chromium 151 runs on an Apple WebGPU adapter reporting `metal-3` and `core-max`. Each effect recorded seven timed passes per sampled frame. This run used [luma.gl master at c003f4449f](https://github.com/visgl/luma.gl/commit/c003f4449f).

| Effect | History | GPU median per trial (ms) | GPU p90 per trial (ms) | Static RGB RMS (%) | Motion RGB RMS (%) | Settled RGB RMS (%) |
| --- | --- | --- | --- | --- | --- | --- |
| GTAO | Zero weight | 2.96 / 2.62 / 2.56 | 5.41 / 4.89 / 4.13 | 0.261 | 0.709 | 0.347 |
| GTAO | Retained | 2.68 / 2.67 / 3.04 | 4.20 / 3.86 / 4.36 | 0.208 | 0.657 | 0.262 |
| SSR | Zero weight | 1.69 / 1.68 / 1.62 | 4.90 / 6.04 / 3.56 | 0.272 | 0.658 | 0.355 |
| SSR | Retained | 1.75 / 1.76 / 1.77 | 2.78 / 2.13 / 3.41 | 0.130 | 0.582 | 0.146 |

Static-hold RGB change fell by about 20% for GTAO and 52% for SSR with retained history. The stability metrics were identical across runs. GPU timing tails varied across runs, and the small differences in median time should be treated as specific to this measurement.

The motion metric includes actual changes in visibility and reflections as the blocker moves. It measures apparent change and cannot distinguish accurate response from lag or ghosting. A matched-quality comparison needs a reference sequence and disocclusion-region error. This baseline measures luma.gl’s own passes. Cross-implementation timings against [XeGTAO](https://github.com/GameTechDev/XeGTAO) and [FidelityFX SSSR](https://github.com/GPUOpen-Effects/FidelityFX-SSSR), and separate camera-motion and cut sequences, remain follow-up work.
