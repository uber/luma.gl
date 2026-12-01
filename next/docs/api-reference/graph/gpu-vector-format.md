# GPUVectorFormat

[GPUConstant](https://luma.gl/next/docs/api-reference/graph/gpu-constant.md)[GPUVector](https://luma.gl/next/docs/api-reference/graph/gpu-vector.md)[GPUData](https://luma.gl/next/docs/api-reference/graph/gpu-data.md)[GPUDataView](https://luma.gl/next/docs/api-reference/graph/gpu-data-view.md)[GPUVectorFormat](https://luma.gl/next/docs/api-reference/graph/gpu-vector-format.md)

From v9.4Experimental API

`GPUVectorFormat` is the canonical memory-layout string for [`GPUVector`](https://luma.gl/next/docs/api-reference/graph/gpu-vector.md). [`GPUData`](https://luma.gl/next/docs/api-reference/graph/gpu-data.md) also accepts an inline record of physical field formats and retains the resulting `GPUDataStructFormat` in its broader `GPUDataFormat` property.

It describes bytes in GPU memory, not the shader value written in WGSL or GLSL. Shader values are declared by `ShaderLayout`, for example `vec4<f32>`.

## Types[​](#types "Direct link to Types")

```
import type {VertexFormat} from '@luma.gl/core/api';



export type VertexList<Format extends VertexFormat = VertexFormat> =

  `vertex-list<${Format}>`;



export type ValueList<Format extends VertexFormat = VertexFormat> =

  `value-list<${Format}>`;



export type FixedSizeList<

  Format extends VertexFormat = VertexFormat,

  Size extends number = number

> = `fixed-size-list<${Format},${Size}>`;



export type GPUVectorFormat = VertexFormat | VertexList | ValueList | FixedSizeList;



export type GPUDataFormat = GPUVectorFormat | GPUDataStructFormat;
```

Fixed-width vectors reuse core [`VertexFormat`](https://luma.gl/next/docs/api-reference/core/vertex-formats.md) strings:

```
'float32'

'float32x2'

'float32x3'

'float32x4'

'uint32'

'unorm8x4'
```

Variable-length vertex-aligned vectors wrap a fixed element format:

```
'vertex-list<float32x3>'

'vertex-list<unorm8x4>'
```

`vertex-list<format>` means each logical row owns a variable-length sequence of per-vertex element values. The format inside the angle brackets describes one flattened element. Producers provide chunk-local row boundaries through [`GPUData.valueOffsets`](https://luma.gl/next/docs/api-reference/graph/gpu-data.md#variable-length-and-segmented-data). Closed-path flags, text glyph maps, and similar domain-specific topology remain producer-owned metadata.

Variable-length non-vertex values use `value-list<format>`. For example, `value-list<uint8>` stores flattened UTF-8 bytes with the same chunk-local `valueOffsets` contract.

Fixed-size storage values keep their logical row width in the format itself:

```
'fixed-size-list<float32,384>'

'fixed-size-list<float32,768>'

'fixed-size-list<float32,1536>'
```

`fixed-size-list<float32,768>` describes 768 stored Float32 values in each table row. It does **not** describe a vertex attribute, a WGSL `vec768<f32>`, or a new Arrow-owned GPU type. `GPUData.length` and `GPUVector.length` remain logical row counts; `valueLength` counts the flattened elements. The default row `byteStride` and `rowByteLength` are `768 * 4`, while an explicit larger `byteStride` preserves physical row padding.

Generic `list<format>` remains intentionally reserved.

`GPUDataStructFormat` is an object rather than another format string because it contains named field formats, offsets, and row-stride metadata. It remains a physical memory description; shader value types stay separate. Struct formats currently apply to `GPUData`, while `GPUVectorFormat` remains the scalar or list format of one logical vector.

## Helpers[​](#helpers "Direct link to Helpers")

### `getGPUVectorFormatInfo(format): GPUVectorFormatInfo`[​](#getgpuvectorformatinfoformat-gpuvectorformatinfo "Direct link to getgpuvectorformatinfoformat-gpuvectorformatinfo")

Decodes fixed scalar/vector, variable-list, or fixed-size-list storage formats.

```
const info = getGPUVectorFormatInfo('vertex-list<float32x3>');



info.elementFormat; // 'float32x3'

info.vertexList; // true

info.components; // 3

info.byteLength; // 12

info.primitiveType; // 'f32'



const embedding = getGPUVectorFormatInfo('fixed-size-list<float32,768>');



embedding.elementFormat; // 'float32'

embedding.fixedSizeList; // true

embedding.listSize; // 768

embedding.elementByteLength; // 4

embedding.byteLength; // 3072 bytes per logical row
```

### `getGPUVectorElementFormat(format): VertexFormat`[​](#getgpuvectorelementformatformat-vertexformat "Direct link to getgpuvectorelementformatformat-vertexformat")

Returns the fixed element format. For scalar/vector formats this is the input; for variable and fixed-size lists it is the element format inside the brackets.

### `isVertexListGPUVectorFormat(format): boolean`[​](#isvertexlistgpuvectorformatformat-boolean "Direct link to isvertexlistgpuvectorformatformat-boolean")

Returns true for `vertex-list<...>` formats.

### `isValueListGPUVectorFormat(format): boolean`[​](#isvaluelistgpuvectorformatformat-boolean "Direct link to isvaluelistgpuvectorformatformat-boolean")

Returns true for variable-length non-vertex `value-list<...>` formats.

### `isFixedSizeListGPUVectorFormat(format): boolean`[​](#isfixedsizelistgpuvectorformatformat-boolean "Direct link to isfixedsizelistgpuvectorformatformat-boolean")

Returns true for canonical `fixed-size-list<format,size>` formats. Sizes are positive integers; whitespace, leading zeros, missing sizes, and unsupported element formats are rejected.

### `isGPUVectorFormatCompatibleWithShaderType(format, shaderType): boolean`[​](#isgpuvectorformatcompatiblewithshadertypeformat-shadertype-boolean "Direct link to isgpuvectorformatcompatiblewithshadertypeformat-shadertype-boolean")

Checks whether the memory format can feed one shader attribute type.

Examples:

| GPU format                     | Shader type | Compatible | Reason                                                       |
| ------------------------------ | ----------- | ---------- | ------------------------------------------------------------ |
| `float32x3`                    | `vec3<f32>` | yes        | Same component count and float primitive type.               |
| `unorm8x4`                     | `vec4<f32>` | yes        | Normalized bytes become floats.                              |
| `uint32x2`                     | `vec2<u32>` | yes        | Unsigned integer primitive type matches.                     |
| `sint32x2`                     | `vec2<u32>` | no         | Signedness mismatch.                                         |
| `float32x3`                    | `vec4<f32>` | no         | Component count mismatch.                                    |
| `fixed-size-list<float32,768>` | `vec4<f32>` | no         | Fixed-size lists are storage columns, not vertex attributes. |

## Buffer Layouts[​](#buffer-layouts "Direct link to Buffer Layouts")

Fixed formats can synthesize ordinary `BufferLayout` entries:

```
const positions = new GPUVector({

  type: 'buffer',

  name: 'positions',

  buffer,

  format: 'float32x3',

  length

});
```

This yields a layout like:

```
[{name: 'positions', format: 'float32x3', byteStride: 12}]
```

If the source rows are padded, `GPUVector.byteStride` is preserved:

```
const positions = new GPUVector({

  type: 'buffer',

  name: 'positions',

  buffer,

  format: 'float32x3',

  length,

  byteStride: 16,

  rowByteLength: 12

});
```

`vertex-list<...>`, `value-list<...>`, and `fixed-size-list<...>` vectors do not synthesize generic vertex-buffer layouts. Path, text, polygon, geometry, and embedding adapters must either expand compatible values into renderable fixed vectors or bind them explicitly through storage.

## Arrow Mapping[​](#arrow-mapping "Direct link to Arrow Mapping")

`@luma.gl/graph/arrow` maps supported Arrow types into these formats:

| Arrow type                                         | GPUVector format                |
| -------------------------------------------------- | ------------------------------- |
| `FixedSizeList<Float32, 3>`                        | `float32x3`                     |
| `FixedSizeList<Uint8, 4>` as normalized color      | `unorm8x4`                      |
| `FixedSizeList<Float32, 384>` embedding            | `fixed-size-list<float32,384>`  |
| `FixedSizeList<Float32, 768>` embedding            | `fixed-size-list<float32,768>`  |
| `FixedSizeList<Float32, 1536>` embedding           | `fixed-size-list<float32,1536>` |
| `List<FixedSizeList<Float32, 3>>` path coordinates | `vertex-list<float32x3>`        |
| `List<FixedSizeList<Uint8, 4>>` vertex colors      | `vertex-list<unorm8x4>`         |

Short fixed-size lists preserve their existing vertex-attribute mappings. Wide fixed-size lists become ordinary row-aligned storage columns without inventing unsupported formats such as `float32x768`.

Arrow data types remain adapter/readback metadata. Table core uses `GPUVectorFormat`.

## WGSL storage layout[​](#wgsl-storage-layout "Direct link to WGSL storage layout")

Use `getGPUVectorWGSLLayout()` from `@luma.gl/graph/gpu-data` to compare packed `float32`, `sint32`, and `uint32` formats and their 2-, 3-, and 4-component forms with native WGSL storage arrays.

| Components | Packed bytes/row | WGSL alignment | Native WGSL array stride |
| ---------- | ---------------- | -------------- | ------------------------ |
| 1          | 4                | 4              | 4                        |
| 2          | 8                | 8              | 8                        |
| 3          | 12               | 16             | 16                       |
| 4          | 16               | 16             | 16                       |

The GPUVector format describes the packed row. A packed `float32x3` can be read as three consecutive `f32` values. An `array<vec3<f32>>` starts each row on a 16-byte boundary. Choose a stride and a shader declaration that agree with the buffer's physical layout. Applications can set `byteStride` and `byteOffset` on a `GPUData` view over an existing buffer. The helper reports layout metadata and leaves buffer creation and layout selection to the caller.
