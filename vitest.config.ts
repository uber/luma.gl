import {fileURLToPath} from 'node:url';
import {getVitestConfig} from '@vis.gl/dev-tools';
import {BrowserTestSequencer} from './test/utils/browser-test-sequencer';
import {getBrowserTestGroup, getReleaseQualificationExcludes, RENDER_CONFORMANCE_TEST_PATTERNS, PHYSICS_TEST_PATTERNS, PHYSICS_ENDURANCE_TEST_PATTERNS, COMPUTE_TEST_PATTERNS} from './test/utils/browser-test-groups';

const optionalTextureCompressorShim = fileURLToPath(
  new URL('./test/utils/texture-compressor-shim.ts', import.meta.url)
);

const excludePatterns = [
  '**/*.disabled.*',
  // Keep the Cartesian projection regression active while the legacy Deck suites are excluded.
  'modules/deck-arrow-layers/test/**/*.spec.{ts,js}',
  'modules/deck-gpu-layers/test/**/!(gpu-projected-point-layer|gpu-projected-point-layer.node|gpu-materialized-point-layer|gpu-materialized-map-point-layer|gpu-resident-table-map|gpu-h3-map-point-source.node|materialized-projection-contract.node|gpu-projected-point-performance).spec.{ts,js}',
  'modules/**/wip/**',
  'modules/graph/test/arrow/arrow-column-info.spec.ts',
  'modules/graph/test/arrow/get-arrow-data.spec.ts',
  'modules/core/test/shadertypes/shader-types.spec.ts',
  'modules/engine/test/api/shader-inputs-types.spec.ts',
  'modules/engine/test/api/geometry/gpu-geometry.spec.ts',
  'modules/shaders/test/api/utils/uniform-types.spec.ts',
  'modules/shaders/test/modules/lighting/dirlight.spec.ts',
  'modules/core/test/webgl/adapter/helpers/get-shader-layout.spec.ts',
  'test/browser.ts',
  'test/index.ts',
  'test/modules.ts',
  'test/perf/**',
  'test/render/**'
];
// These specs exercise pure data transforms, layouts, shader assembly, and validation. Running
// them in Node preserves the assertions while avoiding one isolated browser page per file.
const nodeOnlyTestPatterns = [
  'test/examples/poisson-problem.spec.{ts,js}',
  'modules/core/test/webgl/constants/webgl-constant-utils.spec.{ts,js}',
  'modules/core/test/webgl/adapter/helpers/get-shader-layout-from-glsl.spec.{ts,js}',
  'modules/engine/test/gltf/parsers/post-process-gltf-legacy.spec.{ts,js}',
  'modules/shaders/test/modules/volume/volume-raymarch.spec.{ts,js}',
  'test/devtools/**/*.spec.{ts,js}',
  'modules/engine/test/effects/passes/image-adjust-filters/**/*.spec.{ts,js}',
  'modules/engine/test/effects/passes/image-blur-filters/{gaussianblur,zoomblur,tiltshift,triangleblur}.spec.{ts,js}',
  'modules/engine/test/effects/passes/image-warp-filters/**/*.spec.{ts,js}',
  'modules/engine/test/effects/passes/image-fun-filters/**/*.spec.{ts,js}',
  'modules/engine/test/effects/passes/screen-space/dof.spec.{ts,js}',
  'modules/core/test/shadertypes/**/*.spec.{ts,js}',
  'modules/core/test/adapter-utils/{buffer-layout-utils,format-compiler-log,get-attribute-from-layout}.spec.{ts,js}',
  'modules/core/test/adapter/helpers/parse-shader-compiler-log.spec.{ts,js}',
  'modules/core/test/portable/**/*.spec.{ts,js}',
  'modules/core/test/utils/**/*.spec.{ts,js}',
  'modules/engine/test/api/animation/**/*.spec.{ts,js}',
  'modules/engine/test/api/application-utils/**/*.spec.{ts,js}',
  'modules/engine/test/api/debug/**/*.spec.{ts,js}',
  'modules/engine/test/api/geometry/{geometries,geometry,geometry-utils}.spec.{ts,js}',
  'modules/engine/test/api/modules/picking/picking-manager.spec.{ts,js}',
  'modules/engine/test/scenegraph/scenegraph-node.spec.{ts,js}',
  'modules/engine/test/api/utils/**/*.spec.{ts,js}',
  'modules/engine/test/api/shader-inputs.spec.{ts,js}',
  'modules/engine/test/text/text-2d/{text-layout,arrow-text,text-utils}.spec.{ts,js}',
  'modules/engine/test/text/text-3d/**/*.spec.{ts,js}',
  'modules/graph/test/gpu-tables/{gpu-table-model,generated-buffer-batches,table-buffer-planner}.spec.{ts,js}',
  'modules/core/test/webgpu/adapter/helpers/get-vertex-buffer-layout.spec.{ts,js}',
  'modules/core/test/webgpu/adapter/resources/webgpu-render-pass.spec.{ts,js}',
  'modules/core/test/webgpu/wgsl/**/*.spec.{ts,js}',
  'modules/core/test/webgl/adapter/helpers/{parse-shader-compiler-log,webgl-texture-table,webgl-topology-utils}.spec.{ts,js}',
  'modules/core/test/webgl/adapter/device-helpers/webgl-device-info.spec.{ts,js}',
  'modules/core/test/webgl/adapter/webgl-adapter.spec.{ts,js}',
  'modules/core/test/webgl/context/state-tracker/deep-array-equal.spec.{ts,js}',
  'modules/core/test/webgl/utils/**/*.spec.{ts,js}',
  'modules/{graph,engine}/test/arrow/{arrow-column-info,arrow-shader-layout,arrow-input-schema,arrow-splats,arrow-matrix-gpu-vector,arrow-geometry,arrow-model,arrow-paths,arrow-polygon-renderer,arrow-polygon,plain-gpu-table,analyze-arrow-table,arrow-variable-length-attribute-gpu-vector,get-arrow-data,arrow-fixed-size-list}.spec.{ts,js}',
  'modules/geoarrow/test/geoarrow/geoarrow-interleaving.spec.{ts,js}',
  'modules/engine/test/gltf/gltf/{lights,gltf-extension-support,gltf-animator}.spec.{ts,js}',
  'modules/engine/test/gltf/parsers/{parse-gltf-animations,parse-pbr-material,parse-pbr-compressed-texture}.spec.{ts,js}',
  'modules/engine/test/gltf/webgl-to-webgpu/**/*.spec.{ts,js}',
  'modules/graph/test/gpu-vector/gpu-data-evaluator-types.spec.{ts,js}',
  'modules/graph/test/operations/arithmetic-operation.spec.{ts,js}',
  'modules/graph/test/gpu-core/{gpu-scalar,gpu-matvec,gpu-matmul,gpu-elementwise,gpu-coo-to-csr}.spec.{ts,js}',
  'modules/graph/test/utils/{expression,webgpu-dispatch}.spec.{ts,js}',
  'modules/engine/test/splats/{splat-rad-hierarchy,splat-browser-coverage}.spec.{ts,js}',
  'modules/core/test/test-utils/null-device/**/*.spec.{ts,js}',
  'modules/graph/test/geospatial/geospatial-types.spec.{ts,js}',
  'modules/engine/test/experimental/textures/packed-pixels.spec.{ts,js}',
  'modules/engine/test/experimental/webxr/webxr-animation-frame-provider.spec.{ts,js}',
  'modules/shaders/test/api/preprocessor/**/*.spec.{ts,js}',
  'modules/shaders/test/api/shader-generator/**/*.spec.{ts,js}',
  'modules/shaders/test/glsl/**/*.spec.{ts,js}',
  'modules/shaders/test/wgsl/assemble-wgsl-auto-bindings.spec.{ts,js}',
  'modules/shaders/test/api/shader-module/{shader-module-dependencies,shader-module}.spec.{ts,js}',
  'modules/shaders/test/api/{utils/uniform-types,shader-plugin,shader-assembler}.spec.{ts,js}',
  'modules/shaders/test/modules/lighting/{lambert-material,lights,gouraud-material,water-material,phong-material,dirlight,pbr-scene}.spec.{ts,js}',
  'modules/shaders/test/modules/math/{fp16-utils,fp64-utils}.spec.{ts,js}',
  'modules/shaders/test/modules/utils/random.spec.{ts,js}',
  'modules/shaders/test/modules/modules.spec.{ts,js}'
];
const nodeIncludePatterns = [
  'modules/**/*.node.spec.{ts,js}',
  'test/**/*.node.spec.{ts,js}',
  ...nodeOnlyTestPatterns
];
// These plain specs are imported by an existing .node.spec wrapper or register the same shared
// suite as one. Exclude the plain entry point so the shared module graph registers each suite once.
const nodeWrapperSourcePatterns = [
  'modules/{graph,engine}/test/arrow/{arrow-polygon,arrow-polygon-renderer,arrow-splats}.spec.{ts,js}',
  'modules/core/test/adapter/helpers/parse-shader-compiler-log.spec.{ts,js}',
  'modules/core/test/adapter-utils/format-compiler-log.spec.{ts,js}',
  'modules/core/test/shadertypes/data-type-utils.spec.{ts,js}',
  'modules/core/test/shadertypes/textures/texture-layout.spec.{ts,js}',
  'modules/engine/test/api/animation/{animation-mixer,key-frames,morph-targets,timeline}.spec.{ts,js}',
  'modules/engine/test/api/geometry/geometries.spec.{ts,js}',
  'modules/engine/test/api/utils/{deep-equal,split-uniforms-and-bindings}.spec.{ts,js}',
  'modules/engine/test/gltf/gltf/gltf-animator.spec.{ts,js}',
  'modules/engine/test/gltf/parsers/parse-gltf-animations.spec.{ts,js}',
  'modules/engine/test/gltf/webgl-to-webgpu/convert-webgl-sampler.spec.{ts,js}',
  'modules/shaders/test/api/shader-generator/{captialize,generate-shader}.spec.{ts,js}',
  'modules/shaders/test/glsl/shader-utils.spec.{ts,js}',
  'modules/shaders/test/api/preprocessor/preprocessor.spec.{ts,js}',
  'modules/shaders/test/modules/lighting/{gouraud-material,lambert-material,lights,phong-material}.spec.{ts,js}',
  'modules/engine/test/splats/{splat-browser-coverage,splat-rad-hierarchy}.spec.{ts,js}',
  'modules/graph/test/gpu-tables/gpu-table-model.spec.{ts,js}',
  'modules/core/test/webgl/adapter/helpers/{parse-shader-compiler-log,webgl-topology-utils}.spec.{ts,js}'
];
const nodeCoverageIncludePatterns = [
  ...nodeOnlyTestPatterns,
  ...nodeWrapperSourcePatterns.map(pattern => pattern.replace('.spec.', '.node.spec.'))
];
// These native Node suites exercise production branches that no browser-backed spec reaches. Keep
// this list focused: Istanbul remapping for the complete Node graph takes several minutes.
const nodeCoverageNativePatterns = [
  'test/dev-modules/**/*.node.spec.{ts,js}',
  'modules/engine/test/scenegraph/node-paths.node.spec.{ts,js}',
  'modules/engine/test/scenegraph/physics-controller.node.spec.{ts,js}',
  'modules/engine/test/gltf/gltf/gltf-animated-crowd.node.spec.{ts,js}',
  'modules/anari/test/{gltf-import,scene-export,scene-interchange}.node.spec.{ts,js}',
  'modules/{graph,engine}/test/arrow/{arrow-colors,arrow-gpu-conversion,arrow-gpu-data,arrow-renderer-preparation}.node.spec.{ts,js}',
  'modules/engine/test/arrow/geoarrow/{geoarrow-dense-union,arrow-polygon-tessellation}.node.spec.{ts,js}',
  'modules/engine/test/splats/{splat-renderer,gpu-paged-splat-renderer,splat-residency,splat-hierarchy}.node.spec.{ts,js}',
  'modules/graph/test/gpu-core/gpu-command-graph-{history,passes,planning}.node.spec.{ts,js}',
  'modules/graph/test/operations/{cast-data,convert-colors}.node.spec.{ts,js}',
  'modules/deck-arrow-layers/test/layers/arrow-layers.node.spec.{ts,js}',
  'modules/deck-gpu-layers/test/materialized-projection-contract.node.spec.{ts,js}',
  'modules/graph/test/gpu-raster/{gpu-raster-tile-source,gpu-raster-tile-cache,gpu-raster-cross-tile-components}.node.spec.{ts,js}',
  'modules/graph/test/gpu-sql/gpu-sql.node.spec.{ts,js}'
];
const nodeCoveragePatterns = [
  ...nodeCoverageIncludePatterns,
  ...nodeCoverageNativePatterns
];
// Benchmarks answer performance questions but do not add stable correctness coverage. Keep them
// out of every pull request's instrumented browser run and expose them through an opt-in project.
const browserBenchmarkTestPatterns = [
  'modules/graph/test/gpu-sfm/capture-benchmark.spec.ts',
  'modules/engine/test/splat-training/capture-benchmark.spec.ts',
  'modules/deck-gpu-layers/test/gpu-projected-point-performance.spec.ts',
  'modules/engine/test/lighting/ambient-occlusion-benchmark.spec.ts',
  'modules/engine/test/effects/screen-space-effects-benchmark.spec.ts',
  'modules/graph/test/arrow/h3-boundary-resident-benchmark.spec.ts',
  'modules/graph/test/arrow/arrow-gpu-external-benchmark.spec.ts',
  'modules/graph/test/gpu-dataframe/gpu-vector-expression-benchmark.spec.ts',
  'modules/graph/test/gpu-sql/gpu-join-projection-benchmark.spec.ts',
  'modules/engine/test/lighting/indirect-convergence.spec.ts',

  'modules/graph/test/experimental/simulation/scientific-flow-benchmark.spec.ts',
  'modules/graph/test/experimental/simulation/scientific-flow-gfs-benchmark.spec.ts',
  'modules/graph/test/gpu-core/gpu-kernel-benchmark.spec.ts',
  'modules/graph/test/gpu-core/gpu-fragmentation-benchmark.spec.ts',
  'modules/graph/test/gpu-core/gpu-group-aggregation-benchmark.spec.ts',
  'modules/graph/test/gpu-core/gpu-spatial-query-benchmark.spec.ts',
  'modules/graph/test/gpu-core/gpu-workgroup-reduction-benchmark.spec.ts',
  'modules/graph/test/gpu-core/gpu-workgroup-scan-benchmark.spec.ts',
  'modules/graph/test/gpu-dataframe/gpu-data-frame-batch-scaling-benchmark.spec.ts',
  'modules/graph/test/gpu-graph/gpu-graph-benchmark.spec.ts',
  'modules/graph/test/gpu-project/projection-benchmark.spec.ts',
  'modules/graph/test/gpu-project/projection-performance.spec.ts',
  'modules/graph/test/gpu-project/projection-conic-performance.spec.ts',
  'modules/graph/test/gpu-project/projection-routing-performance.spec.ts',
  'modules/graph/test/gpu-project/projection-table-performance.spec.ts',
  'modules/graph/test/gpu-project/projection-program-benchmark.spec.ts'
];
const runBrowserBenchmarks = process.env.LUMA_TEST_BROWSER_BENCHMARKS === 'true';
const browserTestGroup = getBrowserTestGroup(process.env.LUMA_TEST_BROWSER_GROUP);
const browserIncludePatterns = browserTestGroup === 'render-conformance'
  ? RENDER_CONFORMANCE_TEST_PATTERNS
  : browserTestGroup === 'physics-endurance'
  ? PHYSICS_ENDURANCE_TEST_PATTERNS
  : browserTestGroup === 'physics'
  ? PHYSICS_TEST_PATTERNS
  : browserTestGroup === 'compute'
    ? COMPUTE_TEST_PATTERNS
    : ['modules/**/*.spec.{ts,js}', 'test/**/*.spec.{ts,js}'];
