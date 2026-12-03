---
sidebar_label: Expressions and filtering
slug: /api-reference/experimental/gpu-dataframe-expressions
title: GPU Dataframe expressions and filtering
description: Plan filters and nullable derived columns, then compile reusable GPU-resident results.
---

import {ExperimentalDocsTabs} from '@site/src/components/docs/experimental-docs-tabs';

# GPU Dataframe expressions and filtering

<ExperimentalDocsTabs active="gpu-dataframe-expressions" />

## Plan expressions and filters without GPU work

Constructing a dataframe, selecting columns, and creating query plans never allocates GPU outputs,
encodes commands, or submits work. Expressions are immutable typed trees; column names and scalar
parameters never become unchecked WGSL identifiers or source strings.

```ts
const query = dataframe
  .filter(
    and(
      column('fare').greaterThan(parameter('minimumFare', 10)),
      column('customerId').isValid()
    )
  )
  .select(['fare', 'customerId']);
```

Scalar expressions provide arithmetic, comparisons, `isValid()`, and `isNull()`. Compose predicates
with `and`, `or`, and `not`; use `literal(value)` for fixed numeric or boolean values and
`parameter(name, initialValue)` for values updated when encoding an already-compiled graph.

Nullable expressions follow SQL-style three-valued logic:

| Expression | Result |
| --- | --- |
| `false AND null` | `false` |
| `true AND null` | `null` |
| `true OR null` | `true` |
| `false OR null` | `null` |
| `NOT null` | `null` |
| `isValid(null)` / `isNull(null)` | `false` / `true` |

A filter accepts only a valid `true` predicate. A nonempty nullable source field without an
explicit validity sidecar is rejected instead of silently treating its rows as valid.

## Add nullable derived columns

`withColumn` appends a new logical column, preserves existing query immutability, and propagates
the expression's null validity into a separate GPU-backed sidecar when needed:

```ts
const adjusted = dataframe
  .withColumn('adjustedFare', column('fare').multiply(literal(1.2)), {
    format: 'float32'
  })
  .withColumn('serviceCharge', column('adjustedFare').subtract(column('fare')))
  .filter(column('serviceCharge').greaterThan(literal(1)))
  .select(['customerId', 'adjustedFare', 'serviceCharge']);
```

Later derived expressions may reference earlier derived columns; hidden dependencies remain
available even when the final projection excludes them. Formats are inferred from compatible
source operands, and an explicit format must match the inferred scalar format. Replacing an
existing column, implicit casts, arbitrary string values, and mixed scalar arithmetic are not
supported.

## Compile, encode, and retain GPU-resident results

Each query compiles into one caller-provided command graph. Encoding updates named parameters
without recompiling and records work into an application-owned command encoder:

```ts
const graph = new GPUCommandGraph<GPUDataFrameQueryParameters>(device);
const compiledGraph = query.compile(graph);

const commandEncoder = device.createCommandEncoder({id: 'gpu-dataframe-interaction'});
compiledGraph.encode(commandEncoder, {minimumFare: 25});
device.submit(commandEncoder.finish());

compiledGraph.table;
compiledGraph.validity;
compiledGraph.dictionaries;
compiledGraph.selectionMask;
compiledGraph.rowIndices;
compiledGraph.selectedCounts;
```

`selectionMask` is source-aligned, `rowIndices` contains stable selected source identifiers, and
`selectedCounts` contains one GPU count per original batch. Derived values, reductions, category
groups, histograms, and joined row identifiers are also exposed as GPU-backed tables or vectors.
No GPU Dataframe method submits the command encoder or performs implicit CPU readback.

When consecutive batches have every predicate input, including validity, packed back to back in
one shared buffer (for example, per-batch views sliced from one allocation), the filter evaluates
each such run with a constant number of dispatches instead of a chain of passes per batch. Runs
are split so that each input binding, output allocation, and batch lookup table fits the device's
`maxStorageBufferBindingSize` and `maxBufferSize`. Batches in independent buffers, including the
one-buffer-per-batch uploads from `makeGPUAnalyticsTableFromArrowTable()`, keep the per-batch
path.

The outputs keep one chunk per source batch. The chunks of a fused run are consecutive views of
one buffer, owned by the run's first chunk, so consumers must honor each chunk's `byteOffset`.
These offsets are exact but generally not multiples of `minStorageBufferOffsetAlignment`, so
bind fused chunks as storage through command-graph views, which add the offset inside an aligned
binding. Vertex attributes bound through `GPUTableShaderBindings` already apply each chunk's
`byteOffset`. Trailing empty batches of a run keep independently allocated chunks.

Compile each independent plan into a new `GPUCommandGraph`; a graph becomes immutable once
compiled. Re-encode the same compiled query with new parameters for repeated interactions.

## Related pages

- [GPU Dataframe overview](/docs/api-reference/experimental/gpu-dataframe)
- [GPU Dataframe operations index](/docs/api-reference/experimental/gpu-dataframe-operations)
- [GPU tables](/docs/api-reference/experimental/gpu-tables)

### Conditional scalar values

Use `caseWhen` from `@luma.gl/graph/gpu-dataframe` to derive a numeric value
from a Boolean condition. A null condition selects the fallback. The selected
branch supplies both the result and its validity.

```ts
const fare = column('fare');
const fareBucket = caseWhen(fare.greaterThan(literal(10)), literal(1), literal(0));
const query = frame.withColumn('fareBucket', fareBucket);
```

### Scalar numeric functions

Use `scalarFunction('round', column('fare'))` to derive a numeric value or
compose a filter. The supported names are `abs`, `floor`, `ceiling`, `round`,
and `trunc`. Functions preserve the input format and nulls. `round` rounds
halfway values away from zero. `abs` supports Float32 and Uint32. The rounding
functions also accept Int32 and return integer inputs unchanged.

### Null handling

`coalesce(value, fallback)` returns the first valid numeric value.
`nullIf(value, sentinel)` returns null when both values are valid and equal.
A null sentinel leaves the input value and validity intact. Both operations
require matching scalar column formats.

### Scalar casts

Use `cast(column('fare'), 'sint32')` to convert between `float32`, `sint32`,
and `uint32`. When declaring a derived column, pass its target format to
`withColumn` to keep the TypeScript schema precise. Casts preserve nulls and
saturate finite values outside the destination integer range. Float inputs
truncate toward zero for integer destinations, with non-finite values becoming null.

`scalarFunction` also accepts `sqrt`, `ln`, `log10`, `asin`, and `acos` for
Float32 input. Invalid domains, non-finite input, and null input yield null.
Inverse trigonometric results are in radians.
