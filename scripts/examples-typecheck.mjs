import {mkdtempSync, readdirSync, existsSync, readFileSync, writeFileSync, rmSync} from 'fs';
import {join} from 'path';
import {tmpdir} from 'os';
import {spawnSync} from 'child_process';
import {fileURLToPath} from 'url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const examplesRoot = join(repoRoot, 'examples');
const tscPath = join(repoRoot, 'node_modules', '.bin', 'tsc');
const SUPPORTED_EXAMPLE_WORKSPACES = new Set([
  'gltf/features',
  'api/blending',
  'gltf/physics',
  'gltf/authored-scene-stress',
  'deck/gltf-interactivity',
  'api/multi-canvas',
  'api/render-bundles',
  'api/texture-compressed',
  'api/texture-sampling',
  'api/texture-tester',
  'arrow/arrow-columns',
  'arrow/arrow-geoarrow',
  'arrow/arrow-lines',
  'arrow/arrow-mesh-geometry',
  'arrow/arrow-particles',
  'arrow/arrow-points',
  'arrow/arrow-polygons',
  'experimental/fluid-foundry',
  'experimental/fp64',
  'experimental/three',
  'experimental/advanced-effects',
  'experimental/deferred-rendering',
  'experimental/gpu-frustum-culling',
  'experimental/gpu-sphere-world',
  'experimental/gpu-rigid-body-world',
  'experimental/physics-stress',
  'experimental/physics-batch',
  'experimental/vector-observatory',
  'experimental/gpu-pool',
  'experimental/gpu-trace-viewer',
  'deck/gpu-spatial-taxi',
  'deck/gpu-culled-trace',
  'experimental/gpu-sort',
  'experimental/spectral-caustics',
  'experimental/volumetric-fire-forge',
  'experimental/virtual-geometry-canyon',
  'api/video-texture',
  'experimental/webxr-kaleidoscope',
  'integrations/hello-react',
  'experimental/antialiasing',
  'gltf/audio',
  'showcase/algebraic-varieties',
  'anari/scenes',
  'showcase/dof',
  'showcase/gaussian-splats',
  'showcase/billion-point-spatial-atlas',
  'showcase/lightstorm-megacity',
  'showcase/llm-network',
  'showcase/million-row-crossfilter',
  'showcase/tempest-ocean',
  'showcase/vector-field-lab',
  'showcase/packet-spraying',
  'showcase/persistence',
  'showcase/raster-lab',
  'showcase/spectral-wave-lab',
  'tutorials/hello-instanced-cubes',
  'tutorials/hello-instancing',
  'tutorials/hello-triangle',
  'tutorials/hello-triangle-geometry',
  'tutorials/hello-two-cubes',
  'tutorials/shader-injection',
  'tutorials/shader-modules',
  'tutorials/slang-shaders',
  'tutorials/slang-particles',
  'tutorials/transform',
  'tutorials/transform-feedback'
]);

const PACKAGE_FREE_EXAMPLE_WORKSPACES = new Set(['showcase/raster-lab','tutorials/slang-particles']);
const NATIVE_TYPESCRIPT_CONFIG_WORKSPACES = new Set([
  'experimental/gpu-rigid-body-world',
  'experimental/physics-stress',
  'experimental/physics-batch',
  'experimental/vector-observatory',
  'deck/gltf-interactivity',
  'experimental/gpu-sphere-world',
  'experimental/gpu-pool',
  'api/multi-canvas',
  'experimental/fp64',
  'experimental/three',
  'anari/scenes',
  'showcase/raster-lab',
  'showcase/spectral-wave-lab'
]);

const SHARED_COMPILER_OPTIONS = {
  noEmit: true,
  typeRoots: [join(repoRoot, 'node_modules'), join(repoRoot, 'node_modules/@types')],
  types: ['@webgpu/types', 'node'],
  strict: false,
  noImplicitAny: false,
  noImplicitThis: false,
  strictBindCallApply: false,
  strictFunctionTypes: false,
  useUnknownInCatchVariables: false,
  strictNullChecks: false,
  strictPropertyInitialization: false,
  noFallthroughCasesInSwitch: false,
  noImplicitOverride: false,
  noImplicitReturns: false,
  noPropertyAccessFromIndexSignature: false,
  noUnusedLocals: false,
  moduleResolution: 'bundler',
  jsx: 'react-jsx',
  paths: {
    '@luma.gl/graph/arrow/adapters': [join(repoRoot, 'modules/graph/dist/arrow/adapters.d.ts')],
    '@luma.gl/graph/arrow': [join(repoRoot, 'modules/graph/dist/arrow/index.d.ts')],
    '@luma.gl/engine/arrow': [join(repoRoot, 'modules/engine/dist/arrow/index.d.ts')],
    '@deck.gl-community/arrow-layers': [join(repoRoot, 'modules/deck-arrow-layers/src/index.ts')],
    '@deck.gl-community/arrow-layers/*': [join(repoRoot, 'modules/deck-arrow-layers/src/*')],
    '@deck.gl-community/gpu-layers': [join(repoRoot, 'modules/deck-gpu-layers/src/index.ts')],
    '@deck.gl-community/gpu-layers/*': [join(repoRoot, 'modules/deck-gpu-layers/src/*')],
    '@luma.gl/graph/gpu-simple-graph/cpu': [join(repoRoot, 'modules/graph/dist/gpu-simple-graph/operations/cpu/index.d.ts')],
    '@luma.gl/graph/gpu-simple-graph/webgl': [join(repoRoot, 'modules/graph/dist/gpu-simple-graph/operations/webgl/index.d.ts')],
    '@luma.gl/graph/gpu-simple-graph/webgpu': [join(repoRoot, 'modules/graph/dist/gpu-simple-graph/operations/webgpu/index.d.ts')],
    '@luma.gl/graph/gpu-simple-graph': [join(repoRoot, 'modules/graph/dist/gpu-simple-graph/index.d.ts')],
    '@luma.gl/graph/*': [join(repoRoot, 'modules/graph/dist/*')],
    '@luma.gl/engine/splats': [join(repoRoot, 'modules/engine/src/splats/index.ts')],
    '@luma.gl/engine/splats/*': [join(repoRoot, 'modules/engine/src/splats/*')],
    '@luma.gl/engine/splats/training': [join(repoRoot, 'modules/engine/src/splats/training/index.ts')],
    '@luma.gl/engine/splats/training/*': [join(repoRoot, 'modules/engine/src/splats/training/*')],
  }
};