// Upstream Istanbul sends the full coverage map for each test file.
const reuseComputeContext =
  process.env.LUMA_TEST_BROWSER_COVERAGE !== 'true' &&
  ['compute', 'physics', 'physics-endurance'].includes(browserTestGroup);
const runNodeCoverage = process.env.LUMA_TEST_NODE_COVERAGE === 'true';
const browserExcludePatterns = [
  ...getReleaseQualificationExcludes(browserTestGroup),
  ...(browserTestGroup === 'general' ? RENDER_CONFORMANCE_TEST_PATTERNS : []),
  'modules/**/*.node.spec.{ts,js}',
  'test/**/*.node.spec.{ts,js}',
  ...browserBenchmarkTestPatterns,
  ...nodeOnlyTestPatterns,
  ...excludePatterns,
  ...(browserTestGroup === 'general' ? COMPUTE_TEST_PATTERNS : []),
  ...(browserTestGroup === 'compute' ? PHYSICS_TEST_PATTERNS : []),
  ...(browserTestGroup === 'physics' ? PHYSICS_ENDURANCE_TEST_PATTERNS : [])
];
const launchArguments = [
  '--enable-unsafe-webgpu',
  '--ignore-gpu-blocklist',
  ...(process.env.CI && process.platform === 'linux'
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : [])
];

