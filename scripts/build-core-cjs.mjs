// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {transform} from 'esbuild';

// Preserve one module graph across core, backend, constants, and optional debug
// entry points. Separate bundled entry points would duplicate classes and hooks.
const distributionDirectory = new URL('../modules/core/dist/', import.meta.url);
await writeCommonJSModules(distributionDirectory);
await writeCommonJSModules(new URL('../modules/shaders/dist/', import.meta.url));
await writeCommonJSModules(new URL('../modules/anari/dist/', import.meta.url));
await writeCommonJSModules(new URL('../modules/slang/dist/', import.meta.url));

await writeCommonJSModules(new URL('../modules/graph/dist/', import.meta.url));
await writeCommonJSModules(new URL('../modules/engine/dist/', import.meta.url));

async function writeCommonJSModules(directory) {
  const files = await readdir(directory, {recursive: true});
  await Promise.all(files.filter(file => file.endsWith('.js')).map(async file => {
    const source = await readFile(new URL(file, directory), 'utf8');
    const rewrittenSource = source.replace(
      /((?:from\s+|import\s*(?:\(\s*)?)['"])(\.[^'"]+)\.js(['"])/g,
      '$1$2.cjs$3'
    );
    const {code} = await transform(rewrittenSource, {
      format: 'cjs',
      platform: 'node',
      target: 'node16',
      sourcefile: fileURLToPath(new URL(file, directory))
    });
    await writeFile(new URL(file.replace(/\.js$/, '.cjs'), directory), code);
  }));
}

const require = createRequire(import.meta.url);
const coreApi = require(fileURLToPath(new URL('index.cjs', distributionDirectory)));
const publicCoreApi = require('@luma.gl/core/api');
assert.deepEqual(Object.keys(coreApi).sort(), Object.keys(publicCoreApi).sort());
for (const name of Object.keys(coreApi)) {
  assert.equal(coreApi[name], publicCoreApi[name], name);
}
for (const backend of ['webgl', 'webgpu']) {
  const deviceClassName = backend === 'webgl' ? 'WebGLDevice' : 'WebGPUDevice';
  const implementation = await import(
    new URL(`${backend}/adapter/${backend}-device.cjs`, distributionDirectory)
  );
  assert.equal(typeof implementation[deviceClassName], 'function');
  assert(implementation[deviceClassName].prototype instanceof coreApi.Device);
}
process.stdout.write('Verified CommonJS device identity and dynamic imports.\n');

// The focused graph entry point must reuse all core authoring and scheduler constructors.
// Bundling it separately would make instanceof checks depend on the import path.
const graphDistributionDirectory = new URL('../modules/graph/dist/', import.meta.url);
const graphApi = require('@luma.gl/graph/api');
const gpuCoreApi = require('../modules/graph/dist/gpu-core/index.cjs');
for (const name of Object.keys(graphApi)) {
  if (name in gpuCoreApi) assert.equal(graphApi[name], gpuCoreApi[name]);
}
assert.equal('GPUScan' in graphApi, false);
for (const [entry, names] of [
  ['gpu-primitives', ['GPUScanUint64', 'GPUUint32Gather', 'GPUByteRangeGather', 'GPUHashIndex', 'GPUHashJoin']],
  ['api', ['GPURecordBatch', 'GPUTable', 'GPUBatchHashJoin']],
  ['gpu-parse', ['GPULZByteDecompressor', 'GPULZByteBatchDecompressor']]
]) {
  const commonJS = require(`@luma.gl/graph/${entry}`);
  const ecmaScript = await import(`@luma.gl/graph/${entry}`);
  for (const name of names) {
    assert.equal(typeof commonJS[name], 'function');
    assert.equal(typeof ecmaScript[name], 'function');
  }
}
for (const name of ['GPU_LZ_BYTE_DESCRIPTOR_WORDS', 'GPU_LZ_BYTE_BATCH_JOB_WORDS']) {
  assert.equal(typeof require('@luma.gl/graph/gpu-parse')[name], 'number');
  assert.equal((await import('@luma.gl/graph/gpu-parse'))[name], require('@luma.gl/graph/gpu-parse')[name]);
}
const graphEsm = await import('@luma.gl/graph/api');
const gpuCoreEsm = await import(new URL('gpu-core/index.js', graphDistributionDirectory));
for (const name of ['CompiledGPUGraph', 'GPUGraphState', 'GPUGraphTextureView', 'GPUGraphTextureViewRef']) {
  assert.equal(typeof graphApi[name], 'function');
  assert.equal(graphApi[name], gpuCoreApi[name]);
  assert.equal(graphEsm[name], gpuCoreEsm[name]);
}
for (const name of ['gpuExpression', 'gpuUpload', 'gpuCopy', 'gpuDrawFullscreen', 'gpuCompact']) {
  assert.equal(typeof graphApi[name][graphApi.gpuGraphOperationConfiguration], 'function');
  assert.equal('bind' in graphApi[name], false);
  assert.equal(graphApi[name], gpuCoreApi[name]);
  assert.equal(graphEsm[name], gpuCoreEsm[name]);
}
for (const api of [graphApi, graphEsm, gpuCoreApi, gpuCoreEsm]) {
  const graph = new api.GPUGraph();
  assert.equal(graph.addInput('image', {type: 'texture', format: 'rgba8unorm'}).format, 'rgba8unorm');
  const scope = graph.createScope({id: 'scale'}).add(api.gpuExpression, {
    output: 'doubled',
    expression: 'values * 2'
  });
  graph.add(scope);
  assert.equal(graph.operationTree[0].id, 'scale');
  assert.equal(graph.operationTree[0].children.length, 1);
}
process.stdout.write('Verified expression operation exports in ESM and CommonJS.\n');


// Public renderer facades and experimental aggregates preserve constructor identity.
const anariDistributionDirectory = new URL('../modules/anari/dist/', import.meta.url);
const anariApi = require('@luma.gl/anari/api');
const anariEsm = await import('@luma.gl/anari/api');
for (const entry of [anariApi, anariEsm]) assert.equal(typeof entry.ANARIDevice, 'function');
const slangApi = require('@luma.gl/slang/api');
const slangEsm = await import('@luma.gl/slang/api');
for (const entry of [slangApi, slangEsm]) assert.equal(typeof entry.transpileSlang, 'function');
for (const specifier of ['@luma.gl/anari', '@luma.gl/slang']) {
  assert.throws(() => require.resolve(specifier), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
  await assert.rejects(import(specifier), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
}
for (const entryPoint of ['forward', 'deferred', 'raytrace', 'raymarch']) {
  const facade = require(fileURLToPath(new URL(`${entryPoint}.cjs`, anariDistributionDirectory)));
  for (const [name, value] of Object.entries(facade)) {
    assert.equal(value, anariApi[name]);
  }
}
for (const name of ['models', 'simulation']) {
  const facade = require(`@luma.gl/graph/gpu-${name}`);
  const implementation = require(fileURLToPath(new URL(`experimental/${name}/index.cjs`, graphDistributionDirectory)));
  for (const [exportName, value] of Object.entries(implementation)) {
    assert.equal(value, facade[exportName]);
  }
}

// Dynamic resource facades preserve identity; engine owns shader-module convenience APIs.
const engineApi = require('@luma.gl/engine/api');
const enginePublicEsm = await import('@luma.gl/engine/api');
for (const [rootExports, apiExports] of [
  [require('@luma.gl/engine'), {...engineApi, ...require('@luma.gl/engine/scenegraph')}],
  [await import('@luma.gl/engine'), {...await import('@luma.gl/engine/api'), ...await import('@luma.gl/engine/scenegraph')}]
]) {
  // The deprecated root forwards legacy names. New APIs belong on the canonical subpaths.
  const newScenegraphExports = ['Scenegraph', 'ScenegraphAsset', 'ScenegraphBatch', 'compareSceneDrawOrder', 'getScenegraphDepth'];
  const apiOnlyExports = ['ComparisonSplitter', 'FlatController', 'RectangleSelectController', 'HTMLTexture', 'RGBADecoder', 'TEXTURE_FORMAT_PIXEL_DECODERS', 'TableTransform', 'GPUTableModel', 'GPUTableGeometry'];
  const legacyNames = Object.keys(apiExports).filter(
    name => !newScenegraphExports.includes(name) && !apiOnlyExports.includes(name)
  );
  assert.deepEqual(Object.keys(rootExports).sort(), legacyNames.sort());
  for (const name of legacyNames) {
    assert.equal(rootExports[name], apiExports[name], name);
  }
}
for (const name of ['Computation', 'ShaderInputs', 'BufferTransform', 'TextureTransform', 'GPUVectorModel', 'GPUVectorGeometry', 'getGPUVectorModelBatches', 'validateGPUVectorBatchStructure']) {
  assert.equal(typeof engineApi[name], 'function');
  assert.equal(name in graphApi, false);
}
assert(engineApi.Model.prototype instanceof engineApi.GPUVectorModel);
process.stdout.write('Verified CommonJS execution primitive identity.\n');

await import('./verify-package-layering.mjs');

// Optional resource conveniences preserve identity across all compatibility exports.
const [coreEsm, engineEsm, executionEsm] = await Promise.all([
  import('../modules/core/dist/index.js'),
  import('../modules/engine/dist/index.js'),
  graphEsm
]);
for (const name of ['DynamicBuffer', 'DynamicTexture']) {
  assert.equal(typeof graphApi[name], 'function');
  assert.equal(graphApi[name], engineApi[name]);
  assert.equal(executionEsm[name], engineEsm[name]);
  assert(!(name in coreApi));
  assert(!(name in coreEsm));
}
assert.throws(() => require('@luma.gl/core/dynamic'), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
await assert.rejects(import('@luma.gl/core/dynamic'), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
process.stdout.write('Verified graph dynamic resource identity in ESM and CommonJS.\n');

// Shader-module conveniences remain engine-owned in both module formats.
for (const name of ['Computation', 'ShaderInputs']) {
  assert.equal(typeof engineEsm[name], 'function');
  assert(!(name in executionEsm));
}

// Kernel execution helpers are exported only by graph, in both module formats.
for (const name of ['Kernel', 'RenderKernel']) {
  assert.equal(typeof graphApi[name], 'function');
  assert.equal(typeof executionEsm[name], 'function');
  assert(!(name in engineApi));
  assert(!(name in engineEsm));
  assert(!(name in coreApi));
  assert(!(name in coreEsm));
}
process.stdout.write('Verified graph kernel export ownership.\n');

// The lightweight browser entry shares existing CommonJS device singleton implementations.
const testUtilities = require('../modules/core/dist/test-utils/index.cjs');
const deviceTestUtilities = require('@luma.gl/core/test-utils');
const legacyTestUtilities = require('@luma.gl/core/test-utils-legacy');
assert.equal(typeof legacyTestUtilities.createTestDevice, 'function');
assert(!('createTestDevice' in testUtilities));
assert(!('SnapshotTestRunner' in testUtilities));
for (const name of ['getWebGPUTestDevice', 'NullDevice', 'nullAdapter']) {
  assert.equal(deviceTestUtilities[name], testUtilities[name]);
}
process.stdout.write('Verified device helper CommonJS identities.\n');

// glTF subpaths reuse engine scenegraph constructors in both module formats.
const gltfApi = require('@luma.gl/engine/gltf');
const gltfPhysicsApi = require('@luma.gl/engine/gltf/physics');
const gltfEsm = await import('../modules/engine/dist/gltf/index.js');
assert.equal(typeof gltfApi.createScenegraphsFromGLTF, 'function');
assert.equal(typeof gltfEsm.createScenegraphsFromGLTF, 'function');
assert.equal(typeof gltfPhysicsApi.parseGLTFPhysics, 'function');
assert(!('createScenegraphsFromGLTF' in engineApi));

// Splat support is an explicit engine subpath sharing the existing model hierarchy.
const splatApi = require('@luma.gl/engine/splats');
const splatEsm = await import('../modules/engine/dist/splats/index.js');
assert.equal(typeof splatApi.SplatRenderer, 'function');
assert.equal(typeof splatApi.GPUSplatData, 'function');
assert.equal(typeof splatEsm.SplatRenderer, 'function');
assert(!('SplatRenderer' in engineApi));

// Training is available only through its dedicated entry point in both module systems.
const trainingApi = require('@luma.gl/engine/splats/training');
const trainingEsm = await import('@luma.gl/engine/splats/training');
for (const name of ['trainSplatScene', 'addPerspectiveSplatTiles', 'addDifferentiableSplatTiles', 'binDifferentiableSplatTiles']) {
  assert.equal(typeof trainingApi[name], 'function');
  assert.equal(typeof trainingEsm[name], 'function');
  for (const renderingApi of [engineApi, engineEsm, splatApi, splatEsm]) assert(!(name in renderingApi));
}


// Optional text subpaths share engine constructors without widening the root API.
const textApi = require('@luma.gl/engine/text');
const textFontsApi = require('@luma.gl/engine/text/fonts');
for (const name of ['HTMLTexture', 'RGBADecoder', 'TEXTURE_FORMAT_PIXEL_DECODERS']) {
  assert(name in engineApi);
  assert(name in enginePublicEsm);
}
const textGeometryApi = require('@luma.gl/engine/text/3d');
const textExperimentalApi = require('@luma.gl/engine/text/experimental');
const textEsm = await import('@luma.gl/engine/text');
const textFontsEsm = await import('@luma.gl/engine/text/fonts');
const textGeometryEsm = await import('@luma.gl/engine/text/3d');
const textExperimentalEsm = await import('@luma.gl/engine/text/experimental');
assert.equal(textEsm.buildSdfFontAtlas, textFontsEsm.buildSdfFontAtlas);
assert(textGeometryEsm.Text3DGeometry.prototype instanceof engineEsm.Geometry);
assert(textExperimentalEsm.TextStorageModel.prototype instanceof engineEsm.Model);
const text2dApi = require('@luma.gl/engine/text/2d');
const text2dEsm = await import('@luma.gl/engine/text/2d');
assert.equal(typeof text2dApi.TextRenderer, 'function');
assert.equal(typeof text2dEsm.TextRenderer, 'function');
assert(!('TextRenderer' in textApi));
assert(!('TextRenderer' in textEsm));
assert.equal(textApi.buildSdfFontAtlas, textFontsApi.buildSdfFontAtlas);
assert(textGeometryApi.Text3DGeometry.prototype instanceof engineApi.Geometry);
assert(textExperimentalApi.TextStorageModel.prototype instanceof engineApi.Model);
assert(!('TextRenderer' in engineApi));
assert(!('Text3DGeometry' in engineApi));
process.stdout.write('Verified optional text subpaths and engine constructor identity.\n');

// Effects are optional definitions sharing shader-pass identity with both module formats.
const effectsApi = require('@luma.gl/engine/effects');
const effectsEsm = await import('../modules/engine/dist/effects/index.js');
for (const name of ['bloom', 'toneMapping', 'gtao']) {
  assert.equal(typeof effectsApi[name], 'object');
  assert.equal(typeof effectsEsm[name], 'object');
  assert.equal(name in engineApi, false);
  assert.equal(name in engineEsm, false);
}
const bloomImplementation = require('../modules/engine/dist/effects/passes/postprocessing/image-blur-filters/bloom.cjs');
const bloomImplementationEsm = await import('../modules/engine/dist/effects/passes/postprocessing/image-blur-filters/bloom.js');
assert.equal(effectsApi.bloom, bloomImplementation.bloom);
assert.equal(effectsEsm.bloom, bloomImplementationEsm.bloom);
process.stdout.write('Verified optional effects subpath and shader-pass identity.\n');

// Language entry points must share assembler constructors with the package root.
const shadersApi = require('../modules/shaders/dist/index.cjs');
assert.equal(require('@luma.gl/shaders/api').ShaderAssembler, shadersApi.ShaderAssembler);
assert.equal((await import('@luma.gl/shaders/api')).ShaderAssembler, (await import('@luma.gl/shaders')).ShaderAssembler);
for (const subpath of ['modules', 'plugins']) {
  const commonJsCatalog = require(`@luma.gl/shaders/${subpath}`);
  const esmCatalog = await import(`@luma.gl/shaders/${subpath}`);
  const esmRoot = await import('@luma.gl/shaders');
  assert.deepEqual(Object.keys(commonJsCatalog).sort(), Object.keys(esmCatalog).sort());
  for (const name of Object.keys(esmCatalog)) {
    assert.equal(commonJsCatalog[name], shadersApi[name]);
    assert.equal(esmCatalog[name], esmRoot[name]);
  }
}
const glslShadersApi = require('../modules/shaders/dist/glsl/index.cjs');
const wgslShadersApi = require('../modules/shaders/dist/wgsl/index.cjs');
assert.equal(shadersApi.GLSLShaderAssembler, glslShadersApi.GLSLShaderAssembler);
assert.equal(shadersApi.WGSLShaderAssembler, wgslShadersApi.WGSLShaderAssembler);
assert(new glslShadersApi.GLSLShaderAssembler() instanceof shadersApi.ShaderAssembler);
assert(new wgslShadersApi.WGSLShaderAssembler() instanceof shadersApi.ShaderAssembler);
process.stdout.write('Verified shader assembler subpath identities.\n');

// Core re-exports resource-free shader contracts without duplicating their state.
const shaderContracts = require('@luma.gl/shaders/types');
const shaderScanners = require('@luma.gl/shaders/wgsl');
const coreScanners = require('@luma.gl/core/wgsl');
for (const name of ['shaderTypeDecoder', 'makeShaderBlockLayout', 'getVariableShaderTypeInfo']) {
  assert.equal(coreApi[name], shaderContracts[name]);
}
assert.equal(coreScanners.scanWGSLInterface, shaderScanners.scanWGSLInterface);
assert(!('getDefaultShaderAssembler' in shadersApi.ShaderAssembler));
process.stdout.write('Verified standalone shader contracts and core CommonJS identity.\n');

// SimpleGraph and evaluator exports retain one implementation per module format.
const simpleGraphApi = require('../modules/graph/dist/gpu-simple-graph/index.cjs');
const evaluatorApi = require('../modules/graph/dist/gpu-simple-graph/operation/gpu-data-evaluator.cjs');
assert.equal(simpleGraphApi.GPUDataEvaluator, evaluatorApi.GPUDataEvaluator);
const simpleGraphEsm = await import('../modules/graph/dist/gpu-simple-graph/index.js');
const evaluatorEsm = await import('../modules/graph/dist/gpu-simple-graph/operation/gpu-data-evaluator.js');
assert.equal(simpleGraphEsm.GPUDataEvaluator, evaluatorEsm.GPUDataEvaluator);
for (const backend of ['cpu', 'webgl', 'webgpu']) {
  const entry = `@luma.gl/graph/gpu-simple-graph/${backend}`;
  assert.equal(typeof require(entry).interleave, 'function');
  assert.equal(typeof (await import(entry)).interleave, 'function');
}
// Published deck.gl-community wind layers import the original simulation entry.
for (const load of [specifier => require(specifier), specifier => import(specifier)]) {
  const canonical = await load('@luma.gl/graph/gpu-simulation');
  const previous = await load('@luma.gl/graph/experimental-simulation');
  assert.equal(typeof canonical.ScientificFlowGraph, 'function');
  assert.equal(previous.ScientificFlowGraph, canonical.ScientificFlowGraph);
}
// Published deck.gl releases use the original WebGPU handler path.
assert.equal(require('@luma.gl/graph/gpu-simple-graph-webgpu').interleave,
  require('@luma.gl/graph/gpu-simple-graph/webgpu').interleave);
process.stdout.write('Verified SimpleGraph evaluator identity and backend entries.\n');

// Verify the migration paths and prevent the old exports from returning.
const graphExportMoves = [
  ['api', 'api/diagnostics', [
    'inspectGPUGraphCompilation', 'GPUCommandGraphInspector', 'GPUBufferCapture',
    'GPUCommandGraphAutotuner', 'GPUCommandGraphExecutionBudgetController',
    'GPUCommandGraphSubmissionPacer'
  ]],
  ['gpu-project-crs', 'gpu-project', ['ProjectionPlanningError']],
  ['gpu-dggs', 'gpu-h3', ['GPUH3CellBoundaryOffsets', 'GPUH3CompactCellBoundary']],
  ['arrow', 'arrow/adapters', ['getArrowVectorBufferSource', 'getRequiredArrowGPUVectorDataType']],
  ['arrow', 'gpu-project-geoarrow', ['projectCPUVector']],
  ['gpu-project-geoarrow', 'arrow', ['tessellateCPUVectorPolygons', 'tessellateGeoArrowColumnToCPUVectors']],
  ['gpu-project-crs', 'gpu-project/benchmarks', ['createCRSProjectionCPUBenchmarks']]
];
for (const load of [specifier => require(specifier), specifier => import(specifier)]) {
  for (const [previous, current, names] of graphExportMoves) {
    const previousEntry = await load('@luma.gl/graph/' + previous);
    const currentEntry = await load('@luma.gl/graph/' + current);
    for (const name of names) {
      assert.equal(typeof currentEntry[name], 'function', current + ' must export ' + name);
      assert.equal(name in previousEntry, false, previous + ' still exports ' + name);
    }
  }
}

// Use Node's actual export resolver to catch accidental forwarding paths.
for (const specifier of [
  '@luma.gl/graph',
  '@luma.gl/graph/gpu-core',
  '@luma.gl/graph/gpu-tables',
  '@luma.gl/graph/execution',
  '@luma.gl/graph/geospatial',
  '@luma.gl/graph/gpu-simple-graph-cpu',
  '@luma.gl/graph/gpu-project/graph',
  '@luma.gl/engine/text-fonts',
  '@luma.gl/engine/controls',
  '@luma.gl/engine/tables',
  '@luma.gl/engine/gltf-physics',
  '@luma.gl/engine/experimental-textures',
  '@luma.gl/engine/experimental/controls',
  '@luma.gl/engine/experimental-controls',
  '@luma.gl/engine/experimental-materials',
  '@luma.gl/engine/experimental-webxr'
]) {
  assert.throws(() => require.resolve(specifier), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
  await assert.rejects(import(specifier), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
}
for (const name of ['OrbitControls', 'ComparisonSplitter', 'FlatController', 'RectangleSelectController']) {
  assert.equal(typeof engineApi[name], 'function');
  assert.equal(typeof enginePublicEsm[name], 'function');
}


// The optional lighting entry must preserve constructor identity within each module system.
const lightingApi = require('@luma.gl/engine/lighting');
const lightingEsm = await import('../modules/engine/dist/lighting/index.js');
const lightingImplementation = require('../modules/engine/dist/lighting/prefiltered-environment.cjs');
const lightingImplementationEsm = await import('../modules/engine/dist/lighting/prefiltered-environment.js');
for (const name of ['PrefilteredEnvironment', 'PrefilteredEnvironmentGenerator', 'createPrefilteredEnvironment']) {
  assert.equal(typeof lightingApi[name], 'function');
  assert.equal(lightingApi[name], lightingImplementation[name]);
  assert.equal(lightingEsm[name], lightingImplementationEsm[name]);
}
process.stdout.write('Verified optional lighting subpath identities.\n');

for (const loadPackage of [require, name => import(name)]) {
  const materials = await loadPackage('@luma.gl/engine/materials');
  const previousEntries = await Promise.all(
    ['@luma.gl/engine', '@luma.gl/engine/api', '@luma.gl/engine/lighting', '@luma.gl/anari/api'].map(loadPackage)
  );
  for (const name of ['Material', 'MaterialFactory', 'createPBRMaterial', 'createPBRMaterialFactory', 'getPBRMaterialMapUniforms']) {
    assert.equal(typeof materials[name], 'function');
    for (const previousEntry of previousEntries) assert(!(name in previousEntry), name);
  }
}
process.stdout.write('Verified material ownership in ESM and CommonJS.\n');

const lightingModelApi = require('../modules/engine/dist/lighting/pbr-model.cjs');
const lightingModelEsm = await import('../modules/engine/dist/lighting/pbr-model.js');
for (const name of ['createPBRModel', 'createPBRShadowModel', 'getPBRGeometryDefines', 'getPBRTextureDefines', 'getPBRModelWGSL', 'PBR_MODEL_WGSL_SHADER']) {
  assert.equal(lightingApi[name], lightingModelApi[name]);
  assert.equal(lightingEsm[name], lightingModelEsm[name]);
}
process.stdout.write('Verified standalone PBR model subpath identities.\n');

// Shadow resources and sampling share one implementation across compatibility facades.
const shadowRendererApi = require('../modules/engine/dist/lighting/shadow-map-renderer.cjs');
const shadowRendererEsm = await import('../modules/engine/dist/lighting/shadow-map-renderer.js');
const compatibleShadowApi = require('../modules/anari/dist/shadows/shadow-map-renderer.cjs');
const compatibleShadowEsm = await import('../modules/anari/dist/shadows/shadow-map-renderer.js');
const renderersApi = require('../modules/anari/dist/renderers.cjs');
const renderersEsm = await import('../modules/anari/dist/renderers.js');
for (const name of ['ShadowMapRenderer', 'getPracticalCascadeSplits', 'getDirectionalCascadeViews', 'getSpotShadowView', 'getPointShadowViews']) {
  assert.equal(lightingApi[name], shadowRendererApi[name]);
  assert.equal(lightingEsm[name], shadowRendererEsm[name]);
  assert.equal(compatibleShadowApi[name], lightingApi[name]);
  assert.equal(compatibleShadowEsm[name], lightingEsm[name]);
}
assert.equal(renderersApi.ShadowMapRenderer, lightingApi.ShadowMapRenderer);
assert.equal(renderersEsm.ShadowMapRenderer, lightingEsm.ShadowMapRenderer);
const shaderShadowApi = require('../modules/shaders/dist/modules/lighting/shadow/shadow.cjs');
const shaderShadowEsm = await import('../modules/shaders/dist/modules/lighting/shadow/shadow.js');
const shadersEsm = await import('../modules/shaders/dist/index.js');
assert.equal(shadersApi.shadow, shaderShadowApi.shadow);
assert.equal(shadersEsm.shadow, shaderShadowEsm.shadow);
assert.equal(renderersApi.shadow, shadersApi.shadow);
assert.equal(renderersEsm.shadow, shadersEsm.shadow);
assert.equal('ShadowMapRenderer' in engineApi, false);
process.stdout.write('Verified shadow primitive and compatibility export identities.\n');

assert.equal(shadersApi.pbrShadow, require('../modules/shaders/dist/modules/lighting/pbr-shadow/pbr-shadow.cjs').pbrShadow);
assert.equal(shadersEsm.pbrShadow, (await import('../modules/shaders/dist/modules/lighting/pbr-shadow/pbr-shadow.js')).pbrShadow);
assert.equal('createPBRShadowModel' in engineApi, false);

const surfacePassApi = require('../modules/engine/dist/lighting/pbr-surface-pass.cjs');
const surfacePassEsm = await import('../modules/engine/dist/lighting/pbr-surface-pass.js');
assert.equal(lightingApi.PBRSurfacePass, surfacePassApi.PBRSurfacePass);
assert.equal(lightingEsm.PBRSurfacePass, surfacePassEsm.PBRSurfacePass);
assert.equal(lightingApi.createPBRSurfaceModel, lightingModelApi.createPBRSurfaceModel);
assert.equal(lightingEsm.createPBRSurfaceModel, lightingModelEsm.createPBRSurfaceModel);
assert.equal(shadersApi.pbrSurface, require('../modules/shaders/dist/modules/lighting/pbr-surface/pbr-surface.cjs').pbrSurface);
assert.equal(shadersEsm.pbrSurface, (await import('../modules/shaders/dist/modules/lighting/pbr-surface/pbr-surface.js')).pbrSurface);
for (const name of ['PBRSurfacePass', 'createPBRSurfaceModel']) assert.equal(name in engineApi, false);
process.stdout.write('Verified PBR surface prepass optional-subpath identities.\n');

const contactPassApi = require('../modules/engine/dist/lighting/contact-shadow-pass.cjs');
const contactPassEsm = await import('../modules/engine/dist/lighting/contact-shadow-pass.js');
assert.equal(lightingApi.ContactShadowPass, contactPassApi.ContactShadowPass);
assert.equal(lightingEsm.ContactShadowPass, contactPassEsm.ContactShadowPass);
const compatibleContactApi = require('../modules/anari/dist/shadows/contact-shadow.cjs');
const compatibleContactEsm = await import('../modules/anari/dist/shadows/contact-shadow.js');
assert.equal(compatibleContactApi.contactShadowTrace, shadersApi.contactShadowTrace);
assert.equal(compatibleContactEsm.contactShadowTrace, shadersEsm.contactShadowTrace);
for (const name of ['contactShadowTrace','contactShadowBilateralBlur','contactShadowComposite','pbrContactShadow']) {
  const path = name === 'pbrContactShadow' ? 'pbr-contact-shadow/pbr-contact-shadow' : 'contact-shadow/contact-shadow';
  assert.equal(shadersApi[name], require(`../modules/shaders/dist/modules/lighting/${path}.cjs`)[name]);
  assert.equal(shadersEsm[name], (await import(`../modules/shaders/dist/modules/lighting/${path}.js`))[name]);
}
assert.equal('ContactShadowPass' in engineApi, false);
process.stdout.write('Verified contact shadow optional-subpath and compatibility identities.\n');

const clusterApi = require('../modules/engine/dist/lighting/clustered-light-grid.cjs');
const clusterEsm = await import('../modules/engine/dist/lighting/clustered-light-grid.js');
const compatibleClusterApi = require('../modules/anari/dist/rendering/clustered-lighting.cjs');
const compatibleClusterEsm = await import('../modules/anari/dist/rendering/clustered-lighting.js');
for (const name of ['ClusteredLightGrid', 'MAX_CLUSTERED_POINT_LIGHTS', 'DEFAULT_CLUSTER_DIMENSIONS', 'DEFAULT_MAX_LIGHTS_PER_CLUSTER']) {
  assert.equal(lightingApi[name], clusterApi[name]);
  assert.equal(lightingEsm[name], clusterEsm[name]);
  assert.equal(compatibleClusterApi[name], lightingApi[name]);
  assert.equal(compatibleClusterEsm[name], lightingEsm[name]);
}
assert.equal('ClusteredLightGrid' in engineApi, false);
process.stdout.write('Verified clustered light grid compatibility identities.\n');
assert.equal(lightingApi.AmbientOcclusionPass, require('../modules/engine/dist/lighting/ambient-occlusion-pass.cjs').AmbientOcclusionPass);
assert.equal(lightingEsm.AmbientOcclusionPass, (await import('../modules/engine/dist/lighting/ambient-occlusion-pass.js')).AmbientOcclusionPass);
assert.equal(shadersApi.pbrAmbientOcclusion, require('../modules/shaders/dist/modules/lighting/pbr-ambient-occlusion/pbr-ambient-occlusion.cjs').pbrAmbientOcclusion);
assert.equal(shadersEsm.pbrAmbientOcclusion, (await import('../modules/shaders/dist/modules/lighting/pbr-ambient-occlusion/pbr-ambient-occlusion.js')).pbrAmbientOcclusion);
assert.equal('AmbientOcclusionPass' in engineApi, false);
process.stdout.write('Verified ambient visibility optional-subpath identities.\n');

const bakeApi = require('../modules/engine/dist/lighting/lightmap-baker.cjs');
const bakeEsm = await import('../modules/engine/dist/lighting/lightmap-baker.js');
for (const name of ['LightmapBaker', 'LightmapBakeResult']) {
  assert.equal(lightingApi[name], bakeApi[name]);
  assert.equal(lightingEsm[name], bakeEsm[name]);
  assert.equal(name in engineApi, false);
}
assert.equal(lightingApi.createPBRLightmapModel, lightingModelApi.createPBRLightmapModel);
assert.equal(lightingEsm.createPBRLightmapModel, lightingModelEsm.createPBRLightmapModel);
process.stdout.write('Verified lightmap baking optional-subpath identities.\n');
