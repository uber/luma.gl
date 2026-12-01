# GPUConvolution

[Sort](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-sort.md)[Segmented Sort](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-segmented-sort.md)[Transpose](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-transpose.md)[FFT 1D](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-fft1d.md)[FFT 2D](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-fft2d.md)[Convolution](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-convolution.md)

## At a glance

| Question                 | Answer                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| **Problem**              | Apply a centered same-size two-dimensional float32 convolution.                                               |
| **Reads / writes**       | Reads independently chunked packed input and kernel views; writes separate output chunks.                     |
| **Ownership**            | Public inputs and outputs are caller-owned; scratch storage is graph-owned transient memory.                  |
| **Output contract**      | One same-size convolved field with explicit zero or wrap boundaries.                                          |
| **Expected work**        | Uses direct chunk contributions or an explicit FFT pipeline selected from the configured strategy.            |
| **Chunks**               | Global field/kernel coordinates cross arbitrary chunks; FFT scratch remains bounded by one binding per field. |
| **Conditions / budgets** | May be conditioned with its dependent branch; encoding, submission, and publication remain application-owned. |
| **Neighborhood**         | field + kernel → GPUConvolution → raster filter, simulation, or analysis.                                     |

**Cost**Kernel area dominates direct work; padded field size dominates FFT work.

**Common mistake**Do not treat convolution as correlation or use even-sized centered kernels.

## Overview[​](#overview "Direct link to Overview")

`GPUConvolution` adds a same-size, centered two-dimensional `float32` convolution to a `GPUCommandGraph`. It accepts GPU-resident input, kernel, and output views and records either direct spatial passes or a graph-native frequency-domain pipeline. Neither path compiles, submits, or reads data back by itself.

The spectral path reuses the radix-2 planning and complex arithmetic factored out for `GPUFFT1D`. Packing, two forward transforms, spectral multiplication, the inverse transform, and cropping are all explicit graph nodes. Their nine logical complex scratch fields are graph-owned transients, so the compiler can alias fields whose lifetimes do not overlap.

## When to use[​](#when-to-use "Direct link to When to use")

Use `GPUConvolution` when source data and results remain on the GPU, particularly for repeated filters or kernels large enough for FFT convolution to amortize its packing, padding, and dispatch costs. It is also useful when boundary behavior and intermediate resource accounting need to stay explicit in a larger command graph. A CPU implementation is usually simpler for one-off, small fields that originate and finish on the CPU. For separable kernels, two specialized one-dimensional passes can also be substantially cheaper than either general strategy.

## Usage[​](#usage "Direct link to Usage")

```
import {GPUConvolution} from '@luma.gl/graph/gpu-primitives';



graph.add(new GPUConvolution({

  id: 'blur',

  input,

  kernel,

  output,

  width: 1024,

  height: 1024,

  kernelWidth: 15,

  kernelHeight: 15,

  boundary: 'zero',

  strategy: 'auto'

}));
```

All three values accept packed `GPUGraphDataView<'float32'>` or `GPUGraphVectorView<'float32'>` views belonging to the target graph. The input and output contain at least `width * height` row-major values. The kernel contains at least `kernelWidth * kernelHeight` values. Input, kernel, and output use separate graph buffers, and both kernel dimensions must be positive odd integers so the center is unambiguous.

## Physical chunks[​](#physical-chunks "Direct link to Physical chunks")

Input, kernel, and output partitions are independent. Chunk boundaries can split field or kernel rows; neighborhood coordinates remain global. Empty chunks, nonzero byte offsets, and spare capacity are supported. Output chunks must not overlap, and unused output rows remain unchanged.

Direct execution borrows the original chunks and accumulates contributions from each input/kernel chunk pair into each output chunk, using no scratch. Each output is initialized again on every encoding. Different partitions can change floating-point summation order; compare results with an appropriate tolerance.

FFT execution packs chunks directly into its existing padded complex fields and crops directly into output chunks. These fields are algorithm scratch, not concatenation of caller storage. The pipeline retains nine logical scratch fields; chunking adds pack/crop passes, not new fields.

This operation computes convolution rather than correlation. For output coordinate `(x, y)`, a kernel coordinate `(kx, ky)` samples the input at `(x - (kx - centerX), y - (ky - centerY))`.

## Boundaries[​](#boundaries "Direct link to Boundaries")

* `zero` samples zero beyond the input field. The FFT strategy pads each axis to the next power of two that contains the full linear convolution, then crops the original field.
* `wrap` uses periodic sampling. FFT execution requires power-of-two input dimensions and a kernel that fits inside the field; `auto` falls back to direct execution when those constraints are not met.

## Strategy selection[​](#strategy-selection "Direct link to Strategy selection")

`strategy` may be `auto`, `direct`, or `fft`. The initial `auto` heuristic selects direct execution for kernel areas through `GPU_CONVOLUTION_AUTO_DIRECT_KERNEL_AREA` (currently 4096, approximately a 64-by-64 square) and FFT execution above that cutoff when the FFT dimensions and device limits are supported. Explicit strategies are useful for workload-specific measurements.

`getGPUConvolutionSupport(device, props)` reports the selected strategy, planned dimensions, and any device or FFT constraint that prevents execution. `convolution.stats` and `makeGPUConvolutionStats(props)` expose the direct multiply-add count, padded FFT field, transform and dispatch counts, and logical transient byte requirement. Pass counts describe the contiguous baseline; inspect the compiled graph for actual chunk-lowered counts. Include `input`, `kernel`, and `output` in the support query to check active chunk bindings rather than whole logical fields.

## Performance notes[​](#performance-notes "Direct link to Performance notes")

Direct execution performs `width * height * kernelWidth * kernelHeight` multiply-adds. It avoids padding and intermediate buffers, so small kernels usually win; performance is driven by kernel area, input-cache reuse, boundary checks, and memory bandwidth. The current general shader does not detect separable kernels.

The number of direct passes grows with the product of input, kernel, and output chunk counts. More selective neighborhood routing remains performance work; many tiny chunks can be expensive.

FFT execution scales with the padded field size times its logarithm rather than kernel area, but it performs three complete transforms plus packing, spectral multiplication, and cropping. Large kernels can amortize that fixed work. Zero boundaries can round each padded dimension up sharply, so a small change in field or kernel shape may move the crossover. Memory capacity and the graph compiler's transient aliasing are also important for the nine logical complex scratch fields.

Subgroups offer limited benefit to the direct path because neighboring lanes do not exchange a fixed reusable value pattern for arbitrary kernels. Early horizontal FFT butterflies could reuse the optional subgroup machinery from `GPUFFT1D`, but vertical strided stages and the pack, multiply, and crop passes would be unchanged. The spectral convolution path is therefore portable for now; benchmark evidence across the complete pipeline should gate any subgroup specialization.

`runGPUConvolutionBenchmark(device, options)` correctness-gates direct and FFT paths for small, medium, and large kernels, reports CPU encode and available GPU timestamp distributions, and identifies the first measured kernel area where FFT wins. Measure representative field and kernel shapes instead of treating the initial area cutoff as device-independent.

## Current limits[​](#current-limits "Direct link to Current limits")

* WebGPU only; no WebGL fallback.
* Packed scalar `float32` fields and kernels only.
* Same-size output with centered, odd-sized kernels.
* Zero and wrap boundaries only.
* FFT dimensions are powers of two no larger than 2048.
* Each active caller chunk binding must fit device limits. Direct execution supports logical fields larger than one binding; FFT execution still requires each padded complex field to fit one binding. `auto` falls back to direct execution when the FFT plan is unsupported.
* Out-of-place buffers only; no hidden submission or readback.
