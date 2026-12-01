# GPU value arena materialization

## At a glance

| Question                 | Answer                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| **Problem**              | Materialize the packed scalar arena only after graph contributors finish declaring values. |
| **Reads / writes**       | Finalization sizes and creates storage; later nodes access their declared slots.           |
| **Ownership**            | The compiled graph owns the materialized transient arena buffer.                           |
| **Output contract**      | One exactly sized allocation with stable preassigned slot offsets.                         |
| **Expected work**        | A graph-compilation bookkeeping step with no standalone GPU dispatch.                      |
| **Chunks**               | Not applicable to scalar arena materialization.                                            |
| **Conditions / budgets** | Occurs once per compiled topology before encoding or submission.                           |
| **Neighborhood**         | scalar declarations → arena finalization → compiled graph bindings.                        |

**Cost**Linear bookkeeping in the number of scalar declarations.

**Common mistake**Do not finalize the arena before all contributors have declared their scalar state.

## Overview[​](#overview "Direct link to Overview")

Small GPU-produced values such as solver coefficients, counters, predicates and indirect-control state share one graph-owned `GPUValueArena` storage buffer.

Algorithms allocate logical values and declare the arena buffer as a normal graph resource. They do **not** allocate, seal, resize or otherwise materialize GPU storage themselves.

```
algorithm contributors

        │

        ├── alpha : f32 @ 0

        ├── beta  : f32 @ 4

        ├── active: u32 @ 8

        │

        ▼

GPUValueArena logical buffer handle

        │

        ▼

GPUCommandGraph compilation

        │

        ▼

physical transient allocation
```

This follows the command graph's existing resource model: `GPUGraphBufferHandle` is logical during graph construction; the compiled graph owns physical transient allocations.

## Why there is no `seal()`[​](#why-there-is-no-seal "Direct link to why-there-is-no-seal")

Earlier prototypes used an explicit `arena.seal()` call. That created an undesirable ordering constraint: the first algorithm to consume a scalar effectively decided when scalar declarations had to stop.

That is backwards. Contributors should describe work; graph compilation should own physical resources.

The arena therefore exposes one stable logical buffer from construction onward. Scalar-producing and scalar-consuming nodes can reference it immediately.

## Stable offsets[​](#stable-offsets "Direct link to Stable offsets")

Arena slots remain monotonically allocated and stable for the graph lifetime:

```
alpha       @ 0

beta        @ 4

residual²   @ 8

active      @ 12

iteration   @ 16
```

Stable offsets keep generated WGSL, traces and debugging easy to inspect. Small-value slot recycling is intentionally not performed.

## Capacity[​](#capacity "Direct link to Capacity")

The initial arena reserves 16 KiB, enough for 4096 32-bit values. This is deliberately small in GPU-memory terms while avoiding mutable buffer descriptors during graph construction.

Allocation throws when the shared capacity is exhausted. `GPUValueArena` also accepts an explicit capacity in its constructor; callers using the shared `getGPUValueArena(graph)` should coordinate allocations within its default capacity.

## Binding pressure[​](#binding-pressure "Direct link to Binding pressure")

The principal optimization is binding count, not memory size:

```
100 logical scalars

        ↓

one arena buffer

        ↓

one storage binding per shader that accesses graph values
```

This is particularly important for WebGPU workloads that already consume several storage bindings for vectors, sparse matrix structures and scratch resources.

## Relationship to compilation[​](#relationship-to-compilation "Direct link to Relationship to compilation")

The value arena deliberately uses ordinary graph transient-resource machinery. There is no separate arena allocator in the compiler:

```
logical arena handle

       │

       ├── hazard tracking

       ├── dependency ordering

       └── transient allocation

                │

                ▼

        existing graph compiler
```

This keeps the scalar-state architecture aligned with the rest of the command graph rather than creating a special resource lifecycle.
