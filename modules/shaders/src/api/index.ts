// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export type {PlatformInfo} from './shader-assembly/platform-info';

// ShaderModules

export type {ShaderModule} from './shader-module/shader-module';
export type {
  ResolvedShaderPlugins,
  ResolvedShaderPluginInterStageVariable,
  ShaderPlugin,
  ShaderPluginInterStageVariable,
  ShaderPluginInterStageVariableInterpolation
} from './shader-plugin';
export type {ShaderModuleUniformValue, UniformTypes} from './utils/uniform-types';

export {initializeShaderModule, initializeShaderModules} from './shader-module/shader-module';
export {getShaderModuleUniforms} from './shader-module/shader-module';
export {getShaderModuleDependencies} from './shader-module/shader-module-dependencies';
export {checkShaderModuleDeprecations} from './shader-module/shader-module';
export {mergeShaderPluginModules, resolveShaderPlugins} from './shader-plugin';
export type {
  GLSLUniformBlockInfo,
  ShaderModuleUniformLayoutStage,
  ShaderModuleUniformLayoutValidationResult
} from './shader-module/shader-module-uniform-layout';
export {
  getGLSLUniformBlocks,
  getShaderModuleUniformBlockFields,
  getShaderModuleUniformBlockName,
  getShaderModuleUniformLayoutValidationResult,
  validateShaderModuleUniformLayout,
  warnIfGLSLUniformBlocksAreNotStd140
} from './shader-module/shader-module-uniform-layout';

export {getShaderModuleSource} from './shader-assembly/assemble-shaders';

// ShaderAssembler
export {ShaderAssembler, GLSLShaderAssembler, WGSLShaderAssembler} from './shader-assembler';
export type {ShaderInjectionTarget} from './shader-assembly/shader-injection-targets';
export type {
  ShaderInjection,
  ResolvedShaderInjection
} from './shader-assembly/shader-injections';

export type {
  ShaderTranspiler,
  ShaderTranspileProps,
  ShaderTranspileResult,
  ShaderTranspilerEntryPoints
} from './shader-transpiler/shader-transpiler';
