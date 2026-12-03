# Spike: GPU double-single transverse Mercator / UTM preprojection

Research only. Not for merge. The pull request description has the findings, the accuracy and
speed tables, and a design sketch. It is reference for the GPU projection item of
visgl/deck.gl#10739.

- `src/transverse-mercator-reference.ts`: binary64 Krüger series (Karney 2011).
- `src/double-single.ts`: f32 error-free transformations emulated with `Math.fround`.
- `src/transverse-mercator-double-single.ts`: origin uniforms and the CPU emulator of the kernel,
  with per-stage precision switches.
- `src/transverse-mercator-shaders.ts`: WGSL compute and GLSL ES 3.00 transform-feedback shaders.
  Every rounding step of the error-free transformations goes through `fenceFloat` (integer OR
  with run-time zero bits), so fast-math driver compilers cannot remove the low parts.
- `src/self-test.ts`: 16 fixed points against the binary64 series (`globalThis.runSelfTest`).
- `src/browser-benchmark.ts`, `scripts/run-browser-benchmark.mjs`: headless Chromium runner.
- `scripts/make-reference.py`: PROJ reference data (pyproj).
- `scripts/analyze-accuracy.ts`: emulator accuracy, ablation and CPU timings.

```sh
python3 -I scripts/make-reference.py data 1000000            # needs pyproj (PROJ 9.9.0 was used)
node scripts/analyze-accuracy.ts data
node scripts/run-browser-benchmark.mjs webgpu,webgl2 5            # data/browser.json, data/self-test.json
node scripts/run-browser-benchmark.mjs webgpu,webgl2 5 unfenced   # same kernel without fences
node --test test/*.test.ts
../../node_modules/.bin/tsc -p tsconfig.json
```
