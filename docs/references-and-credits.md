# Attribution

luma.gl grows from the work of many people: library authors, graphics researchers,
standards contributors, artists, educators, and the developers who maintain the
web graphics ecosystem. We are grateful for the code, ideas, tools, and freely
available examples that make this project possible.

This guide distinguishes adapted source, research implemented independently,
inspiration, standards compatibility, and separately installed dependencies.
The package notices contain redistribution terms; the acknowledgments here also
recognize contributions that go beyond license requirements.

Full terms are recorded in the [repository license](https://github.com/visgl/luma.gl/blob/master/LICENSE), source headers, and package notices.

## Origins and community

luma.gl began as an ES6 port of **Nicolas Garcia Belmonte's PhiloGL**, developed at
**Sencha Labs**. Our [v1 release history](https://github.com/visgl/luma.gl/blob/v9.4.2/docs/legacy/legacy-whats-new.md#version-10)
records that origin, and the repository license retains Sencha's notice.
PhiloGL's approachable WebGL abstractions and examples provided a foundation for
the project. We thank Nicolas and the PhiloGL contributors for making that work
available.

**Uber Technologies** developed and open sourced early luma.gl work; the retained
2015 copyright records that contribution. We thank the
[luma.gl contributors](https://github.com/visgl/luma.gl/graphs/contributors),
including maintainers, reviewers, documentation writers, issue reporters, and
example authors, for its continued development. **vis.gl** and the **OpenJS
Foundation** provide the project's community and organizational home.

## Package source inventory

Every public package ships a `THIRD-PARTY-NOTICES.md` index, the repository
license, and applicable full notices. The links below identify affected source,
upstream terms, known revisions, and changes. Unknown historical revisions are
marked explicitly rather than inferred from current upstream releases.
The website also distributes [standalone example notices](/standalone-examples/THIRD-PARTY-NOTICES.txt).

| Package | Contributions and foundations |
| --- | --- |
| [core](https://github.com/visgl/luma.gl/blob/master/modules/core/THIRD-PARTY-NOTICES.md) | Portable API and backends; Gregg Tavares’s webgpu-utils mipmaps, Mikola Lysenko’s regl polyfill lineage, wwwtyro’s compiler parser, and Spector.js declarations. |
| [engine](https://github.com/visgl/luma.gl/blob/master/modules/engine/THIRD-PARTY-NOTICES.md) | PhiloGL heritage; glTF schemas, effects, text, splats, and area-light fit data. |
| [shaders](https://github.com/visgl/luma.gl/blob/master/modules/shaders/THIRD-PARTY-NOTICES.md) | Historical Khronos PBR shaders and three.js half-float conversion. |
| [slang](https://github.com/visgl/luma.gl/blob/master/modules/slang/THIRD-PARTY-NOTICES.md) | Slang language and compiler community; optional compiler integration. |
| [deck-arrow-layers](https://github.com/visgl/luma.gl/blob/master/modules/deck-arrow-layers/THIRD-PARTY-NOTICES.md) | deck.gl rendering and Arrow interoperability. |
| [deck-gpu-layers](https://github.com/visgl/luma.gl/blob/master/modules/deck-gpu-layers/THIRD-PARTY-NOTICES.md) | deck.gl rendering and GPU data interoperability. |
| [graph](https://github.com/visgl/luma.gl/blob/master/modules/graph/THIRD-PARTY-NOTICES.md) | GPU composition, RAPIDS-inspired analysis, physics, projection operations, and Parcels-derived RKF45 advection. |
| [anari](https://github.com/visgl/luma.gl/blob/master/modules/anari/THIRD-PARTY-NOTICES.md) | Independent exploration of the Khronos ANARI object model. |
| [three](https://github.com/visgl/luma.gl/blob/master/modules/three/THIRD-PARTY-NOTICES.md) | Interoperability with separately installed three.js. |

The ANARI workspace explores the **Khronos ANARI** object model. Standards
inspiration and format support do not imply certification, affiliation, or
endorsement. Package boundaries can change: primitive generation has moved to
math.gl; its TDL and PhiloGL history remains part of luma.gl's lineage.

## Adapted implementations and data

| Source | Use in luma.gl | Attribution and license references |
| --- | --- | --- |
| [PhiloGL](https://github.com/philogb/philogl) | Historical foundations retained in luma.gl. | Sencha Labs, 2013; MIT terms recorded in the repository license. |
| [three.js](https://github.com/mrdoob/three.js) | Adapted post-processing code, text geometry and font/path utilities, and half-float conversion. | Ricardo Cabello (mrdoob) and the three.js contributors. MIT. The repository license and the affected source headers identify these adaptations. |
| [Historical Khronos glTF-WebGL-PBR shader](https://github.com/KhronosGroup/glTF-Sample-Viewer/blob/88eda8c5358efe03128b72b6c5f5f6e5b6d023e1/shaders/pbr-frag.glsl) | Foundation of the shared GLSL and WGSL PBR material shaders. | Mohamad Moneimne and Contributors, 2016–2017; the incorporated revision is MIT-licensed. See the [PBR attribution](./api-reference/shaders/shader-modules/pbr-material.md#attribution) for the historical license and later upstream licensing changes. |
| [LTC fitting data](https://github.com/selfshadow/ltc_code/tree/31e5e96b54f98f33098f8503003119ba2231a1c6) | Precomputed GGX lookup coefficients for optional linearly transformed cosine area-light shading. | Eric Heitz, Jonathan Dupuy, Stephen Hill and David Neubelt, 2017. The [upstream notice](https://github.com/selfshadow/ltc_code/blob/31e5e96b54f98f33098f8503003119ba2231a1c6/LICENSE) is retained as `LTC-LICENSE.txt` with the data. It includes a paper-citation condition; see [Area lighting](#area-lighting-ltc). |
| [webgpu-utils](https://github.com/greggman/webgpu-utils) | Adapted WebGPU mipmap generation. | Gregg Tavares and the webgpu-utils contributors, 2022. MIT. His educational materials also helped make the web graphics APIs accessible. The implementation preserves its upstream copyright. |
| [FXAA pass](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/effects/passes/postprocessing/fxaa/fxaa.ts) | FXAA 3.11 adapted through the Cesium WebGL implementation, with changes to sampling, alpha, and luminance. | NVIDIA CORPORATION, 2014–2015. The source retains NVIDIA’s full notice and records the Cesium Apache-2.0 adaptation lineage. |
| [Spark](https://github.com/sparkjsdev/spark) | Adapted Gaussian-splat rendering and level-of-detail behavior, including RAD opacity/support behavior. | WORLD LABS TECHNOLOGIES, INC., 2025; MIT. Attribution is retained in the repository license and relevant splat sources. |
| [Parcels `AdvectionRK45`](https://github.com/Parcels-code/Parcels/blob/8584c09a4189ed29a49aa980b9830a2379e42c65/src/parcels/kernels/_advection.py) | Adapted RKF45 stages and controller for the scientific flow tracer. | Parcels team, 2025; MIT. The shader retains the notice, which also ships as `simulation/PARCELS-LICENSE.txt`. See the [flow tracer documentation](api-reference/graph/gpu-simulation/scientific-flow-tracer.md). |
| [deck.gl](https://github.com/visgl/deck.gl) and [deck.gl-community](https://github.com/visgl/deck.gl-community) | Adapted browser text-atlas, text-layout, and glyph-range utilities. | The corresponding source headers record the MIT-licensed adaptations. |
| [gl-format-compiler-error](https://github.com/wwwtyro/gl-format-compiler-error) | Reference for parsing WebGL shader compiler diagnostics. | Recorded as a public-domain source in the compiler-log parser. |
| [Spector.js](https://github.com/BabylonJS/Spector.js) and [gltf-loader-ts](https://github.com/bwasty/gltf-loader-ts) | Upstream sources for the Spector integration declarations and glTF schema types, respectively. | Babylon.js contributors supplied the Spector declarations. Benjamin Wasty’s MIT-licensed glTF schema types came through loaders.gl. Their notice accompanies the schema sources and package. |
| [glfx.js](https://github.com/evanw/glfx.js) | Classic adjustment, blur, warp, and artistic filters. | Evan Wallace supplied the image-processing shaders adapted through luma.gl’s shader-pass interfaces. |
| Google TDL | Plane, sphere, and truncated-cone primitive geometry. | Google’s TDL contributors developed the original primitive helpers. |
| regl | WebGL compatibility polyfills. | Mikola Lysenko and the regl contributors. See the [core notice index](https://github.com/visgl/luma.gl/blob/master/modules/core/THIRD-PARTY-NOTICES.md). |
| Helvetiker | Embedded font data. | MAGENTA Ltd. supplied the font. Its own permission terms accompany the font data. |

## Research and algorithm references

Research credit and source-code provenance are complementary. These works
explain important ideas used by the rendering and compute features:

- **The PROJ contributors** document the projection formulas, unit conversions,
  and published Krüger coefficient matrices referenced by GPU projection kernels.
  The [projection documentation](https://proj.org/en/stable/operations/projections/index.html)
  supplies mathematical references, distinct from source-code adaptation.
- **NVIDIA and the RAPIDS contributors** pioneered GPU-resident analysis through
  [cuDF](https://github.com/rapidsai/cudf), [cuGraph](https://github.com/rapidsai/cugraph),
  [cuVS](https://github.com/rapidsai/cuvs), [cuSpatial](https://github.com/rapidsai/cuspatial),
  [cuProj](https://github.com/rapidsai/cuproj), [cuCIM](https://github.com/rapidsai/cucim),
  and [cuXfilter](https://github.com/rapidsai/cuxfilter). luma.gl's related APIs
  document independent WebGPU implementations and their differing scope.
  **Crossfilter's authors and contributors** also deserve credit for coordinated,
  interactive filtering; see the [crossfilter attribution](api-reference/graph/gpu-crossfilter/README.md#attribution-and-feature-comparison).
- **Lalit Maganti's** [description of Perfetto’s batched exponential search](https://lalitm.com/post/exponential-search/)
  inspired the pixel-mipmap foundation described in the
  [GPU trace algorithms](api-reference/graph/gpu-trace/gpu-trace-algorithms.md).
- **Jeroen van der Zijp's** *Fast Half Float Conversions* is the algorithm
  reference cited by the three.js-derived half-float conversion utility.

- **Erin Catto and the Box2D contributors** provide the
  [simulation timestep reference](https://box2d.org/documentation/md_simulation.html)
  linked by the [GPU physics guide](./api-guide/gpu/gpu-physics.md). This is a
  numerical/educational reference, not a claim that luma.gl redistributes Box2D.

### Area lighting (LTC)

**Eric Heitz, Jonathan Dupuy, Stephen Hill and David Neubelt.**
*Real-Time Polygonal-Light Shading with Linearly Transformed Cosines.*
ACM Transactions on Graphics (Proceedings of ACM SIGGRAPH 2016), 35(4), 2016.
[Author project page and paper](https://eheitzresearch.wordpress.com/415-2/).

luma.gl uses the fitted GGX tables from the upstream implementation for its optional LTC
PBR area-light path. The LTC terms and required paper citation ship alongside the fitted tables and in the standalone distribution notices. The tables and their retained notice are distinct from the shader
assembly system. The numerical area-light fallback does not require the tables. See
[AreaLight and LTC PBR shading](./api-reference/shaders/shader-modules/lighting.md#arealight-and-ltc-pbr-shading).

```bibtex
@article{heitz2016ltc,
  author = {Heitz, Eric and Dupuy, Jonathan and Hill, Stephen and Neubelt, David},
  title = {Real-Time Polygonal-Light Shading with Linearly Transformed Cosines},
  journal = {ACM Transactions on Graphics},
  volume = {35},
  number = {4},
  year = {2016}
}
```

### Physically based materials

The [PBR module reference](./api-reference/shaders/shader-modules/pbr-material.md#references)
records the shading literature used by the material implementation, including:

- **Brian Karis.** *Real Shading in Unreal Engine 4.* SIGGRAPH 2013 course notes.
  [Course notes](https://blog.selfshadow.com/publications/s2013-shading-course/karis/s2013_pbs_epic_notes_v2.pdf).
- **Brent Burley.** *Physically Based Shading at Disney.* SIGGRAPH 2012 course notes.
  [Course notes](https://blog.selfshadow.com/publications/s2012-shading-course/burley/s2012_pbs_disney_brdf_notes_v3.pdf).

Christophe Schlick’s *An Inexpensive BRDF Model for Physically-based Rendering* also informs the material implementation. The adapted PBR source has the separate
historical Khronos attribution recorded above.

### Gaussian splatting

**Bernhard Kerbl, Georgios Kopanas, Thomas Leimkühler and George Drettakis.**
*3D Gaussian Splatting for Real-Time Radiance Field Rendering.*
ACM Transactions on Graphics, 42(4), 2023.
[Author project page, paper and citation](https://repo-sam.inria.fr/fungraph/3d-gaussian-splatting/).

This is a research reference for the Gaussian representation and rendering approach used
by [luma.gl's splat renderer](./api-reference/splats/README.md). The Spark adaptations
listed above have their own implementation credits and license.

## Standards, libraries, and tools

We thank the **W3C GPU for the Web group**, **The Khronos Group**, browser and GPU
driver implementers, and contributors to **WebGPU, WGSL, WebGL, GLSL, glTF, and
ANARI**. Their specifications and implementations make portable web graphics
possible.

The **math.gl**, **loaders.gl**, **deck.gl**, and **probe.gl** communities provide
mathematics, asset loading, visualization, diagnostics, and shared infrastructure.
The **Apache Arrow** and **GeoArrow** communities provide interoperable columnar
data foundations. **Slang**, **TypeScript**, **Vitest**, **Playwright**, **Vite**,
**Docusaurus**, **Biome**, and **Yarn** contributors support development and
documentation. Separately installed dependencies retain their own licenses;
this guide is not a transitive dependency bill of materials.

## Assets, examples, and fixtures

Data and artwork have their own terms. Preserve their credits when distributing
examples, screenshots, converted assets, or generated font atlases.

| Material | Creators and provenance |
| --- | --- |
| glTF scene examples | Ed Mackey, Microsoft, Maximillan Kamps, sbtron, Frank Galligan, Tomás Laulhé, Don McCurdy, Marco Hutter, Guido Odendahl, and Eric Chadwick; [asset-by-asset CC0 credits](https://github.com/visgl/luma.gl/blob/master/examples/anari/scenes/public/gltf/ASSET-LICENSE.md). |
| USD mini vehicles | Kenney; USD conversion and assembly by Robin-Yann Storm. |
| USD teapots | Chris Rydalch at SideFX; Fancy Teapot by James Ray Cook, Jurita Burger, and Rico Cilliers at PolyHaven. |
| Open Chess Set | Moeen Sayed and Mujtaba Sayed; SideFX, Chris Rydalch, Jonathan Stone, and Pablo Delgado; Academy Software Foundation CC BY 4.0. [Full USD credits and terms](https://github.com/visgl/luma.gl/blob/master/examples/anari/scenes/public/usd/ASSET-LICENSE.md). |
| glTF interoperability fixtures | Khronos Sample Assets, Marco Hutter's Simple Skin, and Babylon.js; [pinned sources, transformations, and terms](https://github.com/visgl/luma.gl/blob/master/modules/engine/test/gltf/data/README.md). |
| Text Space Crawl font atlas | Oswald font contributors and Viktor Chlumský's msdfgen; [font source, OFL, and generation tools](https://github.com/visgl/luma.gl/blob/master/examples/experimental/text-space-crawl/public/fonts/README.md). |
| 3D texture and depth-of-field examples | Tarek Sherif's [PicoGL.js](https://github.com/tsherif/picogl.js) examples, ported to luma.gl; see the [example notice index](https://github.com/visgl/luma.gl/blob/master/examples/THIRD-PARTY-NOTICES.md). |
| Transform feedback tutorial | [WebGL 2 Samples](https://github.com/WebGLSamples/WebGL2Samples), linked from the tutorial. |
| Website marks | W3C WebGPU logo under CC BY 4.0; Khronos and other marks belong to their respective holders. |
| Material gallery and Scatter imagery | Eric Chadwick, Wayfair, UX3D / Mathias Kanzler, Pascal Schoen, Chris Rydalch, André Mazzone, and Thomas Anagnostou; [per-image credits, pinned sources, and CC BY/CC0 terms](https://github.com/visgl/luma.gl/blob/master/website/static/images/examples/gltf/ATTRIBUTION.md). |
| Standalone splat loader | loaders.gl and its bundled dependencies; the distributed bundle includes [its generated license notices](https://github.com/visgl/luma.gl/blob/master/website/static/standalone-examples/gaussian-splats/loaders-gl.LICENSE.txt). |

## Keeping these credits useful

The [attribution maintenance guide](https://github.com/visgl/luma.gl/blob/master/dev-docs/attribution.md)
explains how to record new sources, preserve full terms, and verify package
contents. Historical source revisions remain unknown in some cases, and this
inventory does not claim to identify every past influence. Corrections and
additional credits are welcome through
[GitHub issues](https://github.com/visgl/luma.gl/issues).