const vitestConfig = getVitestConfig({
  excludePatterns,
  launchOptions: {
    channel: 'chromium',
    args: launchArguments
  },
  overrides: {
    // Keep Deck and its published 9.x shader dependency in Vite's graph so their core
    // imports resolve to the same workspace runtime. This does not alias the old shader package.
    ssr: {noExternal: ['@deck.gl/core', '@deck.gl/layers', '@luma.gl/shadertools']},
    // loaders.gl's optional writer peer must remain importable without installing its 33 MB CLI.
    // Disabling discovery keeps Vite from restarting a CI shard when it first encounters zod.
    optimizeDeps: {
      exclude: ['@deck.gl/core', '@deck.gl/layers', '@luma.gl/shadertools'],
      // Keep source packages visible while bundling their CommonJS dependencies.
      include: ['ml-matrix', '@deck.gl/layers > earcut', '@math.gl/dggs > open-location-code', '@math.gl/geospatial > cdt2d'],
      noDiscovery: true
    }
  },
  projects: {
    node: {
      test: {
        color: 'blue',
        browser: {enabled: false},
        // Node tests restore the globals they replace, so workers can safely reuse their module
        // graph. This avoids rebuilding the full monorepo graph in a child process for every file.
        pool: 'threads',
        isolate: false,
        // Istanbul transforms use substantial memory. Bound the focused coverage pass so it is
        // stable on GitHub's two-core runners without changing the fast default Node command.
        ...(runNodeCoverage ? {maxWorkers: 2} : {}),
        ...(process.env.LUMA_TEST_NODE_MAX_WORKERS
          ? {maxWorkers: Number(process.env.LUMA_TEST_NODE_MAX_WORKERS)}
          : {}),
        include: runNodeCoverage ? nodeCoveragePatterns : nodeIncludePatterns,
        exclude: [
          ...excludePatterns,
          ...nodeWrapperSourcePatterns,
          ...(process.env.LUMA_TEST_NODE_SKIP_COVERED === 'true' ? nodeCoveragePatterns : [])
        ]
      }
    },
    browser: {
      test: {
        color: 'green',
        environment: 'node',
        // Only audited compute groups reuse devices/modules; UI and lifecycle tests stay isolated.
        isolate: !reuseComputeContext,
        restoreMocks: reuseComputeContext,
        // Native input needs foreground focus; concurrent pages also contend for one GPU.
        // Match CI locally instead of scaling GPU/UI concurrency with the CPU core count.
        fileParallelism: false,
        setupFiles: ['./test/utils/browser-process-shim.mjs'],
        include: runBrowserBenchmarks
          ? browserBenchmarkTestPatterns
          : browserIncludePatterns,
        exclude: runBrowserBenchmarks ? excludePatterns : browserExcludePatterns
      }
    },
    headless: {
      test: {
        color: 'cyan',
        environment: 'node',
        // Only audited compute groups reuse devices/modules; UI and lifecycle tests stay isolated.
        isolate: !reuseComputeContext,
        restoreMocks: reuseComputeContext,
        // Native input needs foreground focus; concurrent pages also contend for one GPU.
        // Match CI locally instead of scaling GPU/UI concurrency with the CPU core count.
        fileParallelism: false,
        setupFiles: ['./test/utils/browser-process-shim.mjs'],
        include: runBrowserBenchmarks
          ? browserBenchmarkTestPatterns
          : browserIncludePatterns,
        exclude: runBrowserBenchmarks ? excludePatterns : browserExcludePatterns
      }
    }
  },
  coverage: {
    provider: 'istanbul',
    // Browser coverage owns the all-files denominator. The focused Node pass only reports files
    // loaded by its selected specs; remapping every source adds minutes of duplicate work.
    ...(runNodeCoverage ? {} : {include: ['modules/**/src/**/*.{js,ts,tsx}']}),
    exclude: [
      '**/*.d.ts',
      '**/*.map',
      '**/*.{bundle,min}.{js,ts}',
      '**/{build,coverage,dist,node_modules,vendor,vendored}/**',
      'dev-modules/**',
      'examples/**',
      'scripts/**',
      'website/**',
      'test/**',
      'modules/**/test/**'
    ],
    excludeAfterRemap: true
  }
});

// getVitestConfig installs the repository's TypeScript path aliases before applying overrides.
// Append the optional peer alias here so those source aliases remain available to browser tests.
const configuredAliases = vitestConfig.resolve?.alias;
vitestConfig.resolve = {
  ...vitestConfig.resolve,
  alias: [
    ...(Array.isArray(configuredAliases) ? configuredAliases : []),
    {find: 'texture-compressor', replacement: optionalTextureCompressorShim}
  ]
};

// Vitest selects its sharding sequencer from the root test config before it groups files by
// project. Project-level sequence settings only affect ordering after files have been sharded.
vitestConfig.test = {
  ...vitestConfig.test,
  sequence: {...vitestConfig.test?.sequence, sequencer: BrowserTestSequencer}
};

export default vitestConfig;
