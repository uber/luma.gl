import {ShadersDocsTabs} from '@site/src/components/docs/shaders-docs-tabs';

# Shader Module Conventions

<ShadersDocsTabs active="shader-conventions" />

## Shader function names

Prefix public shader functions with the module name and an underscore, as in `pathDash_getCoverage`. Shader functions share a namespace in the assembled source. Interchangeable module variants can expose the same function when applications select exactly one variant per pipeline.

## Uniform Blocks

Shader modules are increasingly organized around a logical bind-group
convention:

| Group | Intended Use | Typical Examples |
| ----- | ------------ | ---------------- |
| `0` | Core engine-owned per-draw state | `project`, `pbrProjection`, `picking`, `skin`, transform or object data |
| `1` | Application-defined shared state | renderer feature blocks, app-specific environment or simulation state, terrain or dataset-level state |
| `2` | Lighting and other scene invariants reused across many materials and draws | `lighting`, `dirlight`, shared `ibl`, shadow maps and shadow parameters |
| `3` | Per-material surface state | `pbrMaterial`, `lambertMaterial`, `phongMaterial`, `gouraudMaterial`, material textures and samplers |

Projection-style blocks stay in group `0` when they mix camera data with
object-dependent matrices such as `modelMatrix` or `normalMatrix`. A pure
camera or view-projection block could reasonably live in group `1` or group
`2`.

For the current public guidance, see the
[Bind Groups and Bindings Guide](/docs/api-guide/gpu/gpu-bindings).

For shader module descriptor fields, see
[`ShaderModule`](/docs/api-reference/shaders/shader-module).
