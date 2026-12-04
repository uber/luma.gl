# @luma.gl/engine/text

Use `@luma.gl/engine/text` for GPU-independent font preparation, text measurement, and glyph layout.
Import `TextRenderer` and `GPUTextResources` from `@luma.gl/engine/text/2d` to draw atlas-backed text.
Use `@luma.gl/engine/text/3d` for extruded text meshes.

## Choosing a font atlas

A `FontAtlas` combines glyph images with advance widths, bearings, line metrics, optional kerning,
and sampling settings. Choose a builder based on where the glyph images come from and how much the
text will scale. The result works with the same measurement, layout, and 2D rendering APIs.

| Atlas | Input | Use when |
| --- | --- | --- |
| Bitmap | A browser font rasterized by Canvas 2D | Labels and UI text stay close to their rasterization size. |
| SDF | A browser font converted to a single-channel signed distance field by TinySDF | Text changes size or zooms and the atlas needs to be generated in the browser. |
| MSDF | Precomputed RGB distance-field pages and BMFont JSON | Text must stay sharp across a wider scale range, especially at sharp corners. |
| Server glyphs | Mapbox or MapLibre PBF glyph ranges containing precomputed SDF bitmaps | The application already uses a glyph service and needs to request only the ranges it displays. |
| Custom | Your own glyph measurements and `ImageData` | An application-supplied rasterizer or glyph source should use luma.gl's atlas packing. |

### Bitmap and SDF rasterizers

Both builders take a CSS `fontFamily`, a `fontWeight`, a rasterization `fontSize` in pixels, and
a `characterSet` containing the characters the application will draw. Load web fonts before
building an atlas so that canvas measures and rasterizes the intended face. `fontSize` controls
the resolution of each glyph in the atlas. Draw size is set during layout or rendering.

```ts
import {
  buildBitmapFontAtlas,
  buildSdfFontAtlas,
  measureFontAtlasText
} from '@luma.gl/engine/text';

const text = 'Hello luma.gl';
const fontSettings = {
  fontFamily: 'Inter, sans-serif',
  fontWeight: 400,
  fontSize: 64,
  characterSet: text
};
await document.fonts.load('400 64px Inter', text);

const bitmapAtlas = buildBitmapFontAtlas(fontSettings);
const sdfAtlas = buildSdfFontAtlas(fontSettings);
const metrics = measureFontAtlasText(text, sdfAtlas);
```

The bitmap builder records coverage directly in the glyph pixels. The SDF builder records the
distance to the glyph edge so the shader can reconstruct the edge at draw time. Start with the
SDF defaults. Increase the rasterization size for finer glyph detail or adjust the distance-field
parameters when you need a wider transition.

| SDF option | Default | Purpose |
| --- | --- | --- |
| `radius` | `12` | Distance range in rasterization pixels. |
| `cutoff` | `0.25` | Sets the edge threshold to `1 - cutoff`. |
| `smoothing` | `0.1` | Controls the shader transition around the edge. |
| `buffer` | Automatic | Padding around each glyph. The SDF builder requests `ceil(radius * (1 - cutoff))` pixels by default. |

Generated browser-font atlases pack glyphs into a 1024-pixel-wide canvas. Very large rasterization
sizes and distance ranges can truncate glyphs. Both builders cache matching rasterization settings
and add new glyphs when the character set grows. Build the atlas with the complete character set
before creating its GPU resources, or rebuild those resources when the atlas changes.

### Precomputed MSDF

MSDF encodes edge distances across three color channels, which helps preserve corners when text is
magnified. Generate the atlas offline and serve its BMFont JSON descriptor alongside the image
pages. `loadMsdfFontAtlas()` fetches the JSON and resolves page paths relative to it. If you
already have the parsed descriptor and decoded pages, pass them to
`buildMsdfFontAtlas({data, pages})`.

