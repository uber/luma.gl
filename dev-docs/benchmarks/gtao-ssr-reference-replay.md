# Replay the GTAO and SSR benchmark on native implementations

This replay fixture uses the exact camera, geometry, and 48-frame animation from the
[rendered-scene benchmark](./gtao-ssr-rendered-scene.md). It exports the G-buffer once in
frame order and records luma.gl's retained GTAO and SSR output. A comparison tool accepts
normalized output frames and native GPU timestamp measurements from an external runner.

## Export and verify the reference scene

```sh
VITE_LUMA_EFFECTS_REPLAY=1 yarn test-browser-benchmarks --silent=false \
  modules/engine/test/effects/screen-space-effects-benchmark.spec.ts
```

The output goes to `.vitest/screen-space-effects-replay`. Transfer this directory to the
native host as a bundle. The manifest records dimensions, phase length, column-major
camera matrices, and the SHA-256 of each input frame. For every `inputs/NNN.bin`, the
planes are contiguous in the following order. Rows are tightly packed, with top-left
origin and little-endian float components.

| Plane | Format | Convention |
| --- | --- | --- |
| Scene color | RGBA8 UNORM | Linear light, opaque alpha |
| Normals and roughness | RGBA8 UNORM | RGB is view-space normal × 0.5 + 0.5. Alpha is perceptual roughness. |
| Velocity | RG16 FLOAT | Current minus previous normalized UV, positive Y down, zero jitter |
| Depth | R32 FLOAT | Non-reversed hardware depth in [0, 1], clear value 1 |

## Run the native effects

- **XeGTAO.** Use the same depth and projection and supply the decoded view-space normals.
  Run the upstream depth prefilter, main visibility pass, and denoiser. For the first
  measurement, record the full-resolution native preset along with its slice count and
  radius. When running a half-resolution comparison, record the depth-aware reconstruction
  used to return to capture extent. Report raw visibility in RGB, with 1 as unoccluded.
  Apply the same jitter sequence on each repeat. If adding a temporal reconstruction around
  XeGTAO, report that as a separate run with its own timings. [Intel XeGTAO](https://github.com/GameTechDev/XeGTAO)
- **FidelityFX SSSR.** Use the linear color, standard hardware depth, and packed motion.
  Decode and normalize the view normals and transform them with the inverse view rotation
  into world space. Set the normal unpack controls for the resulting storage format.
  Extract alpha from the normal plane as perceptual roughness and set
  `isRoughnessPerceptual`. The replay motion already uses top-left UV units, so use
  `motionVectorScale = {1, 1}` with the documented 1.5 convention. Use a black
  environment fallback to isolate screen-space reflections. Include depth hierarchy,
  classification, intersection, and denoising in the effect timing. Export the linear
  reflected RGB contribution before scene compositing and tone mapping.
  [FidelityFX SSSR 1.5 integration guide](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/stochastic-screen-space-reflections/)

Create fresh native effect contexts for frame zero and run all 48 frames in order. Keep
timestamps around the complete effect, including any output reconstruction, with transfers,
readback, and presentation outside the timed range. Report API, adapter, driver, revision,
preset, internal resolution, and any history settings. Compare GPU times on the same physical
GPU and report the APIs separately.

The native executables and native GPU results are still pending. The fixture and scorer
were verified on an Apple WebGPU host using the two luma.gl output sequences.

## Compare results

A runner writes one full-resolution `NNN.rgba8` per frame, tightly packed in top-left
order. RGB is linear, clamped to [0, 1], and rounded to UNORM8. Alpha is ignored.
Its `run.json` includes:

- `implementation`, `revision`, `adapter`, `options`, and `timedScope`.
- `effect` set to `gtao` or `ssr`.
- `sceneHash`, the SHA-256 of the exact `scene.json` bytes. Verify its frame hashes
  while loading the capture.
- `warmupFrames: 8` and `gpuMilliseconds` with 40 samples, beginning at frame 8.

```sh
capture=.vitest/screen-space-effects-replay
node scripts/effects/compare-screen-space-replay.mjs "$capture" "$capture/gtao" path/to/xegtao
node scripts/effects/compare-screen-space-replay.mjs "$capture" "$capture/ssr" path/to/fidelityfx-sssr
```

The scorer verifies the manifest and input checksums and compares frame sizes and effect labels. It
reports median and p90 GPU pass time and three phase metrics. Temporal RGB RMS measures
change within each implementation. Same-frame RGB RMS measures disagreement between
implementations. It takes a converged reference to turn disagreement into a quality
ranking. The static holds use the last eight consecutive frame pairs, and the moving
phase uses all 15 pairs within that phase.
