// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export type {PlatformInfo} from './lib/shader-assembly/platform-info';

// ShaderModules

export type {ShaderModule} from './lib/shader-module/shader-module';
export type {
  ResolvedShaderPlugins,
  ResolvedShaderPluginInterStageVariable,
  ShaderPlugin,
  ShaderPluginInterStageVariable,
  ShaderPluginInterStageVariableInterpolation
} from './lib/shader-plugin';
export type {ShaderModuleUniformValue, UniformTypes} from './lib/utils/uniform-types';

export {initializeShaderModule, initializeShaderModules} from './lib/shader-module/shader-module';
export {getShaderModuleUniforms} from './lib/shader-module/shader-module';
export {getShaderModuleDependencies} from './lib/shader-module/shader-module-dependencies';
export {checkShaderModuleDeprecations} from './lib/shader-module/shader-module';
export {mergeShaderPluginModules, resolveShaderPlugins} from './lib/shader-plugin';
export type {
  GLSLUniformBlockInfo,
  ShaderModuleUniformLayoutStage,
  ShaderModuleUniformLayoutValidationResult
} from './lib/shader-module/shader-module-uniform-layout';
export {
  getGLSLUniformBlocks,
  getShaderModuleUniformBlockFields,
  getShaderModuleUniformBlockName,
  getShaderModuleUniformLayoutValidationResult,
  validateShaderModuleUniformLayout,
  warnIfGLSLUniformBlocksAreNotStd140
} from './lib/shader-module/shader-module-uniform-layout';

export {getShaderModuleSource} from './lib/shader-assembly/assemble-shaders';

// ShaderAssembler
export {ShaderAssembler, GLSLShaderAssembler, WGSLShaderAssembler} from './lib/shader-assembler';
export type {ShaderInjectionTarget} from './lib/shader-assembly/shader-injection-targets';
export type {
  ShaderInjection,
  ResolvedShaderInjection
} from './lib/shader-assembly/shader-injections';

export type {
  ShaderTranspiler,
  ShaderTranspileProps,
  ShaderTranspileResult,
  ShaderTranspilerEntryPoints
} from './lib/shader-transpiler/shader-transpiler';
