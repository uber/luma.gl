---
slug: /api-reference/experimental/gpu-core/gpu-visibility-workflow
---

import {GPUCoreDocsTabs} from '@site/src/components/docs/gpu-core-docs-tabs';
import {GPUOperationContract} from '@site/src/components/docs/gpu-operation-contract';

# GPUVisibilityWorkflow

<GPUCoreDocsTabs active="visibility-workflow" />

## Overview

`GPUVisibilityWorkflow` is a renderer-independent command-graph fragment that intersects
source-aligned visibility masks, stably compacts visible source IDs, and publishes the visible
count. The count can point directly at an indirect draw command, so neither filtering nor drawing
requires CPU readback.

<GPUOperationContract operation="gpu-visibility-workflow" />

## Concepts

A predicate answers one visibility question per source row; the workflow combines those answers
into one canonical mask and materializes the accepted identities. Stable compaction preserves
source order, and the GPU-resident count defines the valid prefix of the output. Renderers consume
that fixed contract without knowing whether rows were rejected by time, bounds, LOD, selection, or
a combination of them.

Use the workflow when several renderers or examples should share the same fixed visibility
plumbing. Time-window filtering in a timeline, frustum culling in a 3D view, LOD selection for map
tiles, and linked-selection filtering can all produce masks independently and receive the same
stable IDs plus indirect count. This keeps renderer-specific shaders focused on producing predicates
and consuming identities.

Use `GPUMask` and `GPUCompaction` directly when an application needs different boolean semantics,
custom outputs, or only one of those stages. The workflow intentionally does not accept arbitrary
WGSL callbacks: fixed predicate-mask contracts remain easier to compose, validate, and reuse.

```ts
import {GPUVisibilityWorkflow} from '@luma.gl/graph/gpu-scene';

const count = graph.importGPUData(
  'visible-object-count',
  drawCommands.getInstanceCountData(0)
);

graph.add(new GPUVisibilityWorkflow({
  id: 'visible-objects',
  predicates: [
    {kind: 'time-range', mask: timeRangeMask},
    {kind: 'bounds', mask: boundsMask},
    {kind: 'lod', mask: lodMask},
    {kind: 'selection', mask: selectionMask}
  ],
  outputMask: visibleMask,
  output: visibleIds,
  count
}));
```

The workflow owns mask intersection, identity generation, scan, stable scatter, and count
publication. Applications remain responsible for producing predicate masks. This fixed contract
lets a time filter, frustum test, LOD rule, or selection kernel share the same downstream workflow
without embedding renderer state or application WGSL in the API.

## Predicates

Each predicate has a semantic `kind` and a packed `uint32` mask. A zero rejects the corresponding
source row; any nonzero value accepts it. All predicates are intersected. The supported semantic
roles are:

- `'time-range'`
- `'bounds'`
- `'lod'`
- `'selection'`

A producer that fuses several tests into one mask can provide an array of kinds, such as
`{kind: ['time-range', 'bounds', 'lod'], mask}`. Kinds describe the fixed contract for diagnostics
and workflow composition; they do not inject shader callbacks.

When `outputMask` is provided, the workflow writes the canonical composed mask as `0` or `1`.
This allows hierarchy projection or another algorithm to consume the exact visibility decision.

## Stable identity and output

By default, the workflow generates consecutive source IDs beginning at zero. Set
`firstSourceIndex` when the input represents a slice of a larger stable identity space:

```ts
graph.add(new GPUVisibilityWorkflow({
  predicates: [{kind: 'selection', mask: groupMask}],
  output: groupVisibleIds,
  count: groupInstanceCount,
  firstSourceIndex: group.firstRow
}));
```

Alternatively, supply `sourceIds` to compact an explicit ID vector. `sourceIds` and
`firstSourceIndex` are mutually exclusive. Selected IDs preserve source order.

`count` is one packed `uint32` row. It may be ordinary storage or a borrowed
`DrawCommandBuffer` count field. Updating predicate data and encoding the compiled graph again
updates the output IDs and count without recompiling the graph.

## Chunked vectors

Predicates, source IDs, output masks, and outputs may each be atomic `GPUGraphDataView<'uint32'>`
values or `GPUGraphVectorView<'uint32'>` values. Source-aligned masks and IDs must have equal logical
length, while their atomic/vector boundaries may differ. Output only needs enough logical capacity
and may use an independent topology. The workflow aligns rows by logical position, preserves
caller-owned chunk boundaries, generates IDs in global order, and reports one vector-wide count; it
never concatenates or repacks buffers.

Output capacity must cover every source row. All views must belong to the target graph, and
generated IDs must fit in `uint32`.

## Current consumers

The hierarchical trace viewer combines time-range, viewport, LOD, and focused-selection masks,
then routes the workflow's stable IDs and counts into grouped indirect draws. The frustum-culling
example supplies a bounds mask and consumes the same output contract for indexed indirect
rendering. Neither consumer owns scan or compaction plumbing.

Application-defined WGSL predicate callbacks remain deferred until these fixed mask contracts
demonstrate which extension points are necessary.
