# GPUTableShaderBindings

[GPUSchema](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-schema.md)[GPUInputSchema](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-input-schema.md)[Shader bindings](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-table-shader-bindings.md)[Buffer planner](https://luma.gl/next/docs/api-reference/experimental/gpu-tables/gpu-table-buffer-planner.md)

`GPUTableShaderBindings` owns backend-specific resources prepared by resolving one `GPUTable` against a fixed `GPUInputSchema` and `ShaderLayout`. It preserves table batches and returns ordinary resources suitable for `Model.setAttributes()` and `Model.setBindings()`.

Use `GPUTableModel` for automatic integration. Use this class directly when an application owns its model or render-pipeline lifecycle.

## Usage[​](#usage "Direct link to Usage")

```
const prepared = new GPUTableShaderBindings(device, {

  table,

  gpuInputSchema: PointModel.gpuInputSchema,

  shaderLayout

});



const model = new Model(device, {

  source,

  modules: prepared.shaderModule ? [prepared.shaderModule] : [],

  shaderLayout,

  bufferLayout: prepared.bufferLayout,

  attributes: prepared.batches[0]?.attributes,

  bindings: prepared.batches[0]?.bindings

});



for (const batch of prepared.batches) {

  if (batch.numRows === 0) continue;

  model.setAttributes(batch.attributes, {byteOffsets: batch.attributeByteOffsets});

  model.setBindings(batch.bindings);

  model.setConstantAttributes(prepared.constantAttributes);

  model.draw(renderPass);

}



model.destroy();

prepared.destroy();
```

## Constructor[​](#constructor "Direct link to Constructor")

```
new GPUTableShaderBindings(device, {

  table,

  gpuInputSchema,

  shaderLayout

});
```

The schema and shader layout define the pipeline contract and remain fixed for the object lifetime. Use `updateBindings()` to replace only the table.

## Properties[​](#properties "Direct link to Properties")

| Property             | Type                           | Meaning                                                |
| -------------------- | ------------------------------ | ------------------------------------------------------ |
| `device`             | `Device`                       | Device used for backend preparation.                   |
| `table`              | `GPUTable`                     | Currently prepared table.                              |
| `gpuInputSchema`     | `GPUInputSchema`               | Fixed logical input contract.                          |
| `shaderLayout`       | `ShaderLayout`                 | Fixed shader attribute and binding contract.           |
| `bufferLayout`       | `BufferLayout[]`               | Final backend-ready attribute layouts.                 |
| `batches`            | `GPUTableShaderBindingBatch[]` | Draw-ready resources per preserved batch.              |
| `constantAttributes` | `Record<string, TypedArray>`   | WebGL context constant values.                         |
| `shaderModule`       | `ShaderModule \| undefined`    | Generated WebGPU storage row-index module.             |
| `ownedByteLength`    | `number`                       | Current byte length of resources owned by this object. |

```
type GPUTableShaderBindingBatch = {

  numRows: number;

  attributes: Record<string, Buffer | DynamicBuffer>;

  attributeBuffers: Array<Buffer | DynamicBuffer>;

  attributeByteOffsets: Record<string, number>;

  bindings: Record<string, Binding>;

};
```

`numRows` is the source batch row count. Skip zero-row batches before setting bindings, because WebGPU rejects zero-size storage ranges.

`attributeBuffers` follows `bufferLayout` order. `attributes` exposes the same resources by logical layout name. `attributeByteOffsets` uses the same names and holds each chunk's `GPUData.byteOffset`, so chunks that are views into a shared buffer are read from their first row. Pass it to `Model.setAttributes()`. Batches keep one shared `bufferLayout`, so different offsets do not create different pipelines.

## updateBindings(table)[​](#updatebindingstable "Direct link to updateBindings(table)")

Validates and prepares a replacement table using the existing schema and shader layout. Compatible owned buffers are reused and rewritten. Obsolete owned resources are destroyed after the next state has been prepared.

The replacement table may change row count, batch count, or whether an optional input is varying or constant. A resulting attribute-layout change requires the model to apply the new `bufferLayout`; `GPUTableModel` does this automatically.

## destroy()[​](#destroy "Direct link to destroy()")

Destroys zero-stride vertex buffers, one-row storage buffers, and the generated row multiplier uniform. It does not destroy the caller-owned table or its `GPUData`. Repeated calls are safe. Updating a destroyed object throws.

## Attribute Resolution[​](#attribute-resolution "Direct link to Attribute Resolution")

For varying inputs, `columnName` selects the table layout. `attributeName` selects one ordinary shader attribute, while `attributeNames` selects several shader-visible views for a composite input. The selected names must exist in the table `BufferLayout`. Shared physical layouts are bound once even when they expose several attributes, and inactive attribute views are omitted.

For WebGPU constants, compatible values with the same step mode are packed into a single buffer layout with `byteStride: 0`. Every draw therefore reads the same payload for every vertex or instance.

For WebGL constants, no vertex buffer is allocated. Raw memory values are converted to the float or integer values visible to the shader, including normalized integer, half-float, packed `unorm10-10-10-2`, and BGRA formats.

## Storage Resolution[​](#storage-resolution "Direct link to Storage Resolution")

Varying columns produce batch-local `Binding` ranges that preserve `GPUData.byteOffset` and uploaded byte size. Constants produce aligned one-row storage buffers. WebGPU requires each storage binding to start at a multiple of `device.limits.minStorageBufferOffsetAlignment` (256 bytes by default), so a varying chunk whose `byteOffset` is not a multiple of that alignment is rejected when bindings are prepared, before any buffer is written. Chunks of zero-row batches are not checked, because callers skip those batches. The `residualVector` (`<name>64Low`) from a GPU Float64 split shares the high part's buffer and starts one high-part row into it, so on WebGPU it can be bound as a vertex attribute but not as a storage binding.

When storage declarations are present, `shaderModule` contributes:

```
@group(0) @binding(auto)

var<uniform> gpuTableColumns : GPUTableColumnUniforms;



fn gpuTable_getRowIndex(rowIndex : u32, rowMultiplier : u32) -> u32 {

  return rowIndex * rowMultiplier;

}
```

Each storage binding receives a generated field named `<storageBindingName>RowMultiplier`:

```
let color = pointColors[

  gpuTable_getRowIndex(

    instanceIndex,

    gpuTableColumns.pointColorsRowMultiplier

  )

];
```

The multiplier is `1` for varying columns and `0` for constants. The uniform binding is added to every prepared batch as `gpuTableColumns`.

## GPUTableModel Integration[​](#gputablemodel-integration "Direct link to GPUTableModel Integration")

```
const model = new GPUTableModel(device, {

  source,

  shaderLayout,

  gpuInputSchema: PointModel.gpuInputSchema,

  table,

  tableCount: 'instance'

});



model.drawBatches(renderPass);

model.setProps({table: replacementTable});

model.destroy();
```

The model owns its `GPUTableShaderBindings` but does not own the table.

## Remarks[​](#remarks "Direct link to Remarks")

* **Pipeline compatibility:** `GPUInputSchema` and `ShaderLayout` cannot change through `updateBindings()`. Construct a new object for a new pipeline contract.
* **Schema validation:** required inputs must exist as varying vectors. Optional fixed-width inputs may be vectors or constants if their format is listed.
* **Dynamic buffers:** prepared attributes retain `DynamicBuffer` wrappers; storage ranges resolve their current concrete buffers when prepared.
* **Batch preservation:** the class never packs table batches. `batches[n]` corresponds to `table.batches[n]`.
* **Interleaving:** a constant override is removed from its varying interleaved layout. Empty layouts are omitted from the pipeline.
* **Allocation reuse:** update reuses an owned buffer only when purpose, usage, and byte length remain compatible.
* **Alignment:** `ownedByteLength` reports actual allocated bytes, which may exceed `GPUConstant.byteLength`.
* **Failure behavior:** validation runs before table state is replaced. A failed update leaves the previously published binding state active.
* **Optional absence:** this class omits absent optional table resources. A shader that statically requires such a binding still needs a model-specific dummy or fallback.
* **Ownership:** caller-owned `GPUData`, `GPUVector`, `GPUTable`, and explicit model bindings are never destroyed by this object.
