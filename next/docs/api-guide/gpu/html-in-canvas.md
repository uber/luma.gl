# HTML-in-Canvas

HTML-in-Canvas is an emerging browser API for drawing laid out DOM descendants of a `<canvas>` into Canvas 2D, WebGL, or WebGPU output. The browser already knows how to turn DOM, layout, and CSS paint into pixels; the new part is that an application can redirect those rendered pixels into a graphics surface instead of only letting the page compositor display them.

```
DOM

 |

 v

Layout

 |

 v

CSS paint

 |

 v

Compositor

 |

 v

GPU texture
```

Before HTML-in-Canvas, that pipeline effectively stopped at "display on screen" for normal application code. The proposal adds an explicit DOM-to-canvas path, which makes rich HTML useful as a texture source for charts, editor panels, in-game menus, labels, tooltips, and other GPU-rendered interfaces.

caution

HTML-in-Canvas is still experimental. The [WICG explainer](https://github.com/WICG/html-in-canvas) describes it as a proposal, and Chromium currently exposes it behind `chrome://flags/#canvas-draw-element`.

## Browser Model[​](#browser-model "Direct link to Browser Model")

The proposal has three main pieces:

* `layoutsubtree` on `<canvas>` opts direct canvas children into layout, hit testing, and accessibility while keeping them visually redirected through canvas drawing.
* DOM child drawing APIs copy rendered element pixels into Canvas 2D, WebGL, or WebGPU. The 3D paths are `WebGLRenderingContext.texElementImage2D(...)` and `GPUQueue.copyElementImageToTexture(...)`.
* `paint` and `requestPaint()` provide an update cycle so applications upload changed DOM pixels when needed instead of rasterizing every animation frame by default.

The source element must be a direct child of the opted-in canvas. When the application draws that element somewhere other than its DOM location, it must keep the element's CSS transform synchronized with the drawn location so browser hit testing and accessibility match the pixels users see.

## luma.gl Feature Detection[​](#lumagl-feature-detection "Direct link to luma.gl Feature Detection")

luma.gl surfaces the complete DOM-to-texture path as the `'html-in-canvas'` [`DeviceFeature`](https://luma.gl/next/docs/api-reference/core/device-features.md). Prefer checking the current `Device` instead of checking browser globals directly:

```
if (device.features.has('html-in-canvas')) {

  // The current browser and luma.gl backend expose the HTML-in-Canvas texture path.

}
```

The feature is present only when both parts needed by the active device exist:

* canvas proposal APIs: `HTMLCanvasElement.layoutSubtree` and `HTMLCanvasElement.requestPaint()`
* backend texture copy API: WebGPU `GPUQueue.copyElementImageToTexture(...)` or WebGL `WebGLRenderingContext.texElementImage2D(...)`

`isHTMLInCanvasSupported()` checks only the canvas-side proposal APIs. Use it when code needs to decide whether a canvas can host a layout subtree before a luma.gl `Device` exists. Use `device.features.has('html-in-canvas')` before attempting DOM-to-texture upload through a specific WebGL or WebGPU device.

## luma.gl Scope[​](#lumagl-scope "Direct link to luma.gl Scope")

HTML-in-Canvas belongs at the texture-source boundary. luma.gl should treat the rendered DOM subtree as a dynamic texture source, while higher-level libraries decide how that texture is placed in a scene, synchronized with picking, or composed into UI panels.

That split keeps the portable GPU API focused:

* `@luma.gl/core` exposes capability detection through `DeviceFeature`.
* `@luma.gl/core/webgl` and `@luma.gl/core/webgpu` decide whether the active backend has the required DOM-to-texture copy method.
* `@luma.gl/engine/experimental-textures` owns the `HTMLTexture` copied texture binding source while the browser API is still experimental.
* engine or deck.gl-level code can build conveniences such as live HTML textures, panel faces on a cube, labels, or world-space UI once the primitive is available.

## Experimental `HTMLTexture`[​](#experimental-htmltexture "Direct link to experimental-htmltexture")

`HTMLTexture` is an experimental copied texture binding source for the Chrome HTML-in-Canvas APIs. It copies a live DOM subtree into a GPU texture when the canvas receives a browser `paint` event. The source element must be a direct child of the same canvas that participates in the HTML-in-Canvas paint cycle.

```
import {Model} from '@luma.gl/engine/api';

import {HTMLTexture} from '@luma.gl/engine/experimental-textures';



HTMLTexture.configureCanvas(canvas);



const panelElement = document.createElement('div');

panelElement.style.cssText = 'position:absolute;left:0;top:0;width:320px;height:320px';

panelElement.innerHTML = '<button>Live DOM</button>';

canvas.appendChild(panelElement);



const htmlTexture = new HTMLTexture(device, {

  canvas,

  element: panelElement,

  width: 640,

  height: 640,

  autoUpdate: true,

  observeResize: true

});



const model = new Model(device, {

  source,

  bindings: {uHtmlTexture: htmlTexture}

});
```

For interactive 3D DOM, keep the DOM element positioned at the canvas origin and update its browser transform from the same model-view-projection matrix used to draw the textured geometry. Chrome's `canvas.getElementTransform(element, drawTransform)` maps pointer events into the transformed element. The `drawTransform` should be expressed in CSS pixels, so scale viewport coordinates by `1 / window.devicePixelRatio` when deriving it from the backing canvas size.

Chrome may throw `InvalidStateError` before the element has a cached paint record. Treat that as a transient first-frame condition and retry on later renders.

```
try {

  const transform = canvas.getElementTransform?.(panelElement, drawTransform);

  if (transform) {

    panelElement.style.transform = transform.toString();

  }

} catch (error) {

  if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') {

    throw error;

  }

}
```

Practical constraints:

* Call `HTMLTexture.isSupported(device, canvas)` before constructing UI that depends on DOM-to-texture upload. It checks the canvas `requestPaint()` method plus `device.features.has('html-in-canvas')`.
* Append the `element` directly to the `canvas`; nested source elements are rejected because Chrome requires direct canvas children for HTML-in-Canvas.
* Size the DOM element in CSS pixels and the texture in device pixels. `HTMLTexture` uses the element border box as `sourceWidth` and `sourceHeight` by default, so a 320 CSS pixel panel can upload cleanly into a 640 pixel texture on a 2x display.
* Stop propagation for pointer events handled by the DOM panel when the canvas also implements background drag or orbit controls.
* Use `autoUpdate` for DOM mutations and `observeResize` for source size changes. Manual callers can use `requestUpdate()` when they know the DOM needs a new paint.

```
import type {TextureProps} from '@luma.gl/core/api';



export type HTMLTextureProps =

  Pick<TextureProps, 'format' | 'id' | 'sampler' | 'usage'> & {

    canvas: HTMLCanvasElement;

    element: Element;

    width: number;

    height: number;

    sourceWidth?: number;

    sourceHeight?: number;

    autoUpdate?: boolean;

    observeResize?: boolean;

  };
```

`width` and `height` define the destination texture size in pixels. `sourceWidth` and `sourceHeight` define the copied source rectangle in CSS pixels and default to the DOM element border box.

## Update Guidance[​](#update-guidance "Direct link to Update Guidance")

Treat HTML-in-Canvas content like other dynamic texture data:

* request a paint when application state changes the DOM subtree
* upload during the `paint` event when the browser has a current snapshot
* avoid unconditional uploads every frame unless the UI really changes every frame
* keep DOM transforms aligned with drawn transforms so interaction and accessibility stay correct

For normal image, canvas, or video uploads that do not need DOM layout rasterization, use [`Texture.copyExternalImage()`](https://luma.gl/next/docs/api-reference/core/resources/texture.md#copyexternalimage) instead.
