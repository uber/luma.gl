# Shared sampling and history for effects

This experiment isolates sample choice and history acceptance in four analytic proxy signals. It compares independent hashed noise, a translated 2D blue-noise tile, and scalar spatiotemporal blue noise (STBN) at the same one-sample-per-pixel budget. It also compares depth-gated accumulation with accumulation that reduces history weight on a known, same-depth lighting change.

## Current effect paths

| Effect | Sampling in luma.gl | History in luma.gl | First candidate to evaluate on the GPU |
| --- | --- | --- | --- |
| GTAO | Per-pixel, frame-dependent hash rotates horizon slices and offsets radial samples. | Motion reprojection, depth rejection, and neighborhood visibility clipping. | Use independent values for rotation and radial offset. Include XeGTAO's Hilbert/R2 baseline. |
| SSR | One frame-dependent hash drives the roughness cone angle and ray-step offset. | Motion or camera reprojection, depth rejection, and reflection visibility and neighborhood clipping. | Decouple direction and step jitter. Compare precomputed vector STBN for direction plus a scalar step offset. |
| Contact shadows | WGSL and GLSL hash the pixel and frame to jitter the screen-space trace. | Spatial bilateral filtering. The shadow-map filter is a separate texture-comparison path. | Compare scalar STBN in the trace without requiring new history. For temporal comparison, account for moving lights and blockers even when receiver depth is unchanged. |
| Clustered volumetrics | A per-pixel hash offsets the integration steps along the ray. | Retained radiance/transmittance and linear depth, with depth rejection and neighborhood clipping. | Compare frame-indexed scalar STBN for integration. Measure response to pulsing or moving lights and changes in density. |

The [STBN paper](https://research.nvidia.com/publication/2022-07_spatiotemporal-blue-noise-masks) motivates point-sampled spatial tiles with an explicit temporal slice. The [XeGTAO implementation](https://github.com/GameTechDev/XeGTAO) gives a useful procedural AO comparison. [Filter-adapted spatiotemporal sampling](https://jcgt.org/published/0014/01/08/) is another candidate if the actual reconstruction filter is known.

## Results on analytic signals

Each run covers a 64 × 64 region and three 32-frame phases. A static foreground rectangle moves one pixel per frame during the second phase. The third phase holds geometry still and darkens the light abruptly. A closed-form integral supplies the target for each pixel. The accumulator uses the exact integer reprojection where depth agrees and a history weight of 0.875. The reactive variant reduces the weight on the first frame after the lighting change. It has access to the known lighting change in this fixture.

| Signal | Pixel RMSE, static (hash / shifted 2D / STBN) | Pixel RMSE, moving (hash / shifted 2D / STBN) | First four frames after light change, MAE (STBN depth / STBN reactive) |
| --- | --- | --- | --- |
| AO visibility | 0.19511 / 0.19552 / 0.16344 | 0.13790 / 0.13907 / 0.10581 | 0.06044 / 0.06044 |
| Reflection | 0.14169 / 0.14050 / 0.12095 | 0.10164 / 0.10145 / 0.07701 | 0.17878 / 0.04849 |
| Shadow visibility | 0.19511 / 0.19552 / 0.16344 | 0.13790 / 0.13907 / 0.10581 | 0.35948 / 0.16514 |
| Volume integral | 0.06133 / 0.06082 / 0.04956 | 0.04449 / 0.04449 / 0.03076 | 0.39785 / 0.04968 |

STBN lowered pixel RMSE in these runs. It also slightly increased reprojected frame-to-frame error differences relative to hashing, and the shifted 2D tile had slightly lower moving block RMSE for reflections (0.00708 versus 0.00726). The AO and shadow proxies use the same binary estimator until the lighting change, so their static and motion metrics coincide. Depth confidence alone left a long-lived bias after a same-depth lighting change. The reactive experiment measures the value of a perfect change signal and leaves the implementation and cost of deriving that signal open.

The harness emits pixel RMSE, RMSE of the mean error in each 8 × 8 block, RMS frame-to-frame change in reprojected error, and mean absolute error over the first four frames of each phase. These proxies omit renderer-specific sampling distributions, neighborhood clipping, fractional reprojection, denoising, and GPU cost.

## Reproduce

Use the published scalar slices from [NVIDIA's STBN reference implementation](https://github.com/NVIDIA-RTX/STBN/tree/48b2839e4d8b7f0202ac72c6b0ae720d235a5b8b). The following conversion needs Python with Pillow. It concatenates the raw red channel in numeric slice order without color conversion or resampling.

```sh
curl -fL https://raw.githubusercontent.com/NVIDIA-RTX/STBN/48b2839e4d8b7f0202ac72c6b0ae720d235a5b8b/Assets/STBN.zip -o /tmp/stbn.zip
python3 - <<'PY'
from io import BytesIO
from zipfile import ZipFile
from PIL import Image

with ZipFile('/tmp/stbn.zip') as archive, open('/tmp/stbn.r8', 'wb') as output:
    for frame in range(64):
        name = f'STBN/stbn_scalar_2Dx1Dx1D_128x128x64x1_{frame}.png'
        with Image.open(BytesIO(archive.read(name))) as image:
            output.write(image.getchannel(0).tobytes())
PY
node scripts/effects/evaluate-sampling-history.mjs /tmp/stbn.r8 128 128 64
```

The raw mask SHA-256 is `51f52f21e5578384585050390821a0a486dcb81e11a716fa7b92fbb6515ba852`.

## Follow-through in the renderer

A GPU prototype can share a borrowed `texture_2d_array` view in WebGPU and a nearest-sampled array or atlas in WebGL. Fetch integer texels with `textureLoad` or `texelFetch` using pixel coordinates in the effect's own render extent. Wrap the spatial coordinates and frame index by the mask dimensions. Give each estimator independent dimensions or sequences where correlations matter. Wire frame index through the existing frame uniforms. Keep the procedural path when no mask is supplied.

Keep reset, UV bounds, and depth rejection common across temporal effects. Allow each effect to modulate the remaining history weight with the evidence it has. AO can use surface agreement. SSR can also use hit depth and roughness or reflection confidence. Contact shadows can use light or blocker change when available. Volumetrics can use changes in extinction, transmittance, or lighting. Capture per-effect rejection and effective weight as debug outputs.

Compare against the procedural path in real scenes at static and moving cameras, with abrupt cuts, disocclusions, roughness edges, moving lights and occluders, and volume density changes. Keep resolution, sample count, denoiser, and history length fixed. Compare with converged references and record temporal errors and GPU timings before changing defaults.