```ts
import {loadMsdfFontAtlas} from '@luma.gl/engine/text';

const fontAtlas = await loadMsdfFontAtlas('/fonts/inter-msdf.json');
```

The descriptor must declare `distanceField.fieldType: 'msdf'` and a positive
`distanceField.distanceRange`. Page counts and dimensions must agree with the descriptor. Include
every glyph your application needs when generating the atlas.

## Glyph range fonts

`GlyphRangeLoader` reads Mapbox/MapLibre-compatible glyph PBF endpoints without a DOM or GPU.
`parseGlyphRange(bytes)` is also exported for callers that already own transport. Glyph bitmaps
include a three-pixel border; width, height, left/top bearings and advances use 24 pixels per em.

```ts
import {GlyphRangeLoader, buildGlyphFontAtlas} from '@luma.gl/engine/text';

const glyphs = new GlyphRangeLoader({
  url: 'https://fonts.example.com/{fontstack}/{range}.pbf',
  maxRanges: 64,
  fetchOptions: {credentials: 'omit'}
});
const fontAtlas = await buildGlyphFontAtlas(glyphs, 'Noto Sans Regular', 'Hello');
// Supply fontAtlas to GPUTextResources as for other atlas builders.
```

Share one loader among consumers of the same endpoint and network policy. Concurrent range loads
share both fetch and decode; the least recently used completed ranges are evicted beyond
`maxRanges` (64 by default). In-flight ranges remain until they settle. A failed request rejects
all its waiters and is removed, so a later call retries. An absent glyph in a valid response is
omitted. No requests are issued for empty text. Font names are individually URL encoded;
dot-only names are rejected because URL parsers normalize them as path segments.

`loadGlyphs(fontStack, texts)` returns a snapshot map containing only requested code points.
The map survives cache eviction; treat its shared glyph records and bitmap bytes as read-only.
Call it again whenever the text or font stack changes, even if geometry is unchanged.
`createGlyphFontRenderer(glyphs)` adapts a loaded snapshot to the existing custom atlas renderer
interface, allowing callers to own packing themselves. Its `draw` result carries an explicit
`layoutOffsetX`: glyph bearings move the drawn text while bitmap cells remain separate.

`buildGlyphFontAtlas(loader, fontStack, characterSet)` waits for loading before packing and needs
a browser 2D canvas (`HTMLCanvasElement` or `OffscreenCanvas`). Each call creates an independent
atlas page, preserving server advances and bearings, with SDF threshold 0.75 and smoothing 0.1.
Missing glyphs have zero advance. Loader/decoder-only use works in Node and adds no dependency.
Local ideograph fallback, shaping, style selection, tile readiness, placement and GPU lifetime
remain consumer responsibilities. No MapLibre local-font substitution policy is imposed.

### Try glyph loading in Text Space Crawl

Run `yarn workspace luma.gl-examples-text-space-crawl start`, then choose **Server glyph SDF atlas**
in the Rendering control, or append `?textRendering=glyphs` to the example URL. It loads Noto Sans Regular
ranges from OpenFreeMap (network access required), packs them with `buildGlyphFontAtlas`, and draws
them through the same `AtlasTextRenderer` used by the other atlas modes. Switch away and back to
exercise the shared loader cache. No API key is required; the existing MSDF mode remains the default.

### Code provenance and font licenses

