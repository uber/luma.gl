# GPUScan

[Scan](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-scan.md)[Segmented Scan](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-segmented-scan.md)[Scatter](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-scatter.md)[Gather](https://luma.gl/next/docs/api-reference/experimental/gpu-core/gpu-gather.md)

## Overview[​](#overview "Direct link to Overview")

`GPUScan` computes a parallel prefix sum, commonly called a scan, over `uint32` values in a `GPUCommandGraph`. Scans are exclusive by default and may be inclusive, segmented, or both.

## At a glance

| Question                 | Answer                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **Problem**              | Give each row the sum contributed before it, or through it in inclusive mode.                                          |
| **Reads / writes**       | Reads packed uint32 values and optional segment flags; writes packed prefixes.                                         |
| **Ownership**            | Input, flags, and output are caller-owned; hierarchical scratch is graph-owned transient storage.                      |
| **Output contract**      | Exact, source-aligned, and modulo 2^32.                                                                                |
| **Expected work**        | Linear reads/writes plus bounded hierarchical block-summary and offset passes.                                         |
| **Chunks**               | Input and flags align by logical row; atomic and vector views and independent output capacity topologies may be mixed. |
| **Conditions / budgets** | Can sit inside a conditioned branch; standalone scan has no resumable plan.                                            |
| **Neighborhood**         | counts or flags → GPUScan → offsets, cumulative values, or compaction scatter.                                         |

**Cost**The complete input and hierarchy summaries are processed even when the final count is small.

**Common mistake**Do not confuse exclusive output positions with inclusive cumulative totals.

## Concepts[​](#concepts "Direct link to Concepts")

A prefix sum turns a sequence into running totals. Whether the current value participates in its own total distinguishes the two modes:

| Mode      | Input `[3, 1, 4, 2]` produces | Typical uses                                                |
| --------- | ----------------------------- | ----------------------------------------------------------- |
| Exclusive | `[0, 3, 4, 8]`                | Output offsets, stream compaction, variable-size allocation |
| Inclusive | `[3, 4, 8, 10]`               | Cumulative distributions, running counts, cumulative sizes  |

A segmented scan restarts that running total within one input. For segment-start flags `[1, 0, 1, 0]`, the same input produces exclusive output `[0, 3, 0, 4]` or inclusive output `[3, 4, 4, 6]`. This is useful for grouped table rows, per-path geometry, per-level layout, and other adjacent records that need independent prefixes without separate dispatches.

Choose a scan when each row needs the total contributed by preceding rows. Besides compaction, this supports vertex offsets for variable-size geometry, text or path expansion, cumulative distributions, grouped layout offsets, and allocation positions in fixed-capacity output. Use a reduction when only the final total matters; use compaction when the desired result is already a dense list rather than the offsets used to build one.

“Hierarchical” describes how the implementation scales, not another output mode. Each workgroup scans a block, higher levels scan the block summaries, and offset passes propagate those totals back down. Callers see one logical result even when the input spans many workgroups or vector chunks.

## Usage[​](#usage "Direct link to Usage")

```
graph.add(new GPUScan({

  id: 'selection-offsets',

  input: flags,

  output: offsets

}));
```

Set `mode: 'inclusive'` when each output should include its corresponding input value. Supply `segmentFlags` to reset the prefix at every nonzero flag:

```
graph.add(new GPUScan({

  id: 'cumulative-counts-by-group',

  input: counts,

  output: cumulativeCounts,

  mode: 'inclusive',

  segmentFlags: groupStarts

}));
```

`input` and `output` may be packed, four-byte-aligned `GPUGraphDataView<'uint32'>` values or `GPUGraphVectorView<'uint32'>` values. The output must cover the input's logical length; scalar views may provide extra capacity, while vector views must have equal logical lengths. Physical chunk boundaries may differ.

`segmentFlags`, when supplied, must cover the logical length of `input` and must not share an underlying graph buffer with `output`. Its physical chunk boundaries may differ. The first logical row begins a segment even if its flag is zero. Every later nonzero flag begins a new segment. Segments continue across vector chunk boundaries unless the first row in a later chunk is flagged.

Scan treats chunked vectors as one logical sequence, while all caller-visible buffers and chunk boundaries remain intact. It scans each chunk locally, scans the ordered chunk totals, and adds the resulting carry to each original output chunk. Empty chunks retain their place in that sequence.

For input `[1, 0, 1, 1]`, exclusive output is `[0, 1, 1, 2]` and inclusive output is `[1, 1, 2, 3]`. With segment flags `[1, 0, 1, 0]`, those outputs become `[0, 1, 0, 1]` and `[1, 1, 1, 2]` respectively.

The implementation scans 256 values per workgroup, recursively scans block sums, and propagates block offsets back to lower levels. Segmented scans propagate associative `(sum, segment)` summaries between workgroups and only apply a carry before the first local segment start. Vector scans add transient chunk-summary and carry buffers; they never concatenate or repack caller data. All scratch allocations participate in graph lifetime reuse. Arbitrary non-power-of-two lengths are supported. A zero-length scan adds no nodes.

All arithmetic wraps modulo 2^32. Signed, floating-point, minimum/maximum, and custom associative scans remain future work.

### Split-word 64-bit scan[​](#split-word-64-bit-scan "Direct link to Split-word 64-bit scan")

`GPUScanUint64` computes inclusive prefixes modulo 2^64 using packed `uint32` low and high words:

```
graph.add(new GPUScanUint64({inputLow, inputHigh, outputLow, outputHigh}));
```

All four operands accept atomic views or chunked vectors with independent boundaries. Inputs must have equal logical lengths. Outputs may have extra capacity; only the input-length prefix is written. Empty input writes nothing. Carries cross chunk boundaries, and adjusted high-word scratch follows the high input's topology without packing caller data.

Low output buffers must be separate from both inputs and the high output. The high output may reuse the high input's storage: the operation reads all high words into scratch before writing their prefixes. Chunks within each output must not overlap. Each encoding rebuilds the carry; an aliased high input reads the previous output unless the caller updates it.

## Performance notes[​](#performance-notes "Direct link to Performance notes")

### Subgroup acceleration[​](#subgroup-acceleration "Direct link to Subgroup acceleration")

Unsegmented scans automatically use WebGPU subgroup operations when the created device exposes the `subgroups` feature and the browser exposes the `subgroup_id` WGSL language extension. The portable workgroup implementation remains the fallback, and segmented scans always use it. Subgroup lanes are mapped to explicit logical indices so prefix order does not depend on implementation-defined invocation layout.

See [Optional WebGPU and WGSL features](https://luma.gl/next/docs/api-reference/webgpu/optional-features.md) for why these two capabilities use different discovery and request mechanisms.

This path is especially relevant to GPU-resident trace visualization: hierarchy layout and stable visibility compaction both scan large flag arrays on interactive updates. The GPU Trace Viewer uses `featureLevel: 'core-max'`, so recent Chrome releases opt into the fast path automatically when the adapter supports it and report the selected path in the inspector.

### Live benchmark[​](#live-benchmark "Direct link to Live benchmark")

The standalone subgroup scan reduces block-local synchronization, but its global reads, writes, summary hierarchy, and offset passes can make the full operation bandwidth-bound. On an Apple M4 Max, isolated 250K–10M element `GPUScan` measurements did not show a consistent end-to-end gain. Do not assume that fewer barriers automatically improve a bandwidth-bound scan or trace update.

`runGPUWorkgroupScanBenchmark(device)` provides a complementary command-graph benchmark for the synchronization-sensitive case. It compares graph-owned portable and subgroup compute nodes that repeatedly scan generated values and write only one checksum per workgroup. Correctness is gated by a shared CPU checksum oracle, strategy order alternates between measured iterations, and reported GPU timings are normalized per dispatch. On the same M4 Max, its default 32-round workload was approximately 60% faster with subgroups. This is a compute-local upper-bound use case rather than a prediction for standalone `GPUScan`.

**GPUScan compute benchmark**

**65,536** uint32 elements/dispatch ·<!-- --> **256** local scan blocks

| Implementation        | Supported | Barriers | GPU median | Relative | Element throughput |
| --------------------- | --------- | -------- | ---------- | -------- | ------------------ |
| GPUScan               | ✓         | 17       | —          | 1.00×    | —                  |
| Subgroup optimization | —         | —        | —          | —        | —                  |

* Each round applies the 256-element exclusive prefix operation used inside GPUScan.
* Throughput is uint32 input elements processed per second.

Workgroups256Rounds1

Run benchmark

Mobile quality · smallest workload
