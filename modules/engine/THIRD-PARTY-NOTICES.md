# Third-party notices: @luma.gl/engine

PhiloGL heritage; primitive generation is supplied by the separately installed math.gl geometry package. Historical Google TDL primitive contributions remain acknowledged in the public credits guide, rather than being described as source shipped by this package.

The [repository license](./LICENSE) retains historical project notices.
See [References and credits](https://luma.gl/docs/references-and-credits) for people, research, standards, and assets.
Separately installed dependencies retain their own licenses; this is not a transitive dependency inventory.

## PhiloGL

Nicolas Garcia Belmonte; Sencha Labs.

Source: [PhiloGL](https://github.com/senchalabs/philogl).

Revision: historical import revision unknown unless explicitly identified below. Upstream license copies supplement retained source and repository notices.

Adaptation: Historical ES6 port and subsequent engine evolution. The root LICENSE retains the 2013 Sencha notice; upstream also names the author in its 2011 notice. This is project lineage, not a claim that every engine file is copied.

Full terms: [philogl](./licenses/philogl.txt).
## Arrow interoperability

Apache Arrow and GeoArrow provide format and interoperability foundations. The separately installed apache-arrow dependency retains its Apache-2.0 license.

The [repository license](./LICENSE) retains historical project notices.
See [References and credits](https://luma.gl/docs/references-and-credits) for people, research, standards, and assets.
These notices accompany the engine package.
Separately installed dependencies retain their own licenses.
## Effects

Classic image filters derive from Evan Wallace’s glfx.js; LICENSE also retains three.js postprocessing attribution. FXAA comes through NVIDIA and Cesium.

The [repository license](./LICENSE) retains historical project notices.
See [References and credits](https://luma.gl/docs/references-and-credits) for people, research, standards, and assets.
Separately installed dependencies retain their own licenses; this is not a transitive dependency inventory.

## glfx.js

Copyright (C) 2011 by Evan Wallace.

Source: [glfx.js](https://github.com/evanw/glfx.js).

Revision: historical import revision unknown unless explicitly identified below. Upstream license copies supplement retained source and repository notices.

Adaptation: Classic adjustment, blur, artistic, and warp filters are adapted to ShaderPass, GLSL, and WGSL. The image-processing documentation identifies glfx.js; newer effects may be independently authored.

Full terms: [glfx](./licenses/glfx.txt).

## three.js postprocessing

three.js authors; historical Copyright 2010-2018 retained in LICENSE.

Source: [three.js postprocessing](https://github.com/mrdoob/three.js).

Revision: historical import revision unknown unless explicitly identified below. Upstream license copies supplement retained source and repository notices.

Adaptation: Historical postprocessing adaptations recorded by the repository LICENSE; exact original file mapping is unknown.

Full terms: [three](./licenses/three.txt).

## FXAA via Cesium

NVIDIA CORPORATION; Cesium Contributors.

Source: [FXAA via Cesium](https://github.com/CesiumGS/cesium/tree/1.40).

Revision: historical import revision unknown unless explicitly identified below. Upstream license copies supplement retained source and repository notices.

Adaptation: src/effects/passes/postprocessing/fxaa/fxaa.ts records sampling, alpha, and luminance modifications. Cesium 1.40 is a license reference, not an asserted import version. NVIDIA FXAA 3.11 BSD and Cesium Apache-2.0 terms are retained separately.

Full terms: [cesium](./licenses/cesium.txt).

## NVIDIA FXAA 3.11

Copyright (c) 2014-2015, NVIDIA CORPORATION. All rights reserved..

Source: [NVIDIA FXAA 3.11](https://github.com/NVIDIAGameWorks/GraphicsSamples/blob/master/samples/es3-kepler/FXAA/FXAA3_11.h).

Revision: historical import revision unknown unless explicitly identified below. Upstream license copies supplement retained source and repository notices.

Adaptation: See FXAA via Cesium. The full NVIDIA notice is extracted from the retained source comment.

Full terms: [nvidia-fxaa](./licenses/nvidia-fxaa.txt).
## glTF

glTF interpretation follows Khronos specifications. Fixture provenance, licenses, revisions, and transformations are documented at modules/engine/test/gltf/data/README.md in the repository; test fixtures are not shipped by this package.

The [repository license](./LICENSE) retains historical project notices.
See [References and credits](https://luma.gl/docs/references-and-credits) for people, research, standards, and assets.
Separately installed dependencies retain their own licenses; this is not a transitive dependency inventory.



## gltf-loader-ts schema types

Copyright (c) 2018 Benjamin Wasty.

Source: [gltf-loader-ts](https://github.com/bwasty/gltf-loader-ts). Historical import revision unknown; the source was previously maintained through loaders.gl and moved into luma.gl.

Affected files: src/gltf/types/gltf-json-schema.ts and src/gltf/types/gltf-postprocessed-schema.ts. Types are adapted for luma.gl’s glTF extensions, parser output, and strict TypeScript APIs.

Full terms: [MIT license](./licenses/gltf-loader-ts.txt).
## Splats

Gaussian-splat rendering with Spark RAD opacity/support behavior adapted from World Labs.

The [repository license](./LICENSE) retains historical project notices.
See [References and credits](https://luma.gl/docs/references-and-credits) for people, research, standards, and assets.
These notices accompany the engine package.
Separately installed dependencies retain their own licenses.

## Spark

Copyright © 2025 WORLD LABS TECHNOLOGIES, INC..

Source: [Spark](https://github.com/sparkjsdev/spark/blob/main/src/shaders/splatVertex.glsl).

Revision: historical import revision unknown unless identified below.

Adaptation: src/splats/splat-rad-hierarchy.ts and src/splats/gpu-paged-splat-shaders.ts adapt RAD opacity/support behavior for luma.gl paging and shaders.

Full terms: [spark](./licenses/spark.txt).
## Text

Text paths, extrusion, and font loading adapted from three.js; browser atlas utilities adapted from deck.gl. Font data has its own retained terms.

The [repository license](./LICENSE) retains historical project notices.
See [References and credits](https://luma.gl/docs/references-and-credits) for people, research, standards, and assets.
These notices accompany the published text package and local distributions.
Separately installed dependencies retain their own licenses.

## three.js text utilities

three.js authors.

Source: [three.js text utilities](https://github.com/mrdoob/three.js).

Revision: historical import revision unknown unless identified below.

Adaptation: src/text/text-3d paths, curves, shapes, FontLoader, TextGeometry, and ExtrudeGeometry adapted to TypeScript and luma.gl geometry; src/text/fonts/typeface-font-data.ts and helvetiker.ts retain three.js data lineage.

Full terms: [three](./licenses/three.txt).

## deck.gl text atlas

Vis.gl contributors.

Source: [deck.gl text atlas](https://github.com/visgl/deck.gl).

Revision: historical import revision unknown unless identified below.

Adaptation: src/text/fonts/atlas/browser-font-atlas.ts and text-utils.ts adapt browser font atlas and text utilities.

Full terms: [deck](./licenses/deck.txt).

## Helvetiker / MgOpen

Copyright (c) 2004 by MAGENTA Ltd. All Rights Reserved..

Source: [Helvetiker / MgOpen](https://github.com/mrdoob/three.js/blob/master/examples/fonts/helvetiker_regular.typeface.json).

Revision: historical import revision unknown unless identified below.

Adaptation: src/text/fonts/helvetiker.ts packages font data as TypeScript. Metadata identifies version 1.00, 2004 initial release. The embedded original font terms are reproduced separately from the code license.

Full terms: [magenta-font](./licenses/magenta-font.txt).

## Linearly Transformed Cosines fit data

Copyright (c) 2017, Eric Heitz, Jonathan Dupuy, Stephen Hill and David Neubelt.

Source: [selfshadow/ltc_code fit/results/ltc.js](https://github.com/selfshadow/ltc_code/blob/31e5e96b54f98f33098f8503003119ba2231a1c6/fit/results/ltc.js),
pinned to commit `31e5e96b54f98f33098f8503003119ba2231a1c6`.
The GGX fit tables are embedded in `src/lighting/ltc-data.ts`
as TypeScript arrays for area-light shading.

Required paper reference: **Real-Time Polygonal-Light Shading with Linearly
Transformed Cosines**, Eric Heitz, Jonathan Dupuy, Stephen Hill and David Neubelt,
ACM Transactions on Graphics (Proceedings of ACM SIGGRAPH 2016), 35(4), 2016.
[Project page](https://eheitzresearch.wordpress.com/415-2/).

Full terms: [LicenseRef-LTC and paper citation](./src/lighting/LTC-LICENSE.txt).

## deck.gl-community glyph utilities

Copyright (c) 2020 vis.gl a Series of LF Projects, LLC. Glyph range utilities from [deck.gl-community](https://github.com/visgl/deck.gl-community) were adapted for engine font loading and atlas construction. Historical import revision unknown. Full terms: [deck.gl-community MIT license](./licenses/deck-community.txt).

## CORTAO

`src/lighting/cortao/` contains a port of CORTAO (Circular Occluder Ray-Traced Ambient Occlusion) by
Daniel Isheden.

- The shaders and the occluder lookup table generator are adapted from the CORTAO reference
  implementation: https://github.com/theagentd/CORTAO
- The default parameters follow the Carbon Engine version of CORTAO:
  https://github.com/carbonengine/CORTAO

Both projects use the MIT License. Their notices follow.

### CORTAO reference implementation

```
MIT License

Copyright (c) 2026 Daniel Isheden

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## CORTAO for the Carbon Engine

```
MIT License

Copyright (c) 2026 Fenris Creations

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```


## FSR 2 temporal upscaling

AMD FidelityFX FSR2 v2.2.1 (MIT license).

Source: [FidelityFX FSR2](https://github.com/GPUOpen-Effects/FidelityFX-FSR2).

Revision: [v2.2.1](https://github.com/GPUOpen-Effects/FidelityFX-FSR2/releases/tag/v2.2.1).

Adaptation: `src/effects/temporal-upscale` is an independently authored implementation
inspired by FSR 2's dilation, reprojection, rectification, accumulation and RCAS
sharpening structure and jitter phase rule. No upstream shader source is copied.
The bounded contrast-adaptive sharpening weights are independently derived, not
an implementation of the upstream RCAS coefficients. This is architectural credit,
not a claim of feature or image-quality parity.

Upstream terms: [AMD MIT license](https://github.com/GPUOpen-Effects/FidelityFX-FSR2/blob/master/LICENSE.txt).

### Subpixel Morphological Antialiasing

Jorge Jimenez, Jose I. Echevarria, Belen Masia, Fernando Navarro, and Diego Gutierrez.
The SMAA shader adapts the orthogonal 1× Medium path from [SMAA.hlsl](https://github.com/iryoku/smaa/blob/master/SMAA.hlsl).
The postprocessing example's raw lookup textures are the upstream AreaTex and SearchTex byte arrays.
See [upstream terms](./licenses/smaa.txt).
