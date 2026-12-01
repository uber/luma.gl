---
slug: /api-reference/experimental/gpu-core/gpu-flag-offsets
---

import {GPUCoreDocsTabs} from '@site/src/components/docs/gpu-core-docs-tabs';
import {GPUOperationContract} from '@site/src/components/docs/gpu-operation-contract';

# GPUFlagOffsets

<GPUCoreDocsTabs active="flag-offsets" />

## Overview

`GPUFlagOffsets` turns one packed binary flag stream into exclusive dense indices and a
GPU-resident count. It is the smallest useful materialization step after a classifier.

<GPUOperationContract operation="gpu-flag-offsets" />

## When to use it

Use it when later GPU work needs a stable destination for every accepted slot, or when an indirect
consumer needs the number of accepted slots. Typical uses include nullable-value layout, stable
scatter, variable-length value offsets, and the logical-element stream at one nesting depth.

Use `GPUScan` directly if no total count is needed. Use `GPUCompaction` if the operation should also
move `uint32` values. Use `GPUSegmentedLayout` if value, element, and group layout are all needed at
one depth. For nested layouts, compose one shared `GPUFlagOffsets` for leaf validity with one
element `GPUFlagOffsets` and `GPUSegmentOffsets` per depth.

## Contract

| View | Length | Meaning |
| --- | ---: | --- |
| `flags` | slot count | Packed values that must be exactly zero or one |
| `offsets` | at least slot count | Exclusive prefix sum; the dense destination for each slot |
| `count` | at least 1 | Total set flags in element zero |

`flags` and `offsets` may independently be atomic views or `GPUGraphVectorView`s with different
partitions. The scan carries across chunks without repacking their buffers, and `count` covers
the complete flag sequence. Extra offset capacity is left untouched. An empty input writes
`count[0] = 0`. No offset element exists for an empty input. Counts and offsets use `uint32`
arithmetic, so callers must retain page or batch boundaries before overflow.

## Usage

```ts
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import {GPUFlagOffsets} from '@luma.gl/graph/gpu-primitives';

const graph = new GPUCommandGraph(device, {id: 'nullable-column'});

graph.add(new GPUFlagOffsets({
  id: 'present-values',
  flags: validity,
  offsets: valueOffsets,
  count: nonNullValueCount
}));
```

The class contributes graph nodes only. It does not allocate public outputs, compile the graph,
submit work, or map the count. A compiled graph can be reused when its view sizes and topology stay
fixed; imported buffers may be rebound for each encoding.

## Costs and mistakes

The complete flag stream is scanned even when few values are present. Keep flags GPU-resident when
several consumers reuse the result; a CPU round trip solely to obtain the count defeats the main
benefit. Values greater than one are summed, not clamped, so normalize arbitrary predicates before
calling the operation.
