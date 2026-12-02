# Geometry

[Geometry](https://luma.gl/next/docs/api-reference/engine/geometry.md)[GPUGeometry](https://luma.gl/next/docs/api-reference/engine/geometry/gpu-geometry.md)[Built-ins](https://luma.gl/next/docs/api-reference/engine/geometry/geometries.md)

`Geometry` is a compatibility adapter over the CPU-side container from `@math.gl/geometry/primitives`. New code can import `Geometry` directly from `@math.gl/geometry/primitives` and pass it to `Model`. The math.gl container stores source attributes without shader layout metadata; luma.gl creates shader layouts when uploading it. It stores typed-array attributes, optional indices, and a `bufferLayout`. When a layout is not supplied, `Geometry` creates a one-buffer-per-attribute layout automatically. Use `makeInterleavedGeometry()` to pack multiple CPU attributes into one vertex buffer while still representing the result as a normal `Geometry`.

**Geometry**

* Role

  CPU-side attributes, indices, topology, and buffer layout

* Construction

  GeometryProps with typed arrays or explicit attributes

* Updates

  Create a new Geometry or update uploaded Model buffers

* Ownership

  Owns CPU arrays; the consuming Model owns uploaded internal buffers

* Portability

  Preserves source semantics and maps them at the rendering boundary

* Performance

  Interleave explicitly when fewer GPU buffers improve the workload

## Usage[​](#usage "Direct link to Usage")

```
import {Geometry} from '@luma.gl/engine/api';



const geometry = new Geometry({

  topology: 'triangle-list',

  attributes: {

    POSITION: {size: 3, value: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])}

  }

});
```

## Types[​](#types "Direct link to Types")

### `GeometryProps`[​](#geometryprops "Direct link to geometryprops")

```
export type GeometryProps = {

  id?: string;

  topology: 'point-list' | 'line-list' | 'line-strip' | 'triangle-list' | 'triangle-strip';

  vertexCount?: number;

  attributes: Record<string, GeometryAttributeInput>;

  bufferLayout?: BufferLayout[];

  indices?: GeometryAttribute | TypedArray;

};
```

### `GeometryAttributeInput`[​](#geometryattributeinput "Direct link to geometryattributeinput")

```
export type GeometryAttributeInput = GeometryAttribute | TypedArray;
```

### `GeometryAttribute`[​](#geometryattribute "Direct link to geometryattribute")

```
export type GeometryAttribute = {

  size?: number;

  value: TypedArray;

  [key: string]: any;

};
```

## Properties[​](#properties "Direct link to Properties")

### `id`[​](#id "Direct link to id")

Application-provided identifier.

### `topology`[​](#topology "Direct link to topology")

Primitive topology used by consumers of the geometry.

### `vertexCount`[​](#vertexcount "Direct link to vertexcount")

Explicit or auto-calculated vertex count.

### `indices`[​](#indices "Direct link to indices")

Optional index attribute.

### `attributes`[​](#attributes "Direct link to attributes")

Named CPU geometry attributes. `Geometry` preserves the keys supplied to the constructor. Built-in geometries and `@luma.gl/engine/gltf` use glTF mesh attribute semantics such as `POSITION`, `NORMAL`, and `TEXCOORD_0`; glTF calls these mesh attribute semantics, while each semantic points to accessor data in `mesh.primitive.attributes`. See the official [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html).

Shader-facing names are separate. Synthesized buffer layouts map supported semantic names at the render boundary: `POSITION` becomes `positions`, `NORMAL` becomes `normals`, `TEXCOORD_0` becomes `texCoords`, `TEXCOORD_1` becomes `texCoords1`, and `COLOR_0` becomes `colors`. Caller-provided non-glTF names such as `positions`, `clipSpacePositions`, and `faceIndex` are preserved as-is. When writing glTF custom semantics, use the spec's `_NAME` convention. If constructor input contains both a semantic key and its supported shader-facing name, the later key wins so built-in geometry attribute overrides keep their legacy behavior without storing duplicate CPU aliases.

For non-interleaved geometry, each attribute key normally names one typed-array attribute. For interleaved geometry, the attribute key names the packed buffer, and `bufferLayout` maps that buffer back to shader attributes.

### `bufferLayout`[​](#bufferlayout "Direct link to bufferlayout")

The buffer layout for the geometry attributes. It is always populated on constructed `Geometry` instances. If omitted, the constructor creates one shader-facing layout entry for each attribute. Explicit `bufferLayout` entries are preserved unchanged.

### `userData`[​](#userdata "Direct link to userdata")

Application-owned metadata.

## Methods[​](#methods "Direct link to Methods")

### `constructor(props: GeometryProps)`[​](#constructorprops-geometryprops "Direct link to constructorprops-geometryprops")

Creates a geometry object and wraps raw typed arrays into `GeometryAttribute` records.

### `getVertexCount(): number`[​](#getvertexcount-number "Direct link to getvertexcount-number")

Returns the resolved vertex count.

### `getAttributes(): GeometryAttributes`[​](#getattributes-geometryattributes "Direct link to getattributes-geometryattributes")

Returns the geometry attributes, including `indices` when present.

### `makeInterleavedGeometry(geometry, options?): Geometry`[​](#makeinterleavedgeometrygeometry-options-geometry "Direct link to makeinterleavedgeometrygeometry-options-geometry")

Packs non-index geometry attributes into one typed-array-backed buffer and returns a normal `Geometry`. The returned geometry has one attribute, named `geometry` by default, and a multi-attribute `bufferLayout`.

```
import {Geometry, makeInterleavedGeometry} from '@luma.gl/engine/api';



const geometry = new Geometry({

  topology: 'triangle-list',

  attributes: {

    POSITION: {size: 3, value: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])},

    TEXCOORD_0: {size: 2, value: new Float32Array([0, 0, 1, 0, 0, 1])}

  }

});



const interleavedGeometry = makeInterleavedGeometry(geometry);



interleavedGeometry.attributes.geometry; // packed Uint8Array

interleavedGeometry.bufferLayout; // maps positions and texCoords into the packed buffer
```

Calling `makeInterleavedGeometry()` on an already interleaved geometry with the same buffer name is idempotent and returns the original instance.

## Remarks[​](#remarks "Direct link to Remarks")

* `POSITION` or `positions` defaults to `size: 3` when the size is omitted.
* `bufferLayout` is synthesized when omitted.
* `makeGPUGeometry()` interleaves CPU `Geometry` before uploading it to GPU buffers.
* Use [`GPUGeometry`](https://luma.gl/next/docs/api-reference/engine/geometry/gpu-geometry.md) when geometry data is already uploaded into GPU buffers.

## Extracting architectural edges[​](#extracting-architectural-edges "Direct link to Extracting architectural edges")

`makeEdgeGeometry(geometry, options?)` creates an indexed `line-list` geometry containing open boundaries and creases between adjacent triangle faces. It removes coplanar triangulation edges, welds duplicate positions across attribute seams, ignores duplicate and degenerate triangles, and retains edges shared by more than two faces.

```
import {CubeGeometry, makeEdgeGeometry} from '@luma.gl/engine/api';



const surface = new CubeGeometry();

const edges = makeEdgeGeometry(surface, {angleThreshold: 30});

// Twelve cuboid edges, without face diagonals or duplicated seam edges.
```

Options:

* `includeCoplanarEdges`: retain triangulation edges as well as architectural edges, default false.
* `angleThreshold`: minimum dihedral angle in degrees (0–180), default 30. Coplanar internal edges are omitted even at zero. Adjacent triangles should have consistent winding.
* `weldTolerance`: nonnegative position distance in source coordinate units, default zero for exact welding. Positive values also merge nearby vertices across spatial bucket boundaries.
* `positionAttribute`: CPU position attribute name, default `POSITION`. Set it explicitly for legacy or custom attribute names. The name is preserved in the returned geometry.

Input must be an indexed or non-indexed `triangle-list` with a packed three-component position attribute. Only the active `vertexCount` is inspected. Interleaved or GPU-only input must first be converted to packed CPU positions. The result borrows the source position attribute and owns new `Uint32Array` indices; it neither mutates the source nor copies unrelated attributes.

This is CPU preprocessing for static mesh edges. Run it when geometry changes, rather than every frame. It does not compute view-dependent silhouettes or connect segments into joined paths. Render opaque surfaces before an edge overlay to provide hidden-edge occlusion; stroke width and material are renderer concerns.

### Adjacent meshes and tile boundaries[​](#adjacent-meshes-and-tile-boundaries "Direct link to Adjacent meshes and tile boundaries")

`makeEdgeGeometryFromGeometries(geometries, options?)` explicitly batches CPU meshes before running the same edge classifier. Shared coplanar edges disappear, while a crease between meshes is emitted once. Separately extracting each tile cannot distinguish a tile seam from an open boundary.

```
import {makeEdgeGeometryFromGeometries} from '@luma.gl/engine/api';



const edges = makeEdgeGeometryFromGeometries(loadedTileGeometries, {

  angleThreshold: 30,

  weldTolerance: 0.001

});
```

Provide a nonempty batch with positions in one common coordinate frame and the same position attribute name, typed-array constructor, and normalization setting. Coordinates are copied without changing their scalar type. The result owns new position and index arrays; source geometries and their draw ranges remain unchanged. Other attributes are not copied.

The caller chooses the batch and recomputes it when tiles arrive, leave, or change. Render the batch output once, not once per tile. A missing neighbor remains an open boundary. Matching edge endpoints and consistent face winding are required: this helper does not split T-junctions, reconcile mixed levels of detail, transform tile coordinates, or remove skirts. Positive weld tolerance can reconcile small coordinate differences but can also merge nearby distinct edges.

## Generating tangents for normal mapping[​](#generating-tangents-for-normal-mapping "Direct link to Generating tangents for normal mapping")

Use `makeGeometryWithTangents` on a packed CPU triangle list before interleaving or uploading it. It accepts indexed and non-indexed geometry with positions, per-vertex normals and the first set of UV coordinates. It adds a glTF `TANGENT` with four floats per vertex. XYZ is the tangent direction and W is the sign used to reconstruct the bitangent. Meshes with opposite handedness across a mirrored UV seam need separate vertices at that seam. Authored `TANGENT` attributes are preserved.

```
import {CubeGeometry, makeGeometryWithTangents} from '@luma.gl/engine/api';



const geometry = makeGeometryWithTangents(new CubeGeometry());
```