const AMBIENT_MODULE_DECLARATIONS = `declare module '*.css';
declare module '*.png';
declare module '*.jpg';
declare module '*.gif';
declare module '*.glb';
`;

function getExampleWorkspaces() {
  const workspaces = [];

  for (const category of readdirSync(examplesRoot, {withFileTypes: true})) {
    if (!category.isDirectory()) {
      continue;
    }

    const categoryPath = join(examplesRoot, category.name);
    for (const example of readdirSync(categoryPath, {withFileTypes: true})) {
      if (!example.isDirectory()) {
        continue;
      }

      const workspacePath = join(categoryPath, example.name);
      const packageJsonPath = join(workspacePath, 'package.json');
      const workspaceId = `${category.name}/${example.name}`;
      const hasPackageManifest = existsSync(packageJsonPath);
      if (!hasPackageManifest && !PACKAGE_FREE_EXAMPLE_WORKSPACES.has(workspaceId)) {
        continue;
      }

      // Keep the CI signal focused on examples that already have clean compile coverage.
      // The remaining examples still carry unrelated type debt and can be added incrementally.
      if (!SUPPORTED_EXAMPLE_WORKSPACES.has(workspaceId)) {
        continue;
      }

      const packageJson = hasPackageManifest
        ? JSON.parse(readFileSync(packageJsonPath, 'utf8'))
        : {};
      workspaces.push({
        name: packageJson.name ?? `${category.name}/${example.name}`,
        workspaceId,
        workspacePath
      });
    }
  }

  return workspaces;
}

function createTempTypecheckConfig(workspaces) {
  const tempDirectory = mkdtempSync(join(tmpdir(), 'luma-examples-typecheck-'));
  const ambientTypesPath = join(tempDirectory, 'ambient.d.ts');
  const tsconfigPath = join(tempDirectory, 'tsconfig.json');
  const includedFiles = workspaces.flatMap(({workspacePath}) => [
    `${workspacePath}/**/*.ts`,
    `${workspacePath}/**/*.tsx`,
    `${workspacePath}/**/*.d.ts`
  ]);
  const excludedFiles = workspaces.flatMap(({workspacePath}) => [
    `${workspacePath}/node_modules`,
    `${workspacePath}/dist`,
    `${workspacePath}/vite.config.ts`
  ]);

  writeFileSync(ambientTypesPath, AMBIENT_MODULE_DECLARATIONS);
  writeFileSync(
    tsconfigPath,
    JSON.stringify(
      {
        extends: join(repoRoot, 'tsconfig.json'),
        compilerOptions: SHARED_COMPILER_OPTIONS,
        include: [...includedFiles, ambientTypesPath],
        exclude: excludedFiles
      },
      null,
      2
    )
  );

  return {tempDirectory, tsconfigPath};
}

function runTypecheck(tsconfigPath, description) {
  console.log(`Typechecking ${description}`);
  const result = spawnSync(tscPath, ['-p', tsconfigPath, '--noEmit'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: 'pipe'
  });

  if (result.status !== 0) {
    process.stderr.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    return false;
  }

  return true;
}

function typecheckWorkspaces(workspaces) {
  if (workspaces.length === 0) {
    return true;
  }

  const {tempDirectory, tsconfigPath} = createTempTypecheckConfig(workspaces);

  try {
    return runTypecheck(tsconfigPath, `${workspaces.length} example workspaces together`);
  } finally {
    rmSync(tempDirectory, {recursive: true, force: true});
  }
}

const workspaces = getExampleWorkspaces();

console.log(
  `Typechecking ${workspaces.length} example workspace${workspaces.length === 1 ? '' : 's'}: ${workspaces
    .map(workspace => workspace.workspaceId)
    .join(', ')}`
);

const sharedConfigurationWorkspaces = workspaces.filter(
  ({workspaceId}) => !NATIVE_TYPESCRIPT_CONFIG_WORKSPACES.has(workspaceId)
);
const nativeConfigurationWorkspaces = workspaces.filter(({workspaceId}) =>
  NATIVE_TYPESCRIPT_CONFIG_WORKSPACES.has(workspaceId)
);
let allPassed = typecheckWorkspaces(sharedConfigurationWorkspaces);

for (const {name, workspacePath} of nativeConfigurationWorkspaces) {
  allPassed = runTypecheck(join(workspacePath, 'tsconfig.json'), name) && allPassed;
}

if (!allPassed) {
  process.exitCode = 1;
}
