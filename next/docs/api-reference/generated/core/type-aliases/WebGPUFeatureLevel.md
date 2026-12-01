# Type Alias: WebGPUFeatureLevel

> **WebGPUFeatureLevel** = `"core"` | `"core-max"` | `"compatibility"` | `"compatibility-max"` | `"best-available"`

Defined in: [modules/core/src/api/adapter/device.ts:92](https://github.com/visgl/luma.gl/blob/master/modules/core/src/api/adapter/device.ts#L92)

WebGPU feature/limit profile requested during device creation.

* `'core'` requests the portable WebGPU core profile.
* `'core-max'` requests every adapter feature and supported limit that luma.gl can forward.
* `'compatibility'` requests WebGPU compatibility mode.
* `'compatibility-max'` requests adapter features and limits while staying in compatibility mode.
* `'best-available'` requests compatibility mode, then upgrades to core when available.
