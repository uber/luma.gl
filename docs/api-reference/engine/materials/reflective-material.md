import {ExperimentalDocsTabs} from '@site/src/components/docs/experimental-docs-tabs';

import {PacketSprayingExample} from '@site/src/examples';
import {ClientOnlyLiveExample} from '@site/src/components/docs/client-only-live-example';

# Reflective Material

<ExperimentalDocsTabs active="reflective-material" />

`reflectiveMaterial` is a lightweight cross-backend shader module for glossy surfaces. It combines
Fresnel-weighted environment reflection with roughness-adjusted key and fill highlights, without
requiring the captured scene-color texture used by `glassMaterial`.

<figure className="material-example">
<ClientOnlyLiveExample>
  <PacketSprayingExample title="Reflective material" embedded showStats={false} />
</ClientOnlyLiveExample>
<figcaption>Orbit the network to see highlights move across its reflective surfaces.</figcaption>
</figure>

## Configuration

```ts
import {Model, ShaderInputs} from '@luma.gl/engine/api';
import {reflectiveMaterial, reflectiveMaterialPlugin} from '@luma.gl/engine/materials';

const shaderInputs = new ShaderInputs({reflectiveMaterial});

shaderInputs.setProps({
  reflectiveMaterial: {
    roughness: 0.45,
    reflectionStrength: 0.3,
    specularStrength: 0.35,
    opacityScale: 0.6
  }
});

const model = new Model(device, {
  source: reflectiveShader,
  plugins: [reflectiveMaterialPlugin],
  shaderInputs,
  geometry
});
```

## Parameters

<div id="material-parameter-table">

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `roughness` | `number` | `0.62` | Surface roughness between zero and one. |
| `reflectionStrength` | `number` | `0.32` | Intensity of Fresnel-weighted environment reflection. |
| `specularStrength` | `number` | `0.42` | Intensity of key and fill highlights. |
| `opacityScale` | `number` | `1` | Multiplier applied to the incoming surface opacity. |

</div>

## Shader helper

```wgsl
fn reflectiveMaterial_getColor(
  normal: vec3<f32>,
  worldPosition: vec3<f32>,
  baseColor: vec4<f32>,
  cameraPosition: vec3<f32>
) -> vec4<f32>
```

GLSL exposes the equivalent `vec4 reflectiveMaterial_getColor(...)` function. Install
`reflectiveMaterialPlugin` when creating the model so the helper and shared optical-lighting
dependency are present in the assembled shader.

Install `opticalPointLightsPlugin` as well and call
`reflectiveMaterial_getIlluminatedColor(...)` to add bounded world-space point lights. Its
arguments match `reflectiveMaterial_getColor(...)`, and the original helper retains its existing
behavior when dynamic local lighting is unnecessary.

## Remarks

- Reflections follow the view direction as the camera moves. Output opacity is clamped to the range 0–1.
- For refractive surfaces and transparency composition, see
[`glassMaterial`](/docs/api-reference/engine/materials/glass-material) and
[Glass Effects](/docs/api-guide/shaders/glass-effects).
