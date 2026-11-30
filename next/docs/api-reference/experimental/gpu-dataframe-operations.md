# GPU Dataframe operations reference

[Overview](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe.md)[Operations](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-operations.md)[Expressions](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-expressions.md)[Aggregation](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-aggregation.md)[Sorting](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-sorting.md)[Indexes & Joins](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-indexes-joins.md)[SQL](https://luma.gl/next/docs/api-reference/experimental/gpu-sql.md)

## Overview[​](#overview "Direct link to Overview")

`@luma.gl/graph/gpu-dataframe` provides immutable, visualization-oriented dataframe operations on existing WebGPU-resident tables. Filters, derived columns, reductions, histograms, categorical grouping, stable per-batch sorting, and bounded hash joins compile into reusable `GPUCommandGraph` work. Source record batches, null masks, stable row identifiers, and results stay on the GPU until an application explicitly chooses to read them.

GPU Dataframe is inspired by the GPU-resident dataframe ideas pioneered by [NVIDIA RAPIDS cuDF](https://github.com/rapidsai/cudf). It is an independent browser-native WebGPU implementation, not a CUDA port, a compatible cuDF API, a SQL engine, or a claim of feature parity.

## Attribution and licensing[​](#attribution-and-licensing "Direct link to Attribution and licensing")

We gratefully acknowledge NVIDIA and the RAPIDS contributors for pioneering GPU-resident dataframe analytics. [NVIDIA RAPIDS cuDF](https://github.com/rapidsai/cudf) is distributed under the [Apache License 2.0](https://github.com/rapidsai/cudf/blob/main/LICENSE).

GPU Dataframe is an independently written, [MIT-licensed](https://github.com/visgl/luma.gl/blob/master/LICENSE) vis.gl implementation for browser-native WebGPU; it does not copy or translate cuDF source code, including CUDA or Python implementations. It does not claim cuDF API compatibility or feature parity, and is neither affiliated with nor endorsed by NVIDIA.

## Try the interactive example[​](#try-the-interactive-example "Direct link to Try the interactive example")

The [GPU Data Analysis example](https://luma.gl/next/examples/experimental/gpu-data-analysis) uploads real Apache Arrow tables and compares GPU filtering, dense grouping, stable sorting, and unique-right joins against CPU references. Its GPU Dataframe benchmark is opt-in and separately reports upload, graph compilation, index construction, fenced GPU execution, explicit validation readback, and CPU execution.

## Supported data and package boundaries[​](#supported-data-and-package-boundaries "Direct link to Supported data and package boundaries")

| Capability         | Supported behavior                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| GPU scalar storage | Packed `float32`, `sint32`, and `uint32` columns; Arrow `Int32` maps to `sint32`.                                                   |
| Categories         | Explicit adapter-owned UTF-8 dictionary labels with GPU-resident 32-bit indices. Dense grouping and joins require `uint32` indices. |
| Nullable values    | Separate source-row-aligned `GPUVector<'uint32'>` validity masks. Nullable columns with unknown validity cannot be evaluated.       |
| Source topology    | Every original `GPURecordBatch`, including empty batches, remains independently identifiable.                                       |
| Row identity       | Stable original source-row identifiers, including caller-provided batch offsets.                                                    |
| Execution          | One browser WebGPU device and caller-owned command encoding, submission, and optional readback.                                     |

Import the dataframe facade only from its optional subpath. Arrow-specific upload helpers belong to `@luma.gl/graph/arrow`; generic GPU storage remains in `@luma.gl/graph/gpu-data`, while record batches and tables come from `@luma.gl/graph/gpu-tables`. Neither GPU package requires Apache Arrow as a runtime dependency.

```
import {makeGPUAnalyticsTableFromArrowTable} from '@luma.gl/graph/arrow';

import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';

import {

  GPUDataFrame,

  and,

  column,

  literal,

  parameter,

  type GPUDataFrameQueryParameters

} from '@luma.gl/graph/gpu-dataframe';
```

The root `@luma.gl/graph` entry point does not export `GPUDataFrame`; applications that do not import `/gpu-dataframe` do not take on the dataframe facade.

## Upload Arrow data or borrow an existing table[​](#upload-arrow-data-or-borrow-an-existing-table "Direct link to Upload Arrow data or borrow an existing table")

`makeGPUAnalyticsTableFromArrowTable` uploads numeric values and dictionary indices into the existing `GPUData`, `GPUVector`, `GPURecordBatch`, and `GPUTable` storage model. It does not require a renderer `ShaderLayout` and preserves sliced Arrow offsets, record-batch boundaries, null counts, and ordered dictionary metadata.

```
import * as arrow from 'apache-arrow';



const arrowTable = arrow.tableFromArrays({

  fare: new Float32Array([12, 24, 36]),

  customerId: new Uint32Array([3, 7, 9])

});



const uploaded = makeGPUAnalyticsTableFromArrowTable(device, arrowTable, {

  columns: ['fare', 'customerId']

});



const dataframe = new GPUDataFrame({...uploaded, ownership: 'owned'});



dataframe.schema;

dataframe.columnNames;

dataframe.numRows;

dataframe.batches;

dataframe.sourceInfo;

dataframe.column('fare');

dataframe.validity.fare;

dataframe.dictionaries;

uploaded.nullCounts;
```

Each selected nullable Arrow field receives its own batch-aligned `uint32` validity vector, where `0` means null and `1` means valid. The helper accounts for sliced bitmap offsets; dictionary labels remain explicit CPU metadata rather than pretending arbitrary strings are GPU-native scalars.

By default each source record batch becomes one GPU record batch, and dataframe queries compile and dispatch per batch. Streamed Arrow producers often emit many small batches (DuckDB-Wasm emits 2048 rows per batch, so a 4M-row result arrives as \~1954 batches). Pass `packBatches` to upload adjacent source batches into shared per-column buffers instead:

```
// One GPU record batch: every source chunk is written at its row offset in one buffer per column.

const packed = makeGPUAnalyticsTableFromArrowTable(device, arrowTable, {packBatches: true});



// Group adjacent source batches toward a minimum of 1,048,576 rows per group.

const grouped = makeGPUAnalyticsTableFromArrowTable(device, arrowTable, {

  packBatches: {minBatchSize: 1 << 20}

});
```

`minBatchSize` is a lower target, not an upper limit. Groups can overshoot it, the final group can be smaller, and individual source batches are never split. For example, source batches of 7 and 7 rows with `minBatchSize: 8` produce one 14-row batch. A packed group whose column bytes (rows times the row size of the column format, such as 12 bytes for `float32x3`) exceed `device.limits.maxStorageBufferBindingSize` throws before any GPU buffer is allocated. Use a smaller `minBatchSize` in that case; `minBatchSize` alone does not cap the group size.

Packing at upload writes each Arrow chunk directly into its final buffer, with no JavaScript concatenation, GPU copy pass, or transient second allocation. Validity sidecars follow the packed batches, so nullable columns remain usable with `GPUDataFrame`. Fixed-size-list columns pack the same way. An output batch that spans multiple source batches has `sourceInfo: null`, which marks it as having no single source batch. Dataframe queries retain global row indices; `resolveArrowPickInfo()` returns `null` for `batchIndex` and `batchRowIndex` in such a batch, and keeps the raw picking batch index for batches without any `sourceInfo`. Single-source batches retain their `sourceInfo`, and `nullCounts` stay in source record-batch order. `GPUTable.packBatches()` remains available for tables that are already on the GPU, but it does not repack separate validity sidecars.

Applications with an existing generic GPU table can provide their own masks and dictionaries:

```
const borrowed = new GPUDataFrame({

  table: sourceTable,

  validity: {fare: fareValidity},

  dictionaries: {category: {values: ['Local', 'Express'], ordered: false}},

  ownership: 'borrowed'

});



const fares = borrowed.select(['fare']);
```

Projection creates independently borrowed views without calling the destructive `GPUTable.select()` operation. Source batches, backing buffers, and sibling projections remain intact.

## Operation families[​](#operation-families "Direct link to Operation families")

| Family                                                                                                              | Use it for                                                            |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [Expressions and filtering](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-expressions.md) | Immutable predicates, nullable derived columns, and retained results. |
| [Grouping and aggregation](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-aggregation.md)  | Dense categorical groups, reductions, and histograms.                 |
| [Sorting and top-K](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-sorting.md)             | Stable per-batch ordering, global ordering, and bounded selection.    |
| [Indexes and joins](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe-indexes-joins.md)       | Unique-key lookup and sharing outputs with rendering or filters.      |

## Measure GPU work without hiding synchronization[​](#measure-gpu-work-without-hiding-synchronization "Direct link to Measure GPU work without hiding synchronization")

The opt-in [GPU Data Analysis benchmark](https://luma.gl/next/examples/experimental/gpu-data-analysis) reports separate durations for:

1. Uploading Arrow columns, explicit validity masks, and dictionaries.
2. Compiling caller-owned GPU Dataframe command graphs.
3. Building a standalone right-side hash index equivalent to the join's index.
4. Encoding and executing GPU filtering, grouping, sorting, and joining.
5. Explicitly reading only the outputs required for validation.
6. Computing the corresponding CPU reference results.

Choose a source size between **1,024 and 1,048,576 rows** and one, three, or five measured samples. Fixtures use packed typed arrays and genuine sliced nullable Arrow dictionary batches rather than allocating one JavaScript object per row. Every workload performs an excluded warmup before the measured samples; the reported filter, grouping, stable top-K, and join comparisons use median CPU and completion-fenced GPU durations, observed GPU rows per second, and measured speedup.

The example records an overall GPU crossover only when a size actually measured on the current device has lower aggregate execution time than the equivalent CPU workloads. Upload, compilation, explicit validation readback, and the separately measured index are intentionally not hidden inside that execution-only comparison. Browser devices, available memory, and adapter limits still determine which selected sizes can complete.

GPU durations wait for `device.createFence().signaled` rather than measuring command submission alone. The separately reported index-build phase is an equivalent standalone measurement; the complete join execution still includes construction of its own index. Timings must not be added or subtracted as if those duplicated builds were one disjoint operation.

Validation compares GPU results with CPU references for filtering, grouped aggregation, stable sorting, and unique-right joins. This benchmark's bounded result readback is explicit and optional; ordinary GPU Dataframe query execution never reads source rows or results back implicitly.

## Contribute a query to an enclosing graph[​](#contribute-a-query-to-an-enclosing-graph "Direct link to Contribute a query to an enclosing graph")

Use `graph.add(query, {id})` when another GPU operation needs the query's results in the same command graph. Give each contribution a unique ID. The result exposes the selected columns and their validity sidecars, the selection mask, compacted row IDs, and one selected count per batch. Column views retain source row order and batch boundaries. Use the selection mask to distinguish filtered rows from selected rows, and use the column validity mask to distinguish nulls.

```
using graph = new GPUCommandGraph<GPUDataFrameQueryParameters>(device);

const query = frame.filter(column('fare').isValid()).select(['fare']);

graph.add(query, {id: 'valid-fares'});

const result = graph.getContribution<GPUDataFrameQueryContribution>('valid-fares');

const fare = result.getColumn('fare');

addFareConsumer(graph, fare.values, result.selectionMask, fare.validity);



using compiledGraph = graph.compile();

compiledGraph.encode(commandEncoder, {parameters: {}});

device.submit(commandEncoder.finish());
```

Here `addFareConsumer` is application code that adds downstream work to the same graph. `getColumn()` preserves the physical format from the result schema, so a typed `float32` column can pass straight to a GPU reduction. The [GPU Data Analysis example](https://luma.gl/next/examples/experimental/gpu-data-analysis) uses the selection mask for grouped counts and means and gathers a short preview from the selected row IDs. Use `result.query(source => ...)` to filter or project that result in the same graph. The second query receives the projected schema and intersects its filter with the first query's GPU selection. The columns remain aligned to their original batches and the active counts stay on the GPU.

```
graph.add(

  result.query(source => source.filter(column('fare').greaterThan(literal(20)))),

  {id: 'high-fares'}

);
```

The callback builds a row query from the supplied source. Contribute it before compiling the original graph. When handling results from different query shapes, check `result.supportsQueryChaining` before building the next query. Ordered results expose `ordering.rowIndices` and `ordering.selectedCounts`; a GPU consumer can use those views directly to visit rows in order. Materialize that order if another DataFrame query needs it.

The builder owns the contribution until compilation transfers ownership to the compiled graph. Scope exit releases the contribution through whichever graph owns it. Use `query.compile(graph)` to own and execute the query as a standalone unit.

### Contribute grouped results[​](#contribute-grouped-results "Direct link to Contribute grouped results")

Reuse `graph.add(query, {id})` for a dense grouped DataFrame query.

```
import type {GPUDataFrameGroupedAggregationContribution} from '@luma.gl/graph/gpu-dataframe';



const query = trips.groupBy('category').aggregate({totalFare: {sum: 'fare'}});

graph.add(query, {id: 'fare-by-category'});

const groups = graph.getContribution<

  GPUDataFrameGroupedAggregationContribution<{category: 'uint32'; totalFare: 'float32'}>

>('fare-by-category');

const {values, validity} = groups.getColumn('totalFare');

// Declare both views as reads in a downstream command before compiling.
```

Dense grouping keeps a row for every category. A nullable metric's validity identifies groups where it received a value. Grouped SQL queries can also expose GPU-selected group rows and ordering. The enclosing graph owns the grouped buffers through compilation and execution.

### Contribute a bounded join[​](#contribute-a-bounded-join "Direct link to Contribute a bounded join")

```
import type {GPUDataFrameJoinContribution} from '@luma.gl/graph/gpu-dataframe';



const join = trips.leftJoin(accounts, {leftOn: 'accountId', rightOn: 'id'});

graph.add(join, {id: 'enriched', rightColumns: {accountScore: 'score'}});

const results = graph.getContribution<GPUDataFrameJoinContribution>('enriched');

const score = results.getColumn('accountScore');

// Use the left-row selection, the right-value validity, and the GPU diagnostics in the consumer.

addAccountConsumer(graph, score.values, score.validity, results.selectionMask, results.contractViolation);
```

The graph retains both sources until it is destroyed. Right projections stay aligned to the original left batches. Compacted right row identifiers line up with the published left row identifiers. Consume the required counts and overflow flags when output capacity is bounded.

## Ownership, fallback, and intentional limits[​](#ownership-fallback-and-intentional-limits "Direct link to Ownership, fallback, and intentional limits")

`ownership: 'borrowed'` is the default: destroying a dataframe or its projections does not destroy the caller's original table or validity vectors. With `ownership: 'owned'`, the original table and provided validity sidecars are released only after every borrowed projection and compiled query has released its shared source lease:

```
const owner = new GPUDataFrame({...uploaded, ownership: 'owned'});

const retained = owner.filter(column('fare').isValid()).compile(

  new GPUCommandGraph<GPUDataFrameQueryParameters>(device)

);



owner.destroy();

retained.destroy();
```

Always call `destroy()` on compiled queries and owned frames when they are no longer needed; calls are idempotent. Applications without an available WebGPU adapter must offer their own CPU path or display an unsupported-device state. GPU Dataframe does not transparently switch execution backends.

Native GPU `float64` and `int64`, arbitrary GPU strings, distributed or multi-GPU execution, full SQL semantics, and complete cuDF compatibility are outside the supported scope. See [GPU Primitives and Command Graphs](https://luma.gl/next/docs/api-reference/experimental/gpu-core.md) for the underlying WebGPU execution infrastructure.

## Related pages[​](#related-pages "Direct link to Related pages")

* [GPU Dataframe overview](https://luma.gl/next/docs/api-reference/experimental/gpu-dataframe.md)
* [GPU tables](https://luma.gl/next/docs/api-reference/experimental/gpu-tables.md)
* [GPU data analysis example](https://luma.gl/next/examples/experimental/gpu-data-analysis)

## Vector expressions[​](#vector-expressions "Direct link to Vector expressions")

DataFrame expressions use packed rows for compute and rendering. The compiler accesses those rows through scalar storage arrays so Arrow FixedSizeList and vertex consumers can use the same bytes. See [GPUVectorFormat and WGSL storage](https://luma.gl/next/docs/api-reference/graph/gpu-vector-format.md#wgsl-storage-layout) for the shared layout rules.

`vector('float32x3', [column('x'), column('y'), column('z')])` creates immutable syntax. `cast(expression, format)` requests an explicit numeric conversion. `makeGPUExpressionFromPortableAST(parseSQLExpression('ARRAY[x,y,z]::REAL[3]'))` bridges math.gl's portable AST. Supported nodes are numeric/boolean/null literals, columns, arithmetic, comparisons, boolean operators, unary negation/not, `array_float32` of width 2–4, and `cast` to float32/int32. Other nodes fail closed. The bridge does not parse SQL itself or execute arbitrary callbacks. Pass `makeGPUPredicateFromPortableAST(parseSQLExpression('x > 0'))` to `frame.filter()` to require a boolean result.

Vector execution uses the packed layout described below. Unsupported scope includes float64, normalized/packed integer formats, arbitrary lists, CASE/functions, implicit scalar broadcasting, vector ordering and SQL unsigned array syntax.

### Executing packed vector expressions[​](#executing-packed-vector-expressions "Direct link to Executing packed vector expressions")

```
const position = vector('float32x3', [column('x'), column('y'), column('z')]);

const query = frame.withColumn('position', position, {format: 'float32x3'});

const compiledGraph = query.compile(graph);
```

Use `vectorColumn('position')` to reference an existing packed vector column in arithmetic expressions. The planner reads its component type and width from the schema.

Supply the explicit output `format` when adding vector or portable AST expressions. This preserves precise output schema typing; existing scalar `withColumn` calls retain their inferred formats. Vector arithmetic requires matching component type and width; equality uses all components, inequality uses any differing component. Ordering, implicit broadcasting, and vector reductions are not implemented.

The compiler emits scalar-array read accessors and component writes. Output buffers have STORAGE, VERTEX and COPY usage with 8/12/16-byte packed strides. Source chunks must be packed and four-byte aligned; padded native WGSL arrays and interleaved sources are rejected, never implicitly repacked. Source batch boundaries, including empty batches, survive execution.

Vector construction converts scalar components explicitly to the requested type. Numeric casts preserve width, truncate floats toward zero, saturate out-of-range finite integers, and round integer-to-float conversion to f32 precision. Signed to unsigned clamps negative values to zero; unsigned to signed clamps at INT32\_MAX. These are the shared graph GPU cast rules, not an assertion of full SQL CPU cast conformance. Float NaN/Infinity converted to integers makes the row invalid.

Any null component makes the entire constructed vector null. Arithmetic combines row validity with AND; casts preserve it, and a nullable result has one uint32 validity word per row. Invalid rows' component bytes are unspecified. Use validity when rendering or reading results. Component-level nullable vectors are unsupported.

### Arrow and rendering[​](#arrow-and-rendering "Direct link to Arrow and rendering")

The analytics Arrow adapter accepts FixedSizeList columns of width 2–4 with Float32, Int32 or Uint32 children. It uploads the original packed values once and preserves the record batches. A null parent or child produces a null GPU row. Explicit analytics readback emits a FixedSizeList with a parent validity bitmap.

Bind a compiled query's packed vector directly with `model.setAttributeVectors({position: compiled.table.gpuVectors.position})`. For a `vec3<f32>` vertex input the same buffer uses a 12-byte stride in the compute and render passes. Handle null rows through the query's validity or selection outputs when preparing the draw.

Run the opt-in benchmark with `yarn test-browser-benchmarks modules/graph/test/gpu-dataframe/gpu-vector-expression-benchmark.spec.ts`. It reports the median encode, submit, and one-row readback fence time at 100,000 and 1,000,000 rows, plus the packed and native-array value sizes. It excludes upload and compilation and does not time a padded GPU kernel.
