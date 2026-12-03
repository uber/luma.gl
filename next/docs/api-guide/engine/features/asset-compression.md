# Compressed geometry and textures

Compressed geometry and textures reduce asset transfer size and can reduce GPU texture storage when the device supports the resulting format.

### Asset compression

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FABeautifulGame%2FglTF-Binary-KTX-ETC1S-Draco%2FABeautifulGame.glb)

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

## API[​](#api "Direct link to API")

`createScenegraphsFromGLTF()` consumes postprocessed loader output. Use `getGLTFExtensionSupport()` to inspect document capabilities and `strictExtensions: true` to reject unsupported required extensions before GPU scene creation. Compression decoding belongs to the loader; GPU texture upload belongs to the runtime adapter.

```
import {createScenegraphsFromGLTF, getGLTFExtensionSupport} from '@luma.gl/engine/gltf';



// gltf is decoded and postprocessed by @loaders.gl/scene/gltf.

for (const capability of getGLTFExtensionSupport(gltf).values()) {

  console.log(capability.extensionName, capability.supportLevel);

}

const scenegraphs = createScenegraphsFromGLTF(device, gltf, {

  strictExtensions: true

});
```

BasisU upload checks device format support. Optional unsupported formats use a fallback, while required unsupported formats fail strict checks. WebP depends on browser decoding; `EXT_texture_avif` source selection is unsupported by the installed glTF loader.

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_draco_mesh_compression`, `EXT_meshopt_compression`, and `KHR_meshopt_compression` route through loader decoding. `KHR_mesh_quantization` preserves compact vertex representations. `KHR_texture_basisu` supplies BasisU/KTX2 texture sources; WebP source selection uses `EXT_texture_webp`. The embedded sample opens the Draco/KTX2 variant of ABeautifulGame.

See [glTF materials and textures](https://luma.gl/next/docs/api-reference/gltf/gltf-materials.md), [glTF animation](https://luma.gl/next/docs/api-reference/gltf/gltf-animation.md), and the [extension support matrix](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md) for adapter details and current support limits.

[All engine features](https://luma.gl/next/docs/api-guide/engine/features.md)
