# OrbitControls

[Workflow](https://luma.gl/next/docs/api-guide/engine/interactivity.md)[OrbitControls](https://luma.gl/next/docs/api-reference/engine/orbit-controls.md)[PickingManager](https://luma.gl/next/docs/api-reference/engine/picking-manager.md)

`OrbitControls` adds pointer-driven orbiting, optional two-finger camera roll, wheel and pinch zoom, optional panning, automatic orbiting, and configurable camera bounds to an HTML canvas. The controls maintain a camera position and up direction around a target without depending on a specific renderer, scene graph, or GPU backend.

## Usage[​](#usage "Direct link to Usage")

```
import {OrbitControls} from '@luma.gl/engine/api';

import {Matrix4} from '@math.gl/core/matrix';



const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;

const controls = new OrbitControls(canvas, {

  target: [0, 1, 0],

  distance: 8,

  minDistance: 2,

  maxDistance: 24,

  pitch: 0.35,

  autoRotate: true,

  autoRotateSpeed: 0.2

});

const viewMatrix = new Matrix4();



function render(timeMilliseconds: number): void {

  controls.update(timeMilliseconds);



  viewMatrix.lookAt({

    eye: controls.getEyePosition(),

    center: controls.props.target,

    up: controls.getUpDirection()

  });



  // Use viewMatrix to draw the current animation frame.

  requestAnimationFrame(render);

}



requestAnimationFrame(render);
```

Call `controls.destroy()` when the canvas or its owning application is removed.

## Types[​](#types "Direct link to Types")

### `OrbitPosition`[​](#orbitposition "Direct link to orbitposition")

```
type OrbitPosition = [number, number, number];
```

A three-component world-space position. `OrbitControls` copies configured targets, so mutating the original target array does not move the orbit center.

### `OrbitControlsProps`[​](#orbitcontrolsprops "Direct link to orbitcontrolsprops")

```
type OrbitControlsProps = {

  target?: Readonly<OrbitPosition>;

  distance?: number;

  yaw?: number;

  pitch?: number;

  roll?: number;

  minDistance?: number;

  maxDistance?: number;

  minPitch?: number;

  maxPitch?: number;

  rotateSpeed?: number;

  pitchSpeed?: number;

  zoomSpeed?: number;

  enabled?: boolean;

  enableRotate?: boolean;

  enableZoom?: boolean;

  enablePan?: boolean;

  panModifier?: 'shift' | 'meta' | 'ctrl' | 'alt';

  panSpeed?: number;

  autoRotate?: boolean;

  autoRotateSpeed?: number;

  onInteractionStart?: () => void;

};
```

| Property             | Default               | Description                                                                                                                                 |
| -------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `target`             | `[0, 0, 0]`           | World-space point around which the camera rotates.                                                                                          |
| `distance`           | `10`                  | Initial distance from the orbit target, in world-space units.                                                                               |
| `yaw`                | `0`                   | Initial horizontal orbit angle in radians.                                                                                                  |
| `pitch`              | `0.25`                | Initial vertical orbit angle in radians.                                                                                                    |
| `roll`               | `0`                   | Initial rotation of the camera up axis around the viewing direction, in radians.                                                            |
| `minDistance`        | `1`                   | Minimum distance from the target.                                                                                                           |
| `maxDistance`        | `100`                 | Maximum distance from the target.                                                                                                           |
| `minPitch`           | `-Math.PI / 2 + 0.01` | Lowest allowed pitch angle in radians.                                                                                                      |
| `maxPitch`           | `Math.PI / 2 - 0.01`  | Highest allowed pitch angle in radians.                                                                                                     |
| `rotateSpeed`        | `0.006`               | Horizontal rotation applied per CSS pixel of pointer movement, in radians.                                                                  |
| `pitchSpeed`         | `rotateSpeed`         | Optional vertical rotation applied per CSS pixel. Negative values invert the vertical drag direction.                                       |
| `zoomSpeed`          | `0.001`               | Exponential wheel-zoom sensitivity.                                                                                                         |
| `enabled`            | `true`                | Whether pointer, touch, wheel, and automatic camera interactions are active.                                                                |
| `enableRotate`       | `false`               | Whether a two-finger twist can rotate the camera up axis. Orbiting remains enabled when this is `false`.                                    |
| `enableZoom`         | `true`                | Whether mouse-wheel and two-finger pinch gestures can change the camera distance.                                                           |
| `enablePan`          | `false`               | Whether modifier-dragging and two-finger touch movement can pan the orbit target.                                                           |
| `panModifier`        | `'shift'`             | Mouse pan modifier: `'shift'`, `'meta'` (Command on macOS), `'ctrl'`, or `'alt'`.                                                           |
| `panSpeed`           | `0.0018`              | Target movement per CSS pixel, scaled by the current camera distance.                                                                       |
| `autoRotate`         | `false`               | Whether `update()` automatically advances the horizontal angle.                                                                             |
| `autoRotateSpeed`    | `0.1`                 | Automatic horizontal rotation speed in radians per second.                                                                                  |
| `onInteractionStart` | `undefined`           | Optional callback invoked when a pointer, touch, or wheel interaction begins. Adding a second finger does not start a separate interaction. |

## Properties[​](#properties "Direct link to Properties")

### `canvas: HTMLCanvasElement`[​](#canvas-htmlcanvaselement "Direct link to canvas-htmlcanvaselement")

The canvas receiving pointer and wheel events.

### `props`[​](#props "Direct link to props")

The resolved orbit configuration. Defaults are filled in when controls are created. Read `props.target` when constructing a camera view matrix; call `setProps()` to update configuration and apply new camera values consistently.

### `yaw: number`[​](#yaw-number "Direct link to yaw-number")

Current horizontal orbit angle in radians. Applications can read or adjust this value directly between frames.

### `pitch: number`[​](#pitch-number "Direct link to pitch-number")

Current vertical orbit angle in radians. Pointer interaction and `setProps()` clamp this value between `minPitch` and `maxPitch`.

### `roll: number`[​](#roll-number "Direct link to roll-number")

Current rotation of the camera up axis around its viewing direction, in radians. Two-finger twist gestures update this value when `enableRotate` is enabled.

### `distance: number`[​](#distance-number "Direct link to distance-number")

Current world-space distance from the target. Wheel gestures, pinch gestures, and `setProps()` clamp this value between `minDistance` and `maxDistance`.

## Methods[​](#methods "Direct link to Methods")

### `constructor(canvas: HTMLCanvasElement, props?: OrbitControlsProps)`[​](#constructorcanvas-htmlcanvaselement-props-orbitcontrolsprops "Direct link to constructorcanvas-htmlcanvaselement-props-orbitcontrolsprops")

Creates controls for `canvas`, attaches pointer and wheel listeners, clamps the initial pitch and distance, and sets the canvas cursor and `touch-action` style for orbit gestures.

`canvas` must be a real HTML canvas or an equivalent object implementing DOM pointer-event methods. An `OffscreenCanvas` does not provide the necessary interaction APIs.

### `update(timeMilliseconds: number): void`[​](#updatetimemilliseconds-number-void "Direct link to updatetimemilliseconds-number-void")

Advances automatic rotation using an absolute animation-frame timestamp in **milliseconds**. Call once per frame before reading `getEyePosition()`.

* The first call records the initial timestamp without changing the angle.
* Automatic rotation is paused while one or more pointers are interacting with the canvas.
* Rotation resumes from the manually adjusted angle after the pointer is released.
* Elapsed time is clamped to 100 milliseconds to avoid large camera jumps after an inactive tab or stalled frame.
* Backward timestamps do not reverse the orbit.

```
function onAnimationFrame(timeMilliseconds: number): void {

  controls.update(timeMilliseconds);

  const cameraPosition = controls.getEyePosition();



  drawFrame(cameraPosition);

}
```

### `getEyePosition(): OrbitPosition`[​](#geteyeposition-orbitposition "Direct link to geteyeposition-orbitposition")

Returns the current world-space camera position computed from `target`, `yaw`, `pitch`, and `distance`.

At `yaw: 0` and `pitch: 0`, the camera is positioned on the positive Z side of its target. Positive pitch moves the camera upward.

### `getUpDirection(): OrbitPosition`[​](#getupdirection-orbitposition "Direct link to getupdirection-orbitposition")

Returns the normalized camera up direction derived from the current yaw, pitch, and roll. Pass this value as the `up` direction when building a view matrix so two-finger rotation is visible.

### `setProps(props: OrbitControlsProps): void`[​](#setpropsprops-orbitcontrolsprops-void "Direct link to setpropsprops-orbitcontrolsprops-void")

Updates the orbit configuration without replacing the controls or reattaching event listeners.

Specified camera values are applied immediately. If pitch or distance limits change, existing values are clamped to the new limits. An updated target is copied rather than retained by reference.

```
controls.setProps({

  target: sceneBounds.center,

  distance: sceneBounds.radius * 2,

  minDistance: sceneBounds.radius * 0.25,

  maxDistance: sceneBounds.radius * 8

});
```

Changing `yaw`, `pitch`, `roll`, or `distance` through `setProps()` also updates the configured camera pose used by `reset()`.

### `setAutoRotate(autoRotate: boolean): void`[​](#setautorotateautorotate-boolean-void "Direct link to setautorotateautorotate-boolean-void")

Enables or disables automatic rotation without resetting the current angle.

```
controls.setAutoRotate(false);
```

### `reset(): void`[​](#reset-void "Direct link to reset-void")

Restores the configured yaw, pitch, roll, and distance. The restored pitch and distance respect the current configured bounds.

### `destroy(): void`[​](#destroy-void "Direct link to destroy-void")

Removes all pointer and wheel listeners, releases active pointer capture, and restores the canvas cursor and `touch-action` styles that existed before construction.

## Interaction behavior[​](#interaction-behavior "Direct link to Interaction behavior")

* Drag with the primary mouse button, one touch pointer, or a pen pointer to orbit the target.
* Scroll the wheel to zoom. Wheel deltas are bounded before applying exponential zoom so large trackpad or mouse events cannot produce an excessive distance jump.
* Pinch two touch points apart to zoom in or together to zoom out. Pinch distance respects the same configured bounds as wheel zoom.
* Set `enableRotate: true` to twist two touch points and roll the camera up axis around the viewing direction. Rotation uses the shortest change in touch angle when the gesture crosses the `-pi`/`pi` boundary. Single-pointer yaw and pitch orbiting remain available regardless of this option.
* Set `enablePan: true` to pan with Shift-dragging (or `panModifier: 'meta'` for Command-dragging) or by moving the midpoint of a two-finger touch gesture.
* Pointer capture keeps every active touch or pointer associated with the canvas, even outside its bounds.
* Releasing one finger resumes one-pointer orbiting without a positional jump; `pointercancel`, disabling controls, and `destroy()` release the relevant captures.
* The controls compute camera coordinates only; rendering, camera projection, matrix updates, and redraw scheduling remain the application's responsibility.
