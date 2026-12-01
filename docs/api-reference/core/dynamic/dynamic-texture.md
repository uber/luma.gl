import {CoreDocsTabs} from '@site/src/components/docs/core-docs-tabs';
import {DocumentationBadge, DocumentationBadges} from '@site/src/components/docs/documentation-badges';
import {CubemapExample} from '@site/src/examples';

# DynamicTexture


<CoreDocsTabs group="dynamic-resources" active="dynamic-texture" />

<DocumentationBadges>
  <DocumentationBadge tone="version">From v9.3</DocumentationBadge>
</DocumentationBadges>

`DynamicTexture` is the optional core convenience wrapper around core [`Texture`](/docs/api-reference/core/resources/texture) resources.
It adds async initialization, resizing, mipmap generation, and helpers for more complex texture layouts while still producing a normal `Texture`, `Sampler`, and `TextureView` once ready.

This cubemap loads six faces asynchronously, generates mipmaps, and samples the result for both the room and the reflective object:

<CubemapExample embedded showStats={false} />

## Usage

```typescript
import {loadImageBitmap, Model} from '@luma.gl/engine/api';
import {DynamicTexture} from '@luma.gl/core/dynamic';

const dynamicTexture = new DynamicTexture(device, {
  data: loadImageBitmap('/path/to/image.png'),
  mipmaps: true
});

const model = new Model(device, {
  source,
  bindings: {texture: dynamicTexture}
});

await dynamicTexture.ready;
```

## Types

### `DynamicTextureProps`

```ts
export type DynamicTextureProps =
  Omit<TextureProps, 'data' | 'mipLevels' | 'width' | 'height'> &
  TextureDataAsyncProps & {
    mipmaps?: boolean;
    mipLevels?: number | 'auto';
    width?: number;
    height?: number;
  };
```

`DynamicTextureProps` combines normal texture props with async-friendly texture data props from `texture-data.ts`.
For simple `2d` textures, `data` may still be provided as a bare typed array when `width` and `height` are supplied.

## Properties

### `device`, `id`

Owning device and application-provided identifier.

### `props`

Resolved texture props, with defaults applied and async `data` removed after initialization begins.

### `ready: Promise<Texture>`

Resolves when the underlying texture has been created and any initial data has been uploaded.

### `isReady: boolean`

Indicates whether `ready` has resolved successfully.

### `destroyed: boolean`

Indicates whether the dynamic texture has been destroyed.

### `texture`, `sampler`, `view`

Shortcuts to the underlying core texture resources. Accessing them before `isReady` is an error.

## Methods

### `constructor(device: Device, props: DynamicTextureProps)`

Starts async initialization immediately.

### `destroy(): void`

Destroys the underlying texture and marks the wrapper as destroyed.

### `generateMipmaps(): void`

Generates mipmaps for the current texture. Uses the appropriate WebGL or WebGPU backend path.

### `setSampler(sampler: Sampler | SamplerProps = {}): void`

Sets a sampler on the underlying texture.

### `readBuffer(options?: TextureReadOptions): Promise<Buffer>`

Allocates a temporary GPU readback buffer, copies the requested region into it, waits for GPU completion, and returns the ready-to-read buffer. The caller owns the returned buffer and must destroy it.

The underlying texture must support `Texture.COPY_SRC`. `DynamicTexture` owns the temporary buffer allocation, but it does not broaden texture usage automatically.

### `readAsync(options?: TextureReadOptions): Promise<ArrayBuffer>`

Convenience readback built on `readBuffer()`. Allocates a temporary buffer, copies the requested region, maps it, returns the bytes as an `ArrayBuffer`, and destroys the temporary buffer.

### `resize(size: {width: number; height: number}): boolean`

Clones the immutable underlying texture to a new size. Returns `false` when the size did not change.

### `getCubeFaceIndex(face: TextureCubeFace): number`

Returns the layer index for one cube face.

### `getCubeArrayFaceIndex(cubeIndex: number, face: TextureCubeFace): number`

Returns the layer index for a face within a cube-array texture.

### `setTexture1DData(data: Texture1DData): void`

Uploads 1D texture data.

### `setTexture2DData(data: Texture2DData, z = 0): void`

Uploads 2D texture data, optionally targeting a slice index.

### `setTexture3DData(data: Texture3DData): void`

Uploads 3D texture data.

### `setTextureArrayData(data: TextureArrayData): void`

Uploads 2D-array texture data.

### `setTextureCubeData(data: TextureCubeData): void`

Uploads cube texture data.

### `setTextureCubeArrayData(data: TextureCubeArrayData): void`

Uploads cube-array texture data.

## Remarks

- `DynamicTexture` is directly supported anywhere [`Model`](/docs/api-reference/engine/model) accepts bindings.
- It is the recommended way to work with promise-backed texture data and backend-independent mipmap generation.

## Import paths

The canonical import is `@luma.gl/core/dynamic`. This optional entry point is not re-exported from `@luma.gl/core`. Existing exports from `@luma.gl/engine` and `@luma.gl/graph` remain available and refer to the same class.
