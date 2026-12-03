# @luma.gl/engine/materials

[`MaterialFactory`](/docs/api-reference/generated/engine/materials/classes/MaterialFactory) defines a binding schema and creates [`Material`](/docs/api-reference/generated/engine/materials/classes/Material) instances that models can share.

Explore each PBR material property with an inline example, its parameters, and texture bindings.
Create materials with `createPBRMaterial` from `@luma.gl/engine/materials`. See [PBR materials](./pbr-material.md) for factory options and resource ownership.

The optical plugins implement [refractive glass](./glass-material.md) and [reflective surfaces](./reflective-material.md).

| Capability | Pages |
| --- | --- |
| Surface color and coverage | [Base color](./base-color.mdx), [opacity](./opacity.mdx), [double-sided surfaces](./double-sided.mdx) |
| Metallic and rough surfaces | [Metallic-roughness model](./metallic-roughness.mdx), [metallic](./metallic.mdx), [roughness](./roughness.mdx) |
| Self-emission | [Emission](./emission.mdx), [emissive strength](./emissive-strength.mdx) |
| Surface detail | [Surface detail](./surface-detail.mdx), [normal mapping](./normal-mapping.mdx), [bump mapping](./bump-mapping.mdx), [ambient occlusion](./occlusion.mdx) |
| Light response | [Unlit](./unlit.mdx), [specular](./specular.mdx), [index of refraction](./index-of-refraction.mdx) |
| Layered and directional response | [Clearcoat](./clearcoat.mdx), [sheen](./sheen.mdx), [anisotropy](./anisotropy.mdx), [iridescence](./iridescence.mdx) |
| Transmission and volumes | [Transmission](./transmission.mdx), [thickness and attenuation](./volume.mdx), [dispersion](./dispersion.mdx) |
| Translucency and scattering | [Diffuse transmission](./diffuse-transmission.mdx), [volume scattering](./volume-scattering.mdx), [thin-wall scattering](./thin-wall-scattering.mdx) |
| Texture inputs and lighting | [Coordinates and transforms](./texture-coordinates.mdx), [lightmaps](./lightmaps.mdx), [environment lighting](/docs/api-reference/anari/pbr-environment) |
