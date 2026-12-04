# Upgrading

## Engine imports[​](#engine-imports "Direct link to Engine imports")

Import controls, HTML textures, packed-pixel decoders, and GPU table adapters from `@luma.gl/engine/api`. This replaces `/experimental-controls`, `/controls`, `/experimental-textures`, and `/tables`.

Use `@luma.gl/engine/gltf/physics` in place of `@luma.gl/engine/gltf-physics`. Replace `/experimental-materials` with `/materials` and `/experimental-webxr` with `/webxr`.

Import `Material`, `MaterialFactory`, the PBR material factories, and their types from `@luma.gl/engine/materials`. This replaces their previous imports from the Engine root, `@luma.gl/engine/api`, `@luma.gl/engine/lighting`, and `@luma.gl/anari`.

Import splat training from `@luma.gl/engine/splats/training` and its COLMAP adapter from `@luma.gl/engine/splats/training/colmap`. These replace the former `/splat-training` paths.

## Upgrading to v10.0[​](#upgrading-to-v100 "Direct link to Upgrading to v10.0")

Update the luma.gl packages together and regenerate your lockfile. Most v9 applications should start with their imports.

### Update package imports[​](#update-package-imports "Direct link to Update package imports")

| v9 package                          | v10 entry point                                                                                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@luma.gl/core`                     | `@luma.gl/core/api` for portable GPU imports. The package root forwards them and is deprecated.                                                                  |
| `@luma.gl/engine`                   | `@luma.gl/engine/api` for rendering and animation playback, and `@luma.gl/engine/scenegraph` for scene nodes and controllers. The deprecated root forwards both. |
| `@luma.gl/webgl`, `@luma.gl/webgpu` | `@luma.gl/core/webgl`, `@luma.gl/core/webgpu`                                                                                                                    |
| `@luma.gl/constants`                | `@luma.gl/core/webgl-constants`                                                                                                                                  |
| `@luma.gl/webgl/debug`              | `@luma.gl/core/webgl-debug`                                                                                                                                      |
| `@luma.gl/shadertools`              | `@luma.gl/shaders`                                                                                                                                               |
| `@luma.gl/effects`                  | `@luma.gl/engine/effects`                                                                                                                                        |
| `@luma.gl/gltf`                     | `@luma.gl/engine/gltf`                                                                                                                                           |
| `@luma.gl/splats`                   | `@luma.gl/engine/splats`                                                                                                                                         |
| `@luma.gl/text`                     | `@luma.gl/engine/text`                                                                                                                                           |
| `@luma.gl/arrow`                    | `@luma.gl/graph/arrow` for GPU data and `@luma.gl/engine/arrow` for rendering adapters                                                                           |
| `@luma.gl/test-utils`               | `@luma.gl/core/test-utils`                                                                                                                                       |
| `@luma.gl/gpgpu`                    | [Graph](https://luma.gl/next/docs/api-reference/graph.md) for GPU operations and Engine for model integration                                               |

Use the [package index](https://luma.gl/next/docs/packages.md) to find APIs formerly imported from `@luma.gl/experimental`. Scene rendering moved into `@luma.gl/anari`.

If you used the earlier engine text entry points, change `@luma.gl/engine/text-3d` to `@luma.gl/engine/text/3d`, `@luma.gl/engine/text-fonts` to `@luma.gl/engine/text/fonts`, and `@luma.gl/engine/text-experimental` to `@luma.gl/engine/text/experimental`. Move `TextRenderer`, `GPUTextResources`, and their GPU data and prop types from `@luma.gl/engine/text` to `@luma.gl/engine/text/2d`. Font preparation and layout stay at `@luma.gl/engine/text`.

### Migrate fullscreen effects[​](#migrate-fullscreen-effects "Direct link to Migrate fullscreen effects")

Replace `ShaderPassRenderer` with `EffectRenderer` from `@luma.gl/engine`. Pass built-in effects from `@luma.gl/engine/effects` as `{effect, options}`. For custom effects, declare intermediate textures in `resources` and draws in `passes`. See the [effects guide](https://luma.gl/next/docs/api-guide/engine/declarative-effects.md).

### Check backend-specific code[​](#check-backend-specific-code "Direct link to Check backend-specific code")

* **WebGL draws.** `firstIndex` is measured in index elements. Divide an old byte offset by the index element size. Use `firstVertex` for non-indexed draws.
* **WebGPU devices.** Request `featureLevel: 'core-max'` in place of `'max'` and update comparisons with `device.info.featureLevel`.
* **Custom shaders.** Pass a `GLSLShaderAssembler` or `WGSLShaderAssembler` as `shaderAssembler` when sharing hooks or modules.
* **Borrowed WebGL contexts.** Destroying an owned device requests context loss. Use `ownsHandle: false` if the context must outlive the device.
* The PBR shaders sample the base color, normal, and metallic-roughness textures only when `baseColorMapEnabled`, `normalMapEnabled`, and `metallicRoughnessMapEnabled` are set; these `pbrMaterial` uniforms default to `false`. Code that defines `HAS_BASECOLORMAP`, `HAS_NORMALMAP`, or `HAS_METALROUGHNESSMAP` and binds the texture itself must also set the matching flag. Materials from the glTF parser, `createPBRMaterial()`, and `@luma.gl/anari` already set them from their bindings.

## Upgrading to v9.4[​](#upgrading-to-v94 "Direct link to Upgrading to v9.4")

Review any custom shader injection hooks and the rendering options documented in the [v9.4.2 guide](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/upgrade-guide.md#upgrading-to-v94).

## Upgrading to v9.3[​](#upgrading-to-v93 "Direct link to Upgrading to v9.3")

Review shader type layout and portability changes in the [v9.4.2 guide](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/upgrade-guide.md#upgrading-to-v93).

## Upgrading to v9.2[​](#upgrading-to-v92 "Direct link to Upgrading to v9.2")

See the [v9.4.2 guide](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/upgrade-guide.md#upgrading-to-v92) for device, resource, and rendering API changes.

## Upgrading to v9.1[​](#upgrading-to-v91 "Direct link to Upgrading to v9.1")

See the [v9.4.2 guide](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/upgrade-guide.md#upgrading-to-v91) for resource and canvas defaults.

## Upgrading to v9.0[​](#upgrading-to-v90 "Direct link to Upgrading to v9.0")

Follow the [archived v9 Porting Guide](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/porting-guide.md) to move from v8 to the device API.

## Upgrading to v8 and earlier releases[​](#upgrading-to-v8-and-earlier-releases "Direct link to Upgrading to v8 and earlier releases")

[v8.5](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v85) · [v8.0](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v80) · [v7.3](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v73) · [v7.0](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v70) · [v6.0](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v60) · [v5.3](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v53) · [v5.2](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v52) · [v5.0](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v50) · [v4.0](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v40) · [v3.0](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-upgrade-guide.md#upgrading-to-v30)
