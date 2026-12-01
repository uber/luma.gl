# @luma.gl/core/webgl

[Overview](https://luma.gl/next/docs/api-reference/webgl.md)[WebGPU adapter](https://luma.gl/next/docs/api-reference/webgpu.md)

## WebGL Device Adapter[​](#webgl-device-adapter "Direct link to WebGL Device Adapter")

This module contains the WebGL adapter for the "abstract" luma.gl API (`@luma.gl/core`).

Importing `webgl2Adapter` from `@luma.gl/core/webgl` enables WebGL devices to be created using `luma.createDevice(props)`. See [`CreateDeviceProps`](https://luma.gl/next/docs/api-reference/core/luma.md#createdeviceprops) for WebGL property options.

```
import {luma} from '@luma.gl/core/api';

import {webgl2Adapter} from '@luma.gl/core/webgl';



const device = await luma.createDevice({

  adapters: [webgl2Adapter],

  createCanvasContext: {width: 800, height: 600}

});



// Resources can now be created

const buffer = device.createBuffer(...);
```

## Optional depth extensions[​](#optional-depth-extensions "Direct link to Optional depth extensions")

Check the created WebGL device with `device.features.has(...)`. Extension availability depends on the context and its driver.

| Device feature               | WebGL extension                                                                                        | luma.gl setting                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `clip-control-webgl`         | [EXT\_clip\_control](https://registry.khronos.org/webgl/extensions/EXT_clip_control/)                  | `RenderPassProps.clipDepthMode` selects the projection's clip depth range.                                 |
| `depth-clip-control`         | [EXT\_depth\_clamp](https://registry.khronos.org/webgl/extensions/EXT_depth_clamp/)                    | Pipeline `unclippedDepth` controls clipping against the near and far planes.                               |
| `polygon-offset-clamp-webgl` | [EXT\_polygon\_offset\_clamp](https://registry.khronos.org/webgl/extensions/EXT_polygon_offset_clamp/) | Pipeline `depthBiasClamp` bounds the polygon offset. Ordinary polygon offset is available in WebGL 2 core. |

For shared WebGL contexts, set clip origin and depth mode through luma.gl's tracked `setGLParameters` when mixing these settings with render passes. Direct calls on the extension object bypass the tracker. See [Depth buffers](https://luma.gl/next/docs/api-guide/gpu/depth-buffers.md) for projection examples and WebGPU equivalents.

## WebGL constants[​](#webgl-constants "Direct link to WebGL constants")

Raw WebGL calls take numeric enums. Import `GL` and the associated TypeScript types when working directly with a `WebGL2RenderingContext`.

```
import {GL, type GLBlendFunction} from '@luma.gl/core/webgl-constants';



const sourceFactor: GLBlendFunction = GL.SRC_ALPHA;

gl.blendFunc(sourceFactor, GL.ONE_MINUS_SRC_ALPHA);
```

## Using with the "raw" WebGL API[​](#using-with-the-raw-webgl-api "Direct link to Using with the \"raw\" WebGL API")

To use a luma.gl WebGL `Device` with raw WebGL calls, the application can access the underlying WebGL handles (`WebGL2RenderingContext`, `WebGLBuffer`, ...) using the `.handle` properties:

```
import type {WebGLDevice} from '@luma.gl/core/webgl';



const webglDevice = device as WebGLDevice;

const gpuDevice: WebGL2RenderingContext = webglDevice.handle;



const buffer = device.createBuffer(...);

const gpuBuffer: WebGLBuffer = buffer.handle;
```
