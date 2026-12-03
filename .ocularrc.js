/** @typedef {import('@vis.gl/dev-tools').OcularConfig} OcularConfig */

import {dirname, join} from 'path';
import {fileURLToPath} from 'url';

const packageRoot = dirname(fileURLToPath(import.meta.url));
const devModules = join(packageRoot, 'dev-modules');
const testDir = join(packageRoot, 'test');

/** @type {OcularConfig} */
const config = {

  lint: {
    paths: ['modules', 'docs', 'test', 'examples'],
    extensions: ['js', 'ts', 'jsx', 'tsx']
  },

  aliases: {
    '@luma.gl/graph/gpu-simple-graph/cpu': join(packageRoot, 'modules/graph/src/gpu-simple-graph/operations/cpu'),
    '@luma.gl/graph/gpu-simple-graph/webgl': join(packageRoot, 'modules/graph/src/gpu-simple-graph/operations/webgl'),
    '@luma.gl/graph/gpu-simple-graph/webgpu': join(packageRoot, 'modules/graph/src/gpu-simple-graph/operations/webgpu'),

    '@luma.gl/graph/arrow/adapters': join(packageRoot, 'modules/graph/src/arrow/adapters.ts'),
    '@luma.gl/graph/arrow': join(packageRoot, 'modules/graph/src/arrow/index.ts'),
    '@luma.gl/engine/arrow': join(packageRoot, 'modules/engine/src/arrow/index.ts'),
    '@luma.gl/core/test-utils': join(packageRoot, 'modules/core/src/test-utils'),

    '@luma.gl/engine/effects': join(packageRoot, 'modules/engine/src/effects'),
    '@luma.gl/engine/text/fonts': join(packageRoot, 'modules/engine/src/text/fonts'),
    '@luma.gl/engine/text/3d': join(packageRoot, 'modules/engine/src/text/text-3d'),
    '@luma.gl/engine/text/experimental': join(packageRoot, 'modules/engine/src/text/experimental.ts'),
    '@luma.gl/engine/text': join(packageRoot, 'modules/engine/src/text'),
    '@luma.gl/engine/gltf-physics': join(packageRoot, 'modules/engine/src/gltf/physics'),
    '@luma.gl/engine/gltf': join(packageRoot, 'modules/engine/src/gltf'),
    '@luma.gl/engine/splats': join(packageRoot, 'modules/engine/src/splats'),
    '@luma.gl/engine/splats/training': join(packageRoot, 'modules/engine/src/splats/training'),
    // Match the graph export map instead of appending _internal to the package directory.

    // DEV MODULES
    'dev-modules': devModules,

    // TEST
    test: testDir
  },

  // Repo-specific configuration consumed by the local Playwright utilities.
  devtools: {
    // Local Playwright configuration layered on top of the reusable runner.
    playwright: {
      // Repo default example used when `yarn playwright` is run without `--example`.
      defaultExamplePath: '/examples/showcase/persistence',
      // Base route prefix for generic example resolution such as `showcase/persistence`.
      exampleBasePath: '/examples',
      // Repo-owned shorthand aliases for website examples.
      examples: {
        animation: '/examples/api/animation',
        'algebraic-varieties': '/examples/showcase/algebraic-varieties',
        scenes: '/examples/anari/scenes',
        'arrow-points': '/examples/arrow/arrow-points',
        'arrow-filtering': '/examples/arrow/arrow-filtering',
        cubemap: '/examples/api/cubemap',
        fp64: '/examples/experimental/fp64',
        three: '/examples/experimental/three',
        'pool': '/examples/experimental/gpu-pool',
        'rigid-body-lab': '/examples/experimental/gpu-rigid-body-world',
        'wrecking-ball': '/examples/experimental/gpu-rigid-body-world/wrecking-ball.html',
        'vector-observatory': '/examples/experimental/vector-observatory',
        'physics-batch': '/examples/experimental/physics-batch',
        'physics-stress': '/examples/experimental/physics-stress',
        'sphere-world': '/examples/experimental/gpu-sphere-world',
        'webxr-kaleidoscope': '/examples/experimental/webxr-kaleidoscope',
        'external-context': '/examples/integrations/external-context',
        'arrow-text-2d': '/examples/arrow/arrow-text-2d',
        'arrow-text-3d': '/examples/arrow/arrow-text-3d',
        'gaussian-splats': '/examples/showcase/gaussian-splats',
        gltf: '/examples/gltf/asset-studio',
        'gltf-interactivity': '/examples/deck/gltf-interactivity',
        'gltf-physics': '/examples/gltf/physics',
        'authored-scene-stress': '/examples/gltf/authored-scene-stress',
        'hello-cube': '/examples/tutorials/hello-cube',
        'hello-instancing': '/examples/tutorials/hello-instancing',
        'hello-triangle-geometry': '/examples/tutorials/hello-triangle-geometry',
        'gltf-audio': '/examples/showcase/gltf-audio',
        'gltf-audio-environment': '/examples/showcase/gltf-audio-environment',
        'gltf-audio-graph': '/examples/showcase/gltf-audio-graph',
        'hello-gltf': '/examples/tutorials/hello-gltf',
        'hello-triangle': '/examples/tutorials/hello-triangle',
        globe: '/examples/showcase/globe',
        instancing: '/examples/showcase/instancing',
        'pbr-shadows': '/examples/api/pbr-shadows',
        'lightmap-baking': '/examples/api/lightmap-baking',
        'baked-cornell-box': '/examples/api/baked-cornell-box',
        'prefiltered-environment': '/examples/api/prefiltered-environment',
        'render-bundles': '/examples/api/render-bundles',
        'instanced-cubes': '/examples/tutorials/instanced-cubes',
        lighting: '/examples/tutorials/lighting',
        'llm-network': '/examples/showcase/llm-network',
        'multi-canvas': '/examples/api/multi-canvas',
        persistence: '/examples/showcase/persistence',
        postprocessing: '/examples/showcase/postprocessing',
        'vector-field-lab': '/examples/showcase/vector-field-lab',
        'quantum-state-studio': '/examples/showcase/quantum-state-studio',
        'react-strict-mode': '/examples/integrations/react-strict-mode',
        'shader-injection': '/examples/tutorials/shader-injection',
        'shader-modules': '/examples/tutorials/shader-modules',
        'slang-shaders': '/examples/tutorials/slang-shaders',
        'slang-particles': '/examples/tutorials/slang-particles',
        'texture-3d': '/examples/api/texture-3d',
        'texture-tester': '/examples/api/texture-tester',
        'video-texture': '/examples/api/video-texture',
        transform: '/examples/tutorials/transform',
        'transform-feedback': '/examples/tutorials/transform-feedback',
        'two-cubes': '/examples/tutorials/two-cubes'
      }
    }
  },

  bundle: {
    globalName: 'luma',
    externals: [],
    target: ['chrome110', 'firefox110', 'safari15'],
    format: 'umd',
    globals: {
      '@luma.gl/*': 'globalThis.luma'
    }
  },

  entry: {
    size: 'test/size/import-nothing.js',
    'modules/core/test/webgl/context/create-context.spec.ts':
      'modules/core/test/webgl/context/create-browser-context.spec.ts',
    'modules/core/test/webgl/context/create-context.spec.ts-browser': 'test/index.html'
  }
};

export default config;
