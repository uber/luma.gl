import {DeveloperDocsTabs} from '@site/src/components/docs/developer-docs-tabs';

# Setup

<DeveloperDocsTabs active="installing" />

When you are ready to turn an idea into your own application, this guide takes you from
a new project to your first GPU-rendered frame. luma.gl is published as a family of npm
packages, so you can choose the rendering tools and GPU backends your project needs.

Still exploring? The [live examples](/examples) and
[Hello Triangle tutorial](/docs/tutorials/hello-triangle) run directly in your browser;
you do not need to install anything to try them.

## Create Your First Project

### Prerequisites

- A current Node.js LTS release
- A browser with WebGPU or WebGL2 support
- Basic TypeScript knowledge

### Choose a Package Manager

Create a Vite project and install the luma.gl engine and both device adapters using your
preferred package manager. The finished application will try WebGPU first and fall back
to WebGL2.

**npm**

```bash
npm create vite@latest luma-demo -- --template vanilla-ts
cd luma-demo
npm install @luma.gl/engine @luma.gl/core
```

**yarn**

```bash
yarn create vite luma-demo --template vanilla-ts
cd luma-demo
yarn add @luma.gl/engine @luma.gl/core
```

**pnpm**

```bash
pnpm create vite luma-demo --template vanilla-ts
cd luma-demo
pnpm add @luma.gl/engine @luma.gl/core
```

### Render a Frame

Replace `src/main.ts` with:

```typescript
import {AnimationLoopTemplate, type AnimationProps, makeAnimationLoop} from '@luma.gl/engine/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {webgl2Adapter} from '@luma.gl/core/webgl';

class App extends AnimationLoopTemplate {
  override onRender({device}: AnimationProps): void {
    const renderPass = device.beginRenderPass({
      clearColor: [0.05, 0.08, 0.14, 1]
    });
    renderPass.end();
  }

  override onFinalize(): void {}
}

makeAnimationLoop(App, {
  adapters: [webgpuAdapter, webgl2Adapter]
}).start();
```

### Start the Development Server

**npm**

```bash
npm run dev
```

**yarn**

```bash
yarn dev
```

**pnpm**

```bash
pnpm dev
```

You should see a dark canvas. luma.gl creates the best available device, begins a render
pass each frame, and presents the result to the page.

## Editing shaders

For practical reasons, luma.gl stores GLSL and WGSL shader source inline in strings
rather than in separate files. This simplifies cross-platform bundling, but shader
code may lack syntax highlighting. To add highlighting in Visual Studio Code, install the
[GLSL Literal](https://marketplace.visualstudio.com/items?itemName=boyswan.glsl-literal)
and [WGSL Literal](https://marketplace.visualstudio.com/items?itemName=ggsimm.wgsl-literal)
extensions.

## How Backend Selection Works

`type: 'best-available'` selects a supported WebGPU adapter before WebGL 2, regardless
of adapter array order. It does not retry WebGL after a selected WebGPU adapter fails to
create a device; handle that rejection in application code. Portable application code uses
the same `Device`, resource, and render-pass APIs with backend-appropriate shaders.

Use only `webgpuAdapter` when your application depends on compute shaders, storage
textures, or another WebGPU-only feature. The documentation marks backend-specific
features explicitly.

## Troubleshooting

### The Canvas Is Blank

Check the browser console first. Confirm that `src/main.ts` is imported by `index.html`
and that the canvas is not hidden by application CSS.

### WebGPU Is Unavailable

The example should fall back to WebGL2. To debug WebGPU specifically, consult the
[WebGPU and WebGL comparison](/docs/api-guide/background/webgpu-vs-webgl) and inspect
the selected device in your browser developer tools.

### TypeScript Cannot Resolve a Package

Install both packages shown above. `@luma.gl/engine` provides `AnimationLoop` and
`Model`; core includes the device adapters at `@luma.gl/core/webgpu` and `@luma.gl/core/webgl`.

## Next Step

Continue with [Hello Triangle](/docs/tutorials/hello-triangle), where the empty render
pass becomes a complete portable draw call. For lower-level resource management, start
with [GPU resources and compute](/docs/api-guide/gpu).

If your goal is a geospatial visualization rather than a GPU framework or custom
renderer, start with [deck.gl](https://deck.gl) instead. deck.gl is built on luma.gl and
provides higher-level layers, cameras, and interaction.

## A Minimal Install

For lower-level applications, `@luma.gl/core` provides portable GPU devices, buffers,
textures, and rendering resources. Pair it with at least one backend adapter:
`@luma.gl/core/webgpu` for WebGPU or `@luma.gl/core/webgl` for WebGL2.

```bash
yarn add @luma.gl/core
```

```typescript
import {luma} from '@luma.gl/core/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';

const device = await luma.createDevice({
  type: 'webgpu',
  adapters: [webgpuAdapter],
  createCanvasContext: true
});
```

To support both backends, import both adapters from core and supply them in the adapter list:

```typescript
import {luma} from '@luma.gl/core/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {webgl2Adapter} from '@luma.gl/core/webgl';

const device = await luma.createDevice({
  type: 'best-available',
  adapters: [webgpuAdapter, webgl2Adapter],
  createCanvasContext: true
});
```

## A Typical Install

- `@luma.gl/core` provides portable devices, GPU resources, and rendering primitives.
- `@luma.gl/engine` adds models, animation loops, geometry, and higher-level rendering
  tools.
- `@luma.gl/core/webgpu` and `@luma.gl/core/webgl` provide the WebGPU and WebGL2 backends.
- `@luma.gl/shaders` assembles reusable shader modules, hooks, and effects.

```bash
yarn add @luma.gl/core @luma.gl/engine @luma.gl/shaders
```

Explore the [module catalog](/docs/api-reference) to choose the packages that match
your application.
