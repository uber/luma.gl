# GPU DataFrame roadmap

GPU DataFrame plans analytical queries over GPU-resident columnar data. SQL parsing and
portable expression syntax come from [math.gl SQL](https://github.com/visgl/math.gl/blob/master/docs/modules/sql/README.md).
luma.gl binds schemas, selects supported GPU operations, and executes command graphs.
Arrow adapters handle upload and readback at the application boundary.

| Milestone | Deliverable |
| --- | --- |
| Share expression lowering | Route SQL and portable ASTs through the same operator mapping. Preserve qualified identifiers and runtime SQL parameters. Support bounded membership predicates with SQL null semantics. |
| Cover packed vectors | Wire the existing portable vector syntax and layout metadata into execution. Verify Arrow round trips and direct vertex consumption with packed strides. |
| Verify semantics | Compare identical queries against math.gl Arrow and WebGPU for null propagation, named parameters, casts, and stable pagination. Verify TRY recovery for cast overflow and document error handling at the GPU boundary. |
| Extend expressions | Support searched CASE for scalar numeric output. Support absolute value, integer rounding, scalar null handling, and explicit 32-bit scalar casts. Support square root, logarithms, and inverse trigonometric functions with null results for invalid domains. |
| Paginate ordered results | Apply SQL OFFSET and LIMIT to a global GPU sort. Keep the dense permutation and per-batch selections consistent. |
| Extend relational queries | Support multi-column sorting and grouping, then widen join key and cardinality support. Check results across batches and preserve the GPU residency contract. |

## Relational and parity tranches

| Tranche | Landed or implemented | Remaining |
| --- | --- | --- |
| General GPU SQL joins | Native bounded join pairs support repeated right keys and up to four packed keys ([#4073](https://github.com/visgl/luma.gl/pull/4073)). GPU SQL binds composite ON clauses, gathers referenced payloads, and executes downstream aggregation over published rows. Segmented sorted hash indexes probe exact tuples across storage bindings, and split-word counts track total cardinality above uint32. | Budget aggregate index scratch and avoid probing unrelated segments on large, skewed inputs. |
| Compound queries and nested inputs | Ordered and paginated UNION ALL ([#4076](https://github.com/visgl/luma.gl/pull/4076)), native expansion ([#4078](https://github.com/visgl/luma.gl/pull/4078)), and bounded CROSS and LEFT UNNEST with ordinality, lexical UTF-8 and narrow numeric children, two bounded sibling expansions, and a downstream repeated-key or composite join. | Extend to wider and nested child types, dependent lateral inputs, and longer join chains. |
| Shared SQL semantics | Use the math.gl relational parser for SELECT and UNION ALL. Verify checked casts, exact mixed integer/float joins, and shared UTF-8 codebooks for predicates, grouping, ordering, joins, and UNION ALL against math.gl Arrow SQL. | Extend the supported SQL type surface beyond packed numeric operands and explicitly encoded UTF-8 keys. |
| Memory-bounded execution | Arrow external sort spills bounded GPU permutations and merges them on the host. Partitioned repeated-key joins publish bounded pairs with shared memory or OPFS spilling. Row-returning GPU SQL plans can use external join and sort with shared expression lowering and global pagination. Replayable Arrow batch sources write payloads to external partitions and sort pages, with bounded merge fan-in. The benchmark reports tracked GPU buffers and throughput across fixed-row batch layouts. | Extend external SQL planning to aggregation and compound queries. Measure host memory, spill I/O, and throughput across wide and skewed streams. |

See the [GPU SQL reference](../../docs/api-reference/experimental/gpu-sql.md) for the
supported query surface and the [GPU Core roadmap](gpugraph-roadmap.md) for execution infrastructure.
