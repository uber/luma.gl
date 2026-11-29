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
const graphEntryPoint = new URL('gpu-graph/index.js', graphDistributionDirectory);
const graphSource = await readFile(graphEntryPoint, 'utf8');
const {code: graphCode} = await transform(
  graphSource.replace(/(['"])\.\.\/gpu-core\/[^'"]+\.js\1/g, "'../gpu-core/index.cjs'"),
  {
    format: 'cjs',
    platform: 'node',
    target: 'node16',
    sourcefile: fileURLToPath(graphEntryPoint)
  }
);
await writeFile(new URL('gpu-graph/index.cjs', graphDistributionDirectory), graphCode);
const graphApi = require(fileURLToPath(new URL('gpu-graph/index.cjs', graphDistributionDirectory)));
const gpuCoreApi = require(fileURLToPath(new URL('gpu-core/index.cjs', graphDistributionDirectory)));
for (const name of ['GraphBufferHandle', 'GraphDataView', 'GraphExternalTextureHandle', 'GraphTextureHandle', 'GraphTextureView', 'GraphVectorView']) {
  assert.equal(typeof graphApi[name], 'function');
}
for (const [name, value] of Object.entries(graphApi)) {
  assert.equal(value, gpuCoreApi[name]);
}
assert.notEqual(graphApi.GPUGraph, graphApi.GPUCommandGraph);
assert.equal(graphApi.GPUGraph.name, 'GPUGraph');
process.stdout.write('Verified CommonJS GPU graph constructor identity.\n');

// The focused package root reuses scheduler and diagnostics constructors without
// re-exporting the optional algorithms from gpu-core.
const rootGraphExportNames = [
  ...Object.keys(graphApi),
  'GPUExpressionOperation',
  'GPUUploadOperation',
  'GPUCopyOperation',
  'GPUFullscreenDrawOperation',
  'GPUCompactionOperation',
  'CompiledGPUGraph',
  'GPUGraphState',
  'GPUCommandGraphAutotuner',
  'getGPUCommandGraphAdapterIdentity',
  'GPUCommandGraphExecutionBudgetController',
  'GPUCommandGraphInspector'
];
const rootGraphApi = require(fileURLToPath(new URL('index.cjs', graphDistributionDirectory)));
for (const name of rootGraphExportNames) {
  assert.equal(rootGraphApi[name], gpuCoreApi[name]);
}
assert.equal('GPUScan' in rootGraphApi, false);
process.stdout.write('Verified CommonJS GPU Graph package root identity.\n');
const graphEsm = await import(new URL('index.js', graphDistributionDirectory));
const gpuCoreEsm = await import(new URL('gpu-core/index.js', graphDistributionDirectory));
for (const name of ['GPUExpressionOperation', 'GPUUploadOperation', 'GPUCopyOperation', 'GPUFullscreenDrawOperation', 'GPUCompactionOperation', 'CompiledGPUGraph', 'GPUGraphState']) {
  assert.equal(typeof rootGraphApi[name], 'function');
  assert.equal(rootGraphApi[name], gpuCoreApi[name]);
  assert.equal(graphEsm[name], gpuCoreEsm[name]);
}
for (const api of [rootGraphApi, graphEsm, gpuCoreApi, gpuCoreEsm]) {
  const graph = new api.GPUGraph();
  assert.equal(graph.addInput('image', {type: 'texture', format: 'rgba8unorm'}).format, 'rgba8unorm');
}
process.stdout.write('Verified expression operation exports in ESM and CommonJS.\n');


// Public renderer facades and experimental aggregates preserve constructor identity.
const anariDistributionDirectory = new URL('../modules/anari/dist/', import.meta.url);
const anariApi = require(fileURLToPath(new URL('index.cjs', anariDistributionDirectory)));
for (const entryPoint of ['forward', 'deferred', 'raytrace', 'raymarch']) {
  const facade = require(fileURLToPath(new URL(`${entryPoint}.cjs`, anariDistributionDirectory)));
  for (const [name, value] of Object.entries(facade)) {
    assert.equal(value, anariApi[name]);
  }
}
const graphExperimentalDirectory = new URL('experimental/', graphDistributionDirectory);
const graphExperimentalApi = require(fileURLToPath(new URL('index.cjs', graphExperimentalDirectory)));
for (const entryPoint of ['models', 'simulation']) {
  const implementation = require(fileURLToPath(new URL(`${entryPoint}/index.cjs`, graphExperimentalDirectory)));
  for (const [name, value] of Object.entries(implementation)) {
    assert.equal(value, graphExperimentalApi[name]);
  }
}
process.stdout.write('Verified CommonJS renderer and experimental subpath identity.\n');

// Dynamic resource facades preserve identity; engine owns shader-module convenience APIs.
const engineApi = require('../modules/engine/dist/index.cjs');
const executionApi = require('../modules/graph/dist/index.cjs');
const dataApi = require('../modules/graph/dist/gpu-data/index.cjs');
for (const name of ['DynamicBuffer', 'DynamicTexture']) {
  assert.equal(typeof executionApi[name], 'function');
  assert.equal(engineApi[name], executionApi[name]);
}
for (const name of ['Computation', 'ShaderInputs', 'BufferTransform', 'TextureTransform', 'GPUVectorModel', 'GPUVectorGeometry', 'getGPUVectorModelBatches', 'validateGPUVectorBatchStructure']) {
  assert.equal(typeof engineApi[name], 'function');
  assert.equal(name in executionApi, false);
  assert.equal(name in dataApi, false);
}
assert(engineApi.Model.prototype instanceof engineApi.GPUVectorModel);
process.stdout.write('Verified CommonJS execution primitive identity.\n');

await import('./verify-package-layering.mjs');

// Optional resource conveniences preserve identity across all compatibility exports.
const dynamicApi = require('../modules/core/dist/dynamic/index.cjs');
const [coreEsm, dynamicEsm, engineEsm, executionEsm] = await Promise.all([
  import('../modules/core/dist/index.js'),
  import('../modules/core/dist/dynamic/index.js'),
  import('../modules/engine/dist/index.js'),
  import('../modules/graph/dist/index.js')
]);
for (const name of ['DynamicBuffer', 'DynamicTexture']) {
  assert.equal(typeof dynamicApi[name], 'function');
  assert.equal(dynamicApi[name], engineApi[name]);
  assert.equal(dynamicApi[name], executionApi[name]);
  assert.equal(dynamicEsm[name], engineEsm[name]);
  assert.equal(dynamicEsm[name], executionEsm[name]);
  assert(!(name in coreApi));
  assert(!(name in coreEsm));
}
process.stdout.write('Verified optional dynamic resource identity in ESM and CommonJS.\n');

// Shader-module conveniences remain engine-owned in both module formats.
for (const name of ['Computation', 'ShaderInputs']) {
  assert.equal(typeof engineEsm[name], 'function');
  assert(!(name in executionEsm));
}

// Kernel execution helpers are exported only by graph, in both module formats.
for (const name of ['Kernel', 'RenderKernel']) {
  assert.equal(typeof executionApi[name], 'function');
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
const gltfPhysicsApi = require('@luma.gl/engine/gltf-physics');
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

// Optional text subpaths share engine constructors without widening the root API.
const textApi = require('@luma.gl/engine/text');
const textFontsApi = require('@luma.gl/engine/text-fonts');
const textGeometryApi = require('@luma.gl/engine/text-3d');
const textExperimentalApi = require('@luma.gl/engine/text-experimental');
const textEsm = await import('../modules/engine/dist/text/index.js');
assert.equal(typeof textApi.TextRenderer, 'function');
assert.equal(typeof textEsm.TextRenderer, 'function');
assert.equal(textApi.buildSdfFontAtlas, textFontsApi.buildSdfFontAtlas);
assert(textGeometryApi.TextGeometry.prototype instanceof engineApi.Geometry);
assert(textExperimentalApi.TextStorageModel.prototype instanceof engineApi.Model);
assert(!('TextRenderer' in engineApi));
assert(!('TextGeometry' in engineApi));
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
const glslShadersApi = require('../modules/shaders/dist/glsl.cjs');
const wgslShadersApi = require('../modules/shaders/dist/wgsl.cjs');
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
  const entry = `@luma.gl/graph/gpu-simple-graph-${backend}`;
  assert.equal(typeof require(entry).interleave, 'function');
  assert.equal(typeof (await import(entry)).interleave, 'function');
}
process.stdout.write('Verified SimpleGraph evaluator identity and backend entries.\n');

// Use Node's actual export resolver to catch accidental forwarding paths.
for (const specifier of [
  '@luma.gl/graph/gpu-simple-graph/cpu',
  '@luma.gl/graph/gpu-project/graph',
  '@luma.gl/engine/experimental/controls'
]) {
  assert.throws(() => require.resolve(specifier), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
  await assert.rejects(import(specifier), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
}
assert.equal('OrbitControls' in require('@luma.gl/engine/experimental-controls'), false);
assert.equal('OrbitControls' in await import('@luma.gl/engine/experimental-controls'), false);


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

const lightingMaterialApi = require('../modules/engine/dist/lighting/pbr-material.cjs');
const lightingMaterialEsm = await import('../modules/engine/dist/lighting/pbr-material.js');
const compatibleMaterialApi = require('../modules/anari/dist/engine/pbr-material.cjs');
const compatibleMaterialEsm = await import('../modules/anari/dist/engine/pbr-material.js');
for (const name of ['createPBRMaterial', 'createPBRMaterialFactory', 'getPBRMaterialMapUniforms']) {
  assert.equal(lightingApi[name], lightingMaterialApi[name]);
  assert.equal(lightingEsm[name], lightingMaterialEsm[name]);
  assert.equal(compatibleMaterialApi[name], lightingApi[name]);
  assert.equal(compatibleMaterialEsm[name], lightingEsm[name]);
}
process.stdout.write('Verified PBR material compatibility export identities.\n');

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
