---
title: "@luma.gl/core/webgpu"
description: Use the luma.gl Core API through the WebGPU backend, including native resource and shader-layout integration.
---

# @luma.gl/core/webgpu

## WebGPU Device Adapter

This module contains the WebGPU adapter for the "abstract" luma.gl API (`@luma.gl/core`).

The `webgpuAdapter` imported from `@luma.gl/core/webgpu` enables WebGPU devices to
be created using `luma.createDevice(props)`: See [`CreateDeviceProps`](/docs/api-reference/core/luma#createdeviceprops) for WebGPU prop options.

```typescript
import {luma} from '@luma.gl/core/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';

const device = await luma.createDevice({adapters: [webgpuAdapter], createCanvasContext: {width: 800, height: 600}});

// Resources can now be created
const buffer = device.createBuffer(...);
```

## Feature levels

WebGPU devices default to the WebGPU core feature level:

```typescript
const device = await luma.createDevice({
  type: 'webgpu',
  adapters: [webgpuAdapter],
  featureLevel: 'core'
});
```

Applications that need the previous "request every supported feature and limit" behavior can opt in:

```typescript
const device = await luma.createDevice({
  type: 'webgpu',
  adapters: [webgpuAdapter],
  featureLevel: 'core-max'
});
```

Applications can instead request individual optional device features. Unsupported features are
ignored, so the application can retain a portable fallback:

```typescript
const device = await luma.createDevice({
  type: 'webgpu',
  adapters: [webgpuAdapter],
  optionalFeatures: ['subgroups']
});
```

Device features must be requested before the `GPUDevice` is created and are reported through
`device.features`. WGSL language extensions are different: the browser exposes them dynamically
through `device.wgslLanguageFeatures`, and WGSL can validate one with a `requires` directive.
`featureLevel: 'core-max'` requests every adapter device feature and maximum supported limit; WGSL
language extensions never need to be added to the device descriptor.

See [Optional WebGPU and WGSL features](/docs/api-reference/webgpu/optional-features) for the full
request, discovery, shader-gating, fallback, and limit-selection model.

Applications can opt into WebGPU compatibility mode on browsers and backends that support it:

```typescript
const device = await luma.createDevice({
  type: 'webgpu',
  adapters: [webgpuAdapter],
  featureLevel: 'compatibility'
});
```

Applications that fit within compatibility restrictions but prefer core WebGPU when available can request the best available profile:

```typescript
const device = await luma.createDevice({
  type: 'webgpu',
  adapters: [webgpuAdapter],
  featureLevel: 'best-available'
});
```

This follows the compatibility upgrade flow described by
[WebGPU Fundamentals](https://webgpufundamentals.org/webgpu/lessons/webgpu-compatibility-mode.html):
luma.gl requests a compatibility adapter, then requires `core-features-and-limits` when that
adapter exposes it. For `'best-available'`, `device.info.featureLevel` reports whether the
created device is `'core'` or `'compatibility'`.

Read `device.info.featureLevel` to see the effective level. Use `device.limits`
when selecting optional paths such as vertex-stage storage
buffers. For assembled WGSL, shaders also exposes
`LUMA_SUPPORTS_VERTEX_STORAGE_BUFFERS`; see
[WGSL Support](/docs/api-guide/shaders/wgsl-bindings).

## Using for compute only

If you are only interested in using WebGPU for compute and not for rendering (or if you want to manually create one or more `CanvasContext`s later), you can also create a WebGPU device without a `CanvasContext`:

```typescript
import {luma} from '@luma.gl/core/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';

const device = await luma.createDevice({adapters: [webgpuAdapter]});

// Resources can now be created
const buffer = device.createBuffer(...);
```

## Using with the "raw" WebGPU API

To use a luma.gl WebGPU `Device` with raw WebGPU calls, the application can access
the underlying WebGPU handles (`GPUDevice`, `GPUBuffer`, ...) using the `.handle` properties:

```typescript
import type {WebGPUDevice} from '@luma.gl/core/webgpu`;

const webgpuDevice = device as WebGPUDevice;
const gpuDevice: GPUDevice = webgpuDevice.handle;

const buffer = device.createBuffer(...);
const gpuBuffer: GPUBuffer = buffer.handle;
```
