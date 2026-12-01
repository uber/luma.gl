---
slug: /api-reference/experimental/gpu-core/gpu-segmented-sort
---

import {GPUCoreDocsTabs} from '@site/src/components/docs/gpu-core-docs-tabs';
import {GPUOperationContract} from '@site/src/components/docs/gpu-operation-contract';

# GPUSegmentedSort

<GPUCoreDocsTabs active="segmented-sort" />

## Overview

`GPUSegmentedSort` stably sorts many independent key/value domains that already reside in four
packed GPU buffers. Each segment remains a separate comparison domain, but equal-width segments
share one compute dispatch. One hundred three-row sorts therefore require one graph node and one
dispatch, not one hundred individually encoded sorts.

The primitive does not pack streaming chunks, allocate physical GPU buffers, submit commands, or
read results back. Its inputs and outputs remain caller-owned `GPUGraphDataView<'uint32'>` views.

<GPUOperationContract operation="gpu-segmented-sort" />

## When to use segmented sorting

Choose the contract that matches the source layout:

- [`GPUSort`](/docs/api-reference/experimental/gpu-core/gpu-sort) orders one complete packed
  domain, including larger inputs that need a multi-workgroup radix sort.
- `GPUBatchSort` preserves independently allocated `GPUGraphVectorView` chunks and selects an
  algorithm separately for each chunk. CORE WebGPU cannot bind arbitrarily many unrelated chunk
  buffers in one shader without explicitly repacking them.
- `GPUSegmentedSort` orders independent domains that already share one parent buffer per key,
  payload, sorted-key, and sorted-payload stream. It never moves a value across segment boundaries
  and never overwrites padding between segments.

Typical packed-segment workloads include mesh-local Morton permutations, tile-local ordering,
spatial bins, and small independent partitions inside explicitly provisioned columnar storage.

## Example

```ts
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import {GPUSegmentedSort} from '@luma.gl/graph/gpu-primitives';

const graph = new GPUCommandGraph(device, {id: 'sort-packed-meshes'});

const sort = new GPUSegmentedSort({
  id: 'mesh-morton-order',
  keys: mortonKeyView,
  values: triangleIdView,
  outputKeys: sortedMortonKeyView,
  outputValues: sortedTriangleIdView,
  segments: [
    {
      keysOffset: 0,
      valuesOffset: 0,
      outputKeysOffset: 0,
      outputValuesOffset: 0,
      length: 12
    },
    {
      keysOffset: 16,
      valuesOffset: 16,
      outputKeysOffset: 16,
      outputValuesOffset: 16,
      length: 11
    }
  ]
});

graph.add(sort);

const compiledGraph = graph.compile();
const commandEncoder = device.createCommandEncoder({id: 'sort-packed-meshes'});
compiledGraph.encode(commandEncoder, {parameters: undefined});
device.submit(commandEncoder.finish());
```

Both example segments fit a 16-lane bitonic network, so they run in separate workgroups within the
same `mesh-morton-order-bitonic-local-16` graph node. Output rows 12–15 remain untouched.

## Constructor

### `new GPUSegmentedSort(props)`

```ts
type GPUSortSegment = {
  keysOffset: number;
  valuesOffset: number;
  outputKeysOffset: number;
  outputValuesOffset: number;
  length: number;
};

type GPUSegmentedSortProps = {
  id?: string;
  keys: GPUGraphDataView<'uint32'>;
  values: GPUGraphDataView<'uint32'>;
  outputKeys: GPUGraphDataView<'uint32'>;
  outputValues: GPUGraphDataView<'uint32'>;
  segments: readonly GPUSortSegment[];
  direction?: 'ascending' | 'descending';
};
```

All four views must use packed, unsigned 32-bit rows. Each domain offset is expressed in logical
rows relative to its own parent view, not as an absolute physical-buffer byte offset. Input and
output domains can begin at different rows; the four parent views do not need matching total
capacities.

A segment contains zero through 256 rows. Every source and destination range must fit its parent
view. Populated sorted-key destination ranges must not overlap each other, and populated
sorted-payload destination ranges must not overlap each other. Both destination buffers must be
distinct from both source buffers and from one another.

`direction` defaults to `ascending`. Equal keys retain their original segment-local order in both
directions, including the maximum unsigned value `0xffffffff`.

The constructor snapshots segment descriptors. Editing the original descriptor objects later does
not change a recorded operation. Changing the segment layout requires a new operation and graph;
changing only caller-owned key and payload contents does not.

## `getCommandNodes(graph)`

Adds one compute node for each occupied padded workgroup width. Possible widths are 2, 4, 8, 16,
32, 64, 128, and 256, so any number of supported segments requires at most eight nodes. Empty
segments add no node; one-row domains share the two-lane bucket with two-row domains.

Every segment is assigned one workgroup. Dispatches automatically expand across all three WebGPU
dispatch dimensions where necessary and guard surplus workgroups in partially populated layouts.
Node identifiers follow `${id}-bitonic-local-${width}`.

Each workgroup loads its segment keys once, performs a stable padded bitonic sorting network, and
gathers the paired payload into its corresponding output range. A subgroup-capable device keeps
subgroup-local compare/exchange stages in registers and uses shared memory only across subgroup
boundaries. Other devices retain the original all-shared-memory network automatically.

Descriptors are compile-time shader constants, so each generated shader binds only four storage
buffers and requires no timestamp query, descriptor upload, or scratch allocation. The optional
subgroup path does not change graph nodes, storage, ordering, or the public API.

The operation only records graph work. Compilation, encoding, submission, and optional result
readback remain application-owned.

## Limitations

Segments larger than 256 rows are rejected. Use `GPUSort` for an individual larger domain or
`GPUBatchSort` for separately allocated chunks. A segmented multi-workgroup radix implementation
could extend this contract later without changing independent-domain semantics.


## Chunked storage

Each parent column may be an atomic view or an independently partitioned vector. A CPU-known sort segment may cross physical chunk seams, and output gaps remain untouched. Atomic parents retain the width-bucket workgroup kernels. Vector parents borrow each logical segment and use stable chunk-aware `GPUSort` within that domain. The existing limit of 256 rows per segment remains a domain constraint; use `GPUSort` for larger or global domains.
