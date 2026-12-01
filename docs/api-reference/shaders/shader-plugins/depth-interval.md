# Depth interval filtering

`depthIntervalPlugin` and `multisampledDepthIntervalPlugin` are WebGPU shader plugins exported by `@luma.gl/shaders`. Use the first with a single-sample depth texture and the second with an MSAA depth texture.

Select the plugin when creating the pipeline. Both variants expose the WGSL function `filterDepthInterval(pixel, depth, coverage)`. It compares fragment depth against the bound depth texture and returns the surviving bits of the incoming coverage mask.

```ts
import {Model} from '@luma.gl/engine';
import {depthIntervalPlugin, multisampledDepthIntervalPlugin} from '@luma.gl/shaders';

const model = new Model(device, {
  source,
  plugins: [sampleCount > 1 ? multisampledDepthIntervalPlugin : depthIntervalPlugin],
  parameters: {sampleCount},
  bindings: {depthIntervalBound: depthTexture, depthIntervalCompare: compareBuffer}
});
```

Both bindings use group 1. Supply a depth texture matching the framebuffer dimensions and a 16-byte uniform buffer containing a `vec4<u32>`. Set its first component to zero to keep depths less than or equal to the bound, or nonzero to keep greater depths. Update the comparison buffer between draws to select the other side of the interval.

Pass framebuffer pixel coordinates, depth, and the host coverage mask to the helper. With a single sample, discard the fragment when the returned mask is zero. With MSAA, write the returned mask to the fragment output's `@builtin(sample_mask)` so each covered sample keeps its own comparison result.
