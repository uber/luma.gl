---
slug: /api-reference/experimental/gpu-core/gpu-hierarchy-layout
---

import {GPUCoreDocsTabs} from '@site/src/components/docs/gpu-core-docs-tabs';
import {GPUOperationContract} from '@site/src/components/docs/gpu-operation-contract';
import {GPUTraceViewerExample} from '@site/src/examples';

# GPUHierarchyLayout

<GPUCoreDocsTabs active="hierarchy-layout" />

## Overview

`GPUHierarchyLayout` converts parent and child expansion flags into effective row heights and
exclusive GPU-scanned positions. It supports interactive process/thread collapse without
rebuilding source data or render commands.

The live trace viewer demonstrates the motivating interaction directly: collapsing a process
retains one representative row, collapsing a thread retains its first lane, and later rows move
into place through GPU-scanned offsets. The underlying source spans and their stable identities
never move.

<GPUTraceViewerExample embedded />

<GPUOperationContract operation="gpu-hierarchy-layout" />

## Concepts

A hierarchical list can be laid out as a flat sequence when every child row publishes an effective
height. Expanded rows keep their configured height; collapsed parents replace their child group
with one summary height and zero out the remaining children. An exclusive scan turns those heights
into stable row offsets. Updating expansion flags therefore changes layout entirely on the GPU
without changing source identity.

### When to use it

This layout fits large, regularly grouped views whose expansion state changes more often than their
source data: process/thread lanes, grouped timelines, layer panels, and batched diagnostic rows.
The resulting heights and offsets can drive rendering and picking in the same frame without asking
the CPU to rebuild a visible-row array after every expand or collapse interaction.

The current contract assumes a fixed `childrenPerParent` and one parent level. Use a CPU layout or a
more general hierarchy algorithm for arbitrary-depth trees, variable child ranges, text measurement,
or constraints that depend on sibling content. The primitive computes scalar row placement; it does
not choose styling or animation.

```ts
import {GPUHierarchyLayout} from '@luma.gl/graph/gpu-primitives';

graph.add(new GPUHierarchyLayout({
  id: 'process-thread-layout',
  parentStates: processExpansionFlags,
  childStates: threadExpansionFlags,
  heights: threadHeights,
  offsets: threadOffsets,
  childrenPerParent: 4,
  expandedChildHeight: 4,
  collapsedChildHeight: 1,
  collapsedParentHeight: 1
}));
```

Inputs and outputs may be packed `GPUGraphDataView<'uint32'>` values or ordered
`GPUGraphVectorView<'uint32'>` partitions. A nonzero state is expanded; a zero state is collapsed.

- Expanded parents publish one height for each child.
- Expanded children use `expandedChildHeight`.
- Collapsed children use `collapsedChildHeight`.
- A collapsed parent publishes `collapsedParentHeight` through its first child; its other children
  publish zero.
- `GPUScan` converts the effective child heights into stable exclusive row offsets.

`childStates.length` must equal `parentStates.length * childrenPerParent`. Both output lengths
must equal the child count. Parent states, child states, heights, and offsets may use independent chunk boundaries.

### Partitioned hierarchy identity

Partition boundaries are storage and update boundaries, not hierarchy boundaries. Cumulative row
counts assign every parent and child one stable global ID. When a child chunk crosses a parent
chunk boundary, `GPUHierarchyLayout` emits an explicit pass for each intersecting range and uses
the global child ID to select its parent. It never concatenates or repacks either vector.

This matters for streamed or incrementally replaced batches: an application can replace one
parent or child allocation while preserving source identity and output partitions. Empty chunks
retain their position. The exclusive scan carries layout offsets across child chunks, so the
result is identical to laying out one explicitly packed sequence.

Heights and offsets are caller-owned and cannot alias each other or their input buffers.

Expansion states can be updated between graph encodings. The operation allocates only graph-owned
scan scratch and does not submit, repack, or read back data.


## Chunked storage

Parent states, child states, heights, and offsets may have independent chunk boundaries or mix atomic and vector views. Cumulative logical row IDs define parent/child relationships. Height passes intersect child/output spans with parent ranges, and the scan carries offsets across every output chunk. Empty chunks do not introduce hierarchy or scan boundaries.
