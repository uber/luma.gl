// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export {
  scanWGSLInterface,
  type ScanWGSLInterfaceOptions
} from './wgsl-interface-scan';

export {WGSLShaderAssembler} from './wgsl-shader-assembler';
export type {ShaderAssembler} from '../api/shader-assembler-base';
export type {
  AssembleShaderProps,
  AssembleShaderOptions,
  GetUniformsFunc
} from '../api/shader-assembly/shader-assembly-types';
export {assembleWGSLShader} from './assemble-wgsl-shaders';
export {
  getShaderBindingDebugRowsFromWGSL,
  type ShaderBindingDebugRow
} from './wgsl-binding-debug';

export {
  maskWGSLComments,
  getWGSLBindingDeclarationMatches,
  replaceWGSLBindingDeclarationMatches,
  hasWGSLAutoBinding,
  getFirstWGSLAutoBindingDeclarationMatch,
  WGSL_BINDABLE_VARIABLE_PATTERN,
  MODULE_WGSL_BINDING_DECLARATION_REGEXES,
  WGSL_BINDING_DECLARATION_REGEXES,
  WGSL_EXPLICIT_BINDING_DECLARATION_REGEXES,
  type WGSLBindingDeclarationMatch
} from './wgsl-binding-scan';
