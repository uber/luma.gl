# GPUInputSchema

[GPUSchema](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-schema.md)[GPUInputSchema](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-input-schema.md)[Shader bindings](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-table-shader-bindings.md)[Buffer planner](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-table-buffer-planner.md)

From v9.4Experimental API

`GPUInputSchema` is the runtime contract a model or renderer uses to declare the prepared varying [`GPUVector`](https://luma.gl/next/docs/api-reference/graph/gpu-vector.md) and constant [`GPUConstant`](https://luma.gl/next/docs/api-reference/graph/gpu-constant.md) inputs it accepts. Models expose the contract as a static `gpuInputSchema` property so renderers, adapters, validation helpers, and application code can inspect the same declaration.

It is distinct from [`GPUSchema`](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-schema.md):

| Type             | Describes                                                                   | Used by                                                      |
| ---------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `GPUSchema`      | Concrete columns that already exist in a `GPUTable` or `GPURecordBatch`.    | Table storage, batching, packing, and layout synthesis.      |
| `GPUInputSchema` | Required and optional logical columns that a model or renderer can consume. | Model props, runtime validation, and source-to-GPU adapters. |

## Types[​](#types "Direct link to Types")

```
import type {GPUConstant, GPUVector, GPUVectorFormat} from '@luma.gl/graph/gpu-data';



export type GPUInputKind = 'positions' | 'colors' | 'scalars' | 'matrices' | 'text' | 'time';



export type GPUInputDeclaration<

  ColumnName extends string = string,

  Format extends GPUVectorFormat = GPUVectorFormat

> = {

  columnName: ColumnName;

  storageBindingName?: string;

  kind: GPUInputKind;

  required: boolean;

  formats: readonly Format[];

  internal?: boolean;

} & (

  | {attributeName?: string; attributeNames?: never}

  | {attributeName?: never; attributeNames: readonly [string, string, ...string[]]}

);



export type GPUInputSchema = readonly GPUInputDeclaration[];



export type GPUInputVectors = Record<string, GPUVector | undefined>;

export type GPUInputColumns = Record<string, GPUVector | GPUConstant | undefined>;
```

Each declaration selects one prepared table column:

* `columnName` is the model prop and vector name, such as `paths`, `colors`, or `timestamps`.
* `attributeName` optionally names the single shader attribute supplied by an ordinary column.
* `attributeNames` names two or more shader attributes supplied by views of one composite column. It is mutually exclusive with `attributeName`; the array must contain at least two unique names. In unchecked JavaScript input that supplies both fields, `attributeNames` takes precedence.
* `storageBindingName` optionally names the shader storage binding supplied by that column.
* `kind` is a semantic role for adapters and diagnostics. It is not a shader type.
* `required` controls whether validation rejects a missing input. Required inputs must be varying vectors; optional fixed-width inputs may be constants.
* `formats` lists accepted canonical `GPUVector.format` memory layouts.
* `internal: true` marks an input generated during conversion or model preparation. When omitted, source mapping may resolve the input directly.

`formats` may contain alternatives when one model accepts more than one memory layout. For example, a path model can accept 2D, 3D, or 4D vertex-list coordinates without weakening the runtime contract to an arbitrary `GPUVectorFormat`.

One logical column can supply several attributes when its `BufferLayout` contains corresponding named views. This is useful for matrices, which vertex fetch exposes as one vector attribute per matrix column while a WebGPU shader may read the same physical bytes through one storage binding:

```
const matrixInputs = [

  {

    columnName: 'instanceModelMatrix',

    attributeNames: [

      'instanceModelMatrixCol0',

      'instanceModelMatrixCol1',

      'instanceModelMatrixCol2',

      'instanceModelMatrixCol3'

    ],

    storageBindingName: 'instanceModelMatrix',

    kind: 'matrices',

    required: true,

    formats: ['float32x4']

  }

] as const satisfies GPUInputSchema;
```

`GPUTableShaderBindings` selects only the names present in the active `ShaderLayout`. It therefore binds the matrix buffer once for four WebGL vertex attributes, or once as a WebGPU storage buffer, without repacking it.

## Declaring Model Inputs[​](#declaring-model-inputs "Direct link to Declaring Model Inputs")

Use `as const satisfies GPUInputSchema` so literal column names and formats remain available to TypeScript while the declaration is checked against the public schema type:

```
import type {GPUInputSchema} from '@luma.gl/graph/gpu-data';



export const PATH_GPU_INPUT_SCHEMA = [

  {

    columnName: 'paths',

    kind: 'positions',

    required: true,

    formats: [

      'vertex-list<float32x2>',

      'vertex-list<float32x3>',

      'vertex-list<float32x4>'

    ]

  },

  {

    columnName: 'colors',

    attributeName: 'colors',

    kind: 'colors',

    required: false,

    formats: ['unorm8x4', 'vertex-list<unorm8x4>']

  },

  {

    columnName: 'viewOrigins',

    kind: 'positions',

    required: false,

    formats: ['float32x4'],

    internal: true

  }

] as const satisfies GPUInputSchema;



export class PathModel {

  static readonly gpuInputSchema = PATH_GPU_INPUT_SCHEMA;

}
```

The common case is compact: externally supplied inputs omit `internal`. Only generated inputs need `internal: true`.

## Runtime Validation[​](#runtime-validation "Direct link to Runtime Validation")

`validateGPUInputVectors()` checks a prepared vector map against a schema:

```
import {validateGPUInputVectors} from '@luma.gl/graph/gpu-data';



validateGPUInputVectors('PathModel', PathModel.gpuInputSchema, {

  paths,

  colors,

  viewOrigins

});
```

The helper rejects:

* a missing declaration with `required: true`;
* a supplied vector whose `GPUVector.format` is absent or not listed in `formats`.
* a `GPUConstant` supplied for a declaration with `required: true`.
* a singular or duplicate `attributeNames` declaration.

Optional absence does not satisfy a statically declared storage binding. Such a shader still needs a constant, varying vector, or model-specific dummy binding.

Model-specific validation should remain next to the model. For example, a model can additionally require matching row counts, matching variable-length `valueLength`, or one directly bindable `GPUData` chunk.

For inputs that already live in a `GPUTable` and map directly to shader attributes or storage bindings, use [`GPUTableShaderBindings`](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-table-shader-bindings.md) to resolve batch-preserving draw resources.

For example, one table column can map to a differently named attribute and storage binding:

```
{

  columnName: 'positions',

  attributeName: 'positions',

  storageBindingName: 'polygonPositions',

  kind: 'positions',

  required: true,

  formats: ['vertex-list<float32x4>']

}
```

## Source Mapping[​](#source-mapping "Direct link to Source Mapping")

Source adapters may use `gpuInputSchema` to discover which model inputs can be resolved from source columns. A declaration with `internal: true` is excluded from source selectors because the conversion or model path owns generating it.

For example, Arrow path source mapping can resolve `paths`, `colors`, `widths`, and `timestamps` by default from same-name Arrow columns or explicit selectors. It rejects a selector for generated `viewOrigins`.

`internal` is not ownership metadata and does not prevent an advanced caller from constructing the final model props directly. It only states that generic source mapping must not treat that declaration as a direct source-column input.

## Existing Model Schemas[​](#existing-model-schemas "Direct link to Existing Model Schemas")

The built-in table and text models expose schemas for their prepared inputs:

* `PathAttributeModel`, `PathStorageModel`, and `PathTripsStorageModel`;
* `PolygonAttributeModel` and `PolygonStorageModel`;
* `TextAttributeModel`, `TextStorageModel`, `TextRowIndexedStorageModel`, and `TextDictionaryModel`.

These schemas describe the GPU-facing boundary. Arrow-specific source types and conversion rules remain in `@luma.gl/graph/arrow`.
