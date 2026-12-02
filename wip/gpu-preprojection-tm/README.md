# Spike: GPU double-single transverse Mercator / UTM preprojection

Not for merge. Findings, tables and a design sketch: `~/dev/visgl/research/gpu-projection/notes.md`
on spiral (copy in the spike report).

- `src/transverse-mercator-reference.ts`: binary64 Krüger series (Karney 2011).
- `src/double-single.ts`: f32 error-free transformations emulated with `Math.fround`.
- `src/transverse-mercator-double-single.ts`: origin uniforms and the CPU emulator of the kernel,
  with per-stage precision switches.
- `src/transverse-mercator-shaders.ts`: WGSL compute and GLSL ES 3.00 transform-feedback shaders.
- `src/browser-benchmark.ts`, `scripts/run-browser-benchmark.mjs`: headless Chromium runner.
- `scripts/make-reference.py`: PROJ reference data (pyproj).
- `scripts/analyze-accuracy.ts`: emulator accuracy, ablation and CPU timings.

```sh
~/spikes/mamba/envs/cugeo/bin/python -I scripts/make-reference.py data 1000000
node scripts/analyze-accuracy.ts data
node scripts/run-browser-benchmark.mjs webgpu,webgl2 5
node --test test/*.test.ts
../../node_modules/.bin/tsc -p tsconfig.json
```
