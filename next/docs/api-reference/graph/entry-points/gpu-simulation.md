# @luma.gl/graph/gpu-simulation

`gpuStepVolumetricFire` and `gpuStepSpectralOcean` contribute one simulation step to an enclosing WebGPU command graph. Pass the contribution's texture or vertex views to a render pass and compile the graph once. The existing [Tempest Ocean example](https://luma.gl/next/examples/showcase/tempest-ocean) uses the ocean contribution for its rendered surface.

The [fire simulation reference](https://luma.gl/next/docs/api-reference/experimental/volumetric-fire-simulation.md#compose-the-simulation-with-rendering) shows how to supply step options, draw the updated volume, and submit or discard both in one frame.

For particle advection and trajectory history, see the [scientific flow tracer](https://luma.gl/next/docs/api-reference/experimental/scientific-flow-tracer.md).

See the [package reference](https://luma.gl/next/docs/api-reference/graph.md) for related APIs.