The glyph decoder, loader and renderer adapter are adapted from the MIT-licensed
[deck.gl-community glyph utilities](https://github.com/visgl/deck.gl-community/tree/6bbc250ff951c5376650fc699c36c2f88debc778/modules/basemap-layers/src).
Their source headers retain the vis.gl contributor copyright and MIT SPDX identifier.
Tests construct synthetic protocol messages; no third-party font binaries or glyph ranges are bundled.

This path decodes precomputed SDF bitmap bytes and metrics from protocol buffers. It does not parse
TrueType/OpenType outlines, execute font hinting bytecode, shape text, or generate distance fields.
It adds no font parser or rasterizer dependency. This describes the implementation scope, not a
patent clearance or an additional patent grant.

Font data has its own license, separate from the MIT implementation. The example requests Noto Sans
Regular from OpenFreeMap at runtime; [OpenFreeMap's font notice](https://github.com/hyperknot/openfreemap/blob/main/LICENSE.md#fonts)
identifies Noto Sans as SIL Open Font License 1.1. The [Noto project license](https://github.com/notofonts/latin-greek-cyrillic/blob/main/OFL.txt)
provides the font copyright and license terms. Applications that bundle or redistribute fonts or
derived glyph assets must preserve the applicable font notices and license; the loader does not
relicense downloaded glyph data as MIT.

## Custom browser font atlases

`@luma.gl/engine/text` exports `buildBrowserFontAtlas`, `resolveBrowserFontAtlasSettings`,
the atlas width `MAX_CANVAS_WIDTH`, and the `BrowserFontRenderer` type for integrations that supply their own glyph images.
The renderer measures glyphs and font-wide metrics and returns `ImageData` for each glyph.
Omitting `cacheKey` builds an independent atlas; callers that opt into shared caching must
provide a key that uniquely identifies the renderer and all rasterization settings.

```ts
import {buildBrowserFontAtlas, resolveBrowserFontAtlasSettings} from '@luma.gl/engine/text';

const atlas = buildBrowserFontAtlas({
  settings: resolveBrowserFontAtlasSettings({characterSet: 'Hello'}),
  renderSettings: {mode: 'bitmap', threshold: 0, smoothing: 0},
  createRenderer: defaultMeasure => ({
    measure: defaultMeasure,
    draw: character => drawCustomGlyph(character)
  })
});
```

`setFontAtlasCacheLimit(limit)` resets the shared browser-font atlas cache and sets its
capacity. The default and minimum capacity are three atlases. Set it once during application
initialization; changing it clears existing cache entries. Uncached custom atlases are unaffected.

Use `ensureFontAtlasCacheCapacity(limit)` to request room for more atlases while preserving
cached entries and their eviction order. This call can only increase the capacity.

## Render text from GPU data

Use `ArrowTextRenderer` when your source is an Arrow table or stream. It accepts `Utf8`,
`Utf8View`, and dictionary-encoded versions of both. Use `GPUTextResources` and `TextRenderer`
directly when the application needs to manage atlas sharing or prepared batches.

| Responsibility | Public APIs |
| --- | --- |
| CPU font preparation in `@luma.gl/engine/text` | `FontAtlas`, atlas builders/loaders, mapping, kerning, and measurement |
| Arrow conversion in `@luma.gl/engine/arrow` | `makeGPUTextDataFromArrow()`, `makeGPUTextDataFromArrowStream()`, `ArrowTextRenderer` |
| 2D rendering in `@luma.gl/engine/text/2d` | `GPUTextResources`, `GPUTextData`, `TextRenderer` |

`FontAtlas` contains CPU-side pages and metrics. `GPUTextResources` owns their device-specific
texture upload and can be shared by any number of prepared batches and renderers. Each
`GPUTextData` owns one source batch's generated buffers while borrowing the shared resources.

```ts
import {GPUTextResources, TextRenderer} from '@luma.gl/engine/text/2d';
import {makeGPUTextDataFromArrow} from '@luma.gl/engine/arrow';

const resources = new GPUTextResources(device, {fontAtlas});
const data = makeGPUTextDataFromArrow(device, {...textProps, resources});
const renderer = new TextRenderer(device, {data});

renderer.draw(renderPass);

const nextData = makeGPUTextDataFromArrow(device, {...nextTextProps, resources});
for (const batch of nextData) renderer.appendData(batch);

renderer.destroy();
for (const batch of data) batch.destroy();
for (const batch of nextData) batch.destroy();
resources.destroy();
```

`appendData()` adds a prepared source batch without reconstructing the model or touching existing
batches. `setProps()` remains available for complete replacement. Neither method destroys
caller-owned data, and `destroy()` releases only the renderer's render and picking models.

`makeGPUTextDataFromArrowStream()` yields one `GPUTextData` per source chunk and preserves global
row and glyph bases. The caller appends each yielded object and retains it until the renderer is
destroyed. `ArrowTextRenderer.create()` is the convenience path for raw Arrow streams: it creates
and owns shared resources internally and incrementally uploads and appends each arriving batch.

## Automatic Strategy Selection

| Condition | Strategy |
| --- | --- |
| WebGL, per-character colors, or unsupported WebGPU storage | Attribute |
| Supported WebGPU dictionary input | Dictionary storage |
| Other supported WebGPU text | Storage |

`GPUTextData.stats` exposes strategy, row and glyph counts, source and render batch counts,
preparation time, retained bytes, and transient compute-input bytes. Strategy-specific buffers,
schemas, shader contracts, and prepared state remain experimental.

### Bidirectional text preparation

`buildTextGlyphLayout()` reads code points in display order. For one-line labels, use
`createTextCodePointSource(rows, toDisplayOrder)` to run your application's bidi processor once per
row before layout. The callback receives the logical text and row index and returns a string in
display order. If the rows are already in display order, omit the callback.

```ts
import {buildTextGlyphLayout, createTextCodePointSource} from '@luma.gl/engine/text';

const source = createTextCodePointSource(logicalLabels, toDisplayOrder);
const layout = buildTextGlyphLayout(source, {fontAtlas});
```

This adapter does not implement bidi reordering, line wrapping, or Arabic/OpenType shaping itself.
The atlas must contain the resulting code points. The adapter does not change the default behavior
of `TextRenderer` or Arrow/GPU text preparation.

## Clip Rectangles

Arrow text clipping is optional. When `clipRects` is absent, renderers bind a constant disabled
rectangle and do not maintain one rectangle per text row. When supplied, the column is a
`FixedSizeList<Float32, 4>` (or a `GPUVector<'float32x4'>`) containing `[x, y, width, height]`.
Negative width disables horizontal clipping and negative height disables vertical clipping.

In `ArrowTextLayer`, rectangle values are world-space offsets from the text anchor. The layer
projects the rectangle through the active deck viewport, including independent X/Y scale and
`flipY`. `contentAlignHorizontal` and `contentAlignVertical` can keep text aligned to the visible
part of a partially off-screen rectangle; `contentCutoffPixels` hides content when the visible
rectangle becomes smaller than the requested screen-pixel threshold. Glyph atlas coordinates are
independent of this feature—the rectangle clips positioned text, not atlas sampling.

## Resource Ownership

`GPUTextData` owns one source batch and its generated buffers. `GPUTextResources` separately owns
the uploaded atlas texture. `TextRenderer` and its internal models borrow both. Destroy renderers
first, then every data batch, and finally the shared resources. This split permits multiple
renderers and streams to share one atlas upload without hidden caches or ambiguous ownership.

`Text3DGeometry` builds an extruded mesh from typeface outlines. For example, create beveled text
with the [bundled Helvetiker typeface](../entry-points/text-fonts.md) and pass the geometry to an
engine model.

```ts
import {Text3DGeometry, parseFont} from '@luma.gl/engine/text/3d';
import {helvetiker} from '@luma.gl/engine/text/fonts';

const geometry = new Text3DGeometry('Hello luma.gl', {
  font: parseFont(helvetiker),
  align: 'center',
  size: 24,
  depth: 4,
  curveSegments: 8,
  bevelEnabled: true,
  bevelThickness: 1,
  bevelSize: 0.5,
  bevelSegments: 2
});
```

`size` and `depth` are in model units. `curveSegments` controls outline tessellation.
The mesh supplies positions, normals, and UVs for ordinary material and lighting workflows.
